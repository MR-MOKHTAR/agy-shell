//! HTTPS calls to Google AI Studio (Gemini), Groq and Cohere. The frontend decides what to send
//! and how to react to each status; this module only adds the key, keeps requests on the
//! services' own hosts, and hands back the status and body.

use std::fs::File;
use std::io::{BufRead, BufReader, Read};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;

const GEMINI_BASE: &str = "https://generativelanguage.googleapis.com/";
const GROQ_TRANSCRIBE: &str = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_MODELS: &str = "https://api.groq.com/openai/v1/models";
const GROQ_MODEL_IDS: [&str; 2] = ["whisper-large-v3", "whisper-large-v3-turbo"];
const COHERE_TRANSCRIBE: &str = "https://api.cohere.com/v2/audio/transcriptions";
const COHERE_MODELS: &str = "https://api.cohere.com/v1/models?page_size=1";
/// Cohere Transcribe 2 and its Nano version (https://docs.cohere.com/docs/transcribe).
const COHERE_MODEL_IDS: [&str; 2] = ["cohere-transcribe-2.0", "cohere-transcribe-2.0-nano"];
/// Groq's limit on uploads is 25 MB (free tier); the audio module splits longer files.
pub const GROQ_MAX_BYTES: u64 = 25 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpReply {
    pub status: u16,
    pub body: String,
    /// Seconds from a `Retry-After` header, when the service sent one.
    pub retry_after: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteError {
    /// `network`, `timeout`, `http`, `io`, `invalid` or `cancelled`.
    pub kind: String,
    pub status: Option<u16>,
    pub message: String,
    pub retry_after: Option<u64>,
}

impl RemoteError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self {
            kind: "invalid".into(),
            status: None,
            message: message.into(),
            retry_after: None,
        }
    }
    pub(crate) fn io(message: impl Into<String>) -> Self {
        Self {
            kind: "io".into(),
            ..Self::invalid(message)
        }
    }
    pub(crate) fn http(reply: HttpReply) -> Self {
        Self {
            kind: "http".into(),
            status: Some(reply.status),
            message: reply.body,
            retry_after: reply.retry_after,
        }
    }
}

fn agent(read_timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(read_timeout)
        .timeout_write(Duration::from_secs(120))
        .try_proxy_from_env(true)
        .user_agent(concat!("ScribelyStudio/", env!("CARGO_PKG_VERSION")))
        .build()
}

fn retry_after(resp: &ureq::Response) -> Option<u64> {
    resp.header("retry-after").and_then(|v| v.trim().parse::<f64>().ok()).map(|s| s.ceil() as u64)
}

fn reply(resp: ureq::Response) -> HttpReply {
    let status = resp.status();
    let retry_after = retry_after(&resp);
    let mut body = String::new();
    let _ = resp.into_reader().take(8 * 1024 * 1024).read_to_string(&mut body);
    HttpReply {
        status,
        body,
        retry_after,
    }
}

/// Turns a `ureq` result into a reply for every HTTP status, and an error only when no answer
/// came back at all.
fn finish(result: Result<ureq::Response, ureq::Error>) -> Result<HttpReply, RemoteError> {
    match result {
        Ok(resp) => Ok(reply(resp)),
        Err(ureq::Error::Status(_, resp)) => Ok(reply(resp)),
        Err(ureq::Error::Transport(t)) => Err(transport_error(t.to_string())),
    }
}

/// Paths the Gemini calls may use: `v1beta/...` with plain characters only.
pub(crate) fn valid_gemini_path(path: &str) -> bool {
    let (p, query) = path.split_once('?').unwrap_or((path, ""));
    p.starts_with("v1beta/")
        && !p.contains("..")
        && !p.contains("//")
        && p.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.' | ':'))
        && query
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '=' | '&' | '-' | '_' | '.'))
}

pub fn gemini_request(
    key: &str,
    method: &str,
    path: &str,
    body: Option<&serde_json::Value>,
    timeout_secs: u64,
) -> Result<HttpReply, RemoteError> {
    if !valid_gemini_path(path) {
        return Err(RemoteError::invalid(format!("path not allowed: {path}")));
    }
    let url = format!("{GEMINI_BASE}{path}");
    let agent = agent(Duration::from_secs(timeout_secs.clamp(10, 1800)));
    let req = match method {
        "GET" => agent.get(&url),
        "POST" => agent.post(&url),
        "DELETE" => agent.delete(&url),
        _ => return Err(RemoteError::invalid(format!("method not allowed: {method}"))),
    }
    .set("x-goog-api-key", key);
    let result = match body {
        Some(b) => req
            .set("Content-Type", "application/json")
            .send_string(&b.to_string()),
        None => req.call(),
    };
    finish(result)
}

/// Turns a transport error into the error the frontend reads (`network` or `timeout`).
fn transport_error(text: String) -> RemoteError {
    let lower = text.to_ascii_lowercase();
    let timeout = lower.contains("timed out") || lower.contains("timeout");
    RemoteError {
        kind: if timeout { "timeout" } else { "network" }.into(),
        status: None,
        message: text,
        retry_after: None,
    }
}

/// `streamGenerateContent` with server-sent events. Each event's JSON goes to `on_chunk` as it
/// arrives; the reply's body is every event as one JSON array, so the frontend can read it as
/// a whole when the stream ends. A non-2xx status comes back as a plain reply, like
/// `gemini_request`. `cancel` is checked between events.
pub fn gemini_stream(
    key: &str,
    path: &str,
    body: &serde_json::Value,
    timeout_secs: u64,
    cancel: &AtomicBool,
    mut on_chunk: impl FnMut(&str),
) -> Result<HttpReply, RemoteError> {
    if !valid_gemini_path(path) || !path.contains(":streamGenerateContent") {
        return Err(RemoteError::invalid(format!("path not allowed: {path}")));
    }
    let url = format!("{GEMINI_BASE}{path}");
    let result = agent(Duration::from_secs(timeout_secs.clamp(10, 1800)))
        .post(&url)
        .set("x-goog-api-key", key)
        .set("Content-Type", "application/json")
        .set("Accept", "text/event-stream")
        .send_string(&body.to_string());
    let resp = match result {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => return Ok(reply(r)),
        Err(ureq::Error::Transport(t)) => return Err(transport_error(t.to_string())),
    };
    let status = resp.status();
    let retry = retry_after(&resp);
    if !(200..300).contains(&status) {
        return Ok(reply(resp));
    }

    let mut reader = BufReader::new(resp.into_reader().take(64 * 1024 * 1024));
    let mut events: Vec<String> = Vec::new();
    let mut data = String::new();
    let mut line = String::new();
    let mut flush = |data: &mut String, events: &mut Vec<String>| {
        let ev = data.trim();
        if !ev.is_empty() && ev != "[DONE]" {
            on_chunk(ev);
            events.push(ev.to_string());
        }
        data.clear();
    };
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(cancelled_error());
        }
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(e) => return Err(transport_error(e.to_string())),
        }
        let l = line.trim_end_matches(['\r', '\n']);
        if l.is_empty() {
            flush(&mut data, &mut events);
        } else if let Some(rest) = l.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    flush(&mut data, &mut events);
    Ok(HttpReply {
        status,
        body: format!("[{}]", events.join(",")),
        retry_after: retry,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadedFile {
    /// `files/abc123`
    pub name: String,
    pub uri: String,
    pub mime_type: String,
}

pub(crate) fn cancelled_error() -> RemoteError {
    RemoteError {
        kind: "cancelled".into(),
        ..RemoteError::invalid("cancelled")
    }
}

/// The file being uploaded, read in pieces: once `cancel` is set the next read fails, so the
/// request stops within one piece instead of sending the rest of the file.
struct CancelReader<'a, R> {
    inner: R,
    cancel: &'a AtomicBool,
}

impl<R: Read> Read for CancelReader<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.cancel.load(Ordering::SeqCst) {
            return Err(std::io::Error::other("cancelled"));
        }
        let n = buf.len().min(64 * 1024);
        self.inner.read(&mut buf[..n])
    }
}

/// How much of an upload has been written to the connection so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadProgress {
    pub sent: u64,
    pub total: u64,
}

/// At most this often, besides the first and the last report.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);

/// A request body that reports how much of it was sent. The next piece is only asked for once
/// the one before was written, so a report never counts bytes that were read but not sent; the
/// last one (`sent == total`) comes when the whole body is written.
struct ProgressReader<'a, R> {
    inner: R,
    now: UploadProgress,
    last: Option<(Instant, u64)>,
    report: &'a dyn Fn(UploadProgress),
}

impl<'a, R> ProgressReader<'a, R> {
    fn new(inner: R, total: u64, report: &'a dyn Fn(UploadProgress)) -> Self {
        Self {
            inner,
            now: UploadProgress { sent: 0, total },
            last: None,
            report,
        }
    }
}

impl<R: Read> Read for ProgressReader<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let due = match self.last {
            None => true,
            Some((_, sent)) if sent == self.now.sent => false,
            Some((at, _)) => self.now.sent >= self.now.total || at.elapsed() >= PROGRESS_EVERY,
        };
        if due {
            (self.report)(self.now);
            self.last = Some((Instant::now(), self.now.sent));
        }
        let n = self.inner.read(buf)?;
        self.now.sent += n as u64;
        Ok(n)
    }
}

/// Uploads a file with the Files API (resumable protocol) and waits until it can be used.
/// Files belong to the key's project, so each key needs its own upload. `cancel` stops it at
/// any step, also in the middle of sending the file. `report` follows the sending.
pub fn gemini_upload(
    key: &str,
    path: &str,
    mime: &str,
    cancel: &AtomicBool,
    report: &dyn Fn(UploadProgress),
) -> Result<UploadedFile, RemoteError> {
    if !mime.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '.' | '+')) {
        return Err(RemoteError::invalid("bad mime type"));
    }
    let size = std::fs::metadata(path)
        .map_err(|e| RemoteError::io(format!("{path}: {e}")))?
        .len();
    let name = std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "audio".into());
    let display: String = name.chars().filter(|c| !c.is_control()).take(100).collect();

    let short = agent(Duration::from_secs(60));
    let resp = short
        .post(&format!("{GEMINI_BASE}upload/v1beta/files"))
        .set("x-goog-api-key", key)
        .set("X-Goog-Upload-Protocol", "resumable")
        .set("X-Goog-Upload-Command", "start")
        .set("X-Goog-Upload-Header-Content-Length", &size.to_string())
        .set("X-Goog-Upload-Header-Content-Type", mime)
        .set("Content-Type", "application/json")
        .send_string(&serde_json::json!({ "file": { "display_name": display } }).to_string());
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            return Err(match finish(Err(e)) {
                Ok(r) => RemoteError::http(r),
                Err(e) => e,
            });
        }
    };
    let upload_url = resp
        .header("x-goog-upload-url")
        .map(str::to_string)
        .ok_or_else(|| RemoteError::invalid("no upload url in the reply"))?;
    if crate::install::host_of(&upload_url).is_none_or(|h| !h.ends_with(".googleapis.com"))
        || !upload_url.starts_with("https://")
    {
        return Err(RemoteError::invalid("upload url on an unexpected host"));
    }

    if cancel.load(Ordering::SeqCst) {
        return Err(cancelled_error());
    }
    let file = File::open(path).map_err(|e| RemoteError::io(format!("{path}: {e}")))?;
    let long = agent(Duration::from_secs(300));
    let sent = long
        .post(&upload_url)
        .set("Content-Length", &size.to_string())
        .set("X-Goog-Upload-Offset", "0")
        .set("X-Goog-Upload-Command", "upload, finalize")
        .send(ProgressReader::new(CancelReader { inner: file, cancel }, size, report));
    if cancel.load(Ordering::SeqCst) {
        return Err(cancelled_error());
    }
    let done = finish(sent)?;
    if !(200..300).contains(&done.status) {
        return Err(RemoteError::http(done));
    }
    let v: serde_json::Value = serde_json::from_str(&done.body)
        .map_err(|e| RemoteError::invalid(format!("bad upload reply: {e}")))?;
    let f = &v["file"];
    let mut out = UploadedFile {
        name: f["name"].as_str().unwrap_or_default().to_string(),
        uri: f["uri"].as_str().unwrap_or_default().to_string(),
        mime_type: f["mimeType"].as_str().unwrap_or(mime).to_string(),
    };
    if out.name.is_empty() || out.uri.is_empty() {
        return Err(RemoteError::invalid("upload reply has no file name"));
    }
    let state = f["state"].as_str().unwrap_or("ACTIVE").to_string();
    wait_until_active(key, &mut out, state, cancel)?;
    Ok(out)
}

/// Waits while a file is PROCESSING. Audio is usually ACTIVE at once; long files can stay
/// PROCESSING for a while. `out.uri` follows the service's latest answer.
pub(crate) fn wait_until_active(
    key: &str,
    out: &mut UploadedFile,
    mut state: String,
    cancel: &AtomicBool,
) -> Result<(), RemoteError> {
    let deadline = Instant::now() + Duration::from_secs(600);
    while state == "PROCESSING" {
        if cancel.load(Ordering::SeqCst) {
            return Err(cancelled_error());
        }
        if Instant::now() > deadline {
            return Err(RemoteError {
                kind: "timeout".into(),
                ..RemoteError::invalid("file still processing after 10 minutes")
            });
        }
        std::thread::sleep(Duration::from_secs(2));
        let r = gemini_request(key, "GET", &format!("v1beta/{}", out.name), None, 30)?;
        if !(200..300).contains(&r.status) {
            return Err(RemoteError::http(r));
        }
        let v: serde_json::Value = serde_json::from_str(&r.body).unwrap_or_default();
        state = v["state"].as_str().unwrap_or("ACTIVE").to_string();
        if let Some(u) = v["uri"].as_str() {
            out.uri = u.to_string();
        }
    }
    if state == "FAILED" {
        return Err(RemoteError::invalid("the service could not process the file"));
    }
    Ok(())
}

fn groq_mime(ext: &str) -> &'static str {
    match ext {
        "mp3" | "mpga" | "mpeg" => "audio/mpeg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "mp4" => "video/mp4",
        "webm" => "audio/webm",
        _ => "application/octet-stream",
    }
}

/// Builds a `multipart/form-data` body. Text values must not contain the boundary.
fn multipart(boundary: &str, fields: &[(&str, &str)], file_name: &str, mime: &str, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len() + 1024);
    for (k, v) in fields {
        out.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n")
                .as_bytes(),
        );
    }
    out.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{file_name}\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    out.extend_from_slice(data);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}

/// Reads an audio file for a 25 MB-limited upload: its bytes, MIME type and a plain file name.
fn read_upload(path: &str) -> Result<(Vec<u8>, &'static str, String), RemoteError> {
    let size = std::fs::metadata(path)
        .map_err(|e| RemoteError::io(format!("{path}: {e}")))?
        .len();
    if size > GROQ_MAX_BYTES {
        return Err(RemoteError {
            kind: "http".into(),
            status: Some(413),
            message: "file too large".into(),
            retry_after: None,
        });
    }
    let data = std::fs::read(path).map_err(|e| RemoteError::io(format!("{path}: {e}")))?;
    let mut ext = std::path::Path::new(path)
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "opus" || ext == "oga" {
        ext = "ogg".into();
    }
    let mime = groq_mime(&ext);
    let file_name = format!("audio.{}", if mime == "application/octet-stream" { "wav" } else { &ext });
    Ok((data, mime, file_name))
}

fn boundary() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("----agyshell{nanos:x}")
}

/// Posts a multipart body with the key and reports how much of it was sent.
fn post_audio(
    agent: &ureq::Agent,
    url: &str,
    key: &str,
    boundary: &str,
    body: &[u8],
    report: &dyn Fn(UploadProgress),
) -> Result<HttpReply, RemoteError> {
    let total = body.len() as u64;
    finish(
        agent
            .post(url)
            .set("Authorization", &format!("Bearer {key}"))
            .set("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
            .set("Content-Length", &total.to_string())
            .send(ProgressReader::new(body, total, report)),
    )
}

pub fn groq_transcribe(
    key: &str,
    path: &str,
    model: &str,
    language: Option<&str>,
    prompt: Option<&str>,
    report: &dyn Fn(UploadProgress),
) -> Result<HttpReply, RemoteError> {
    if !GROQ_MODEL_IDS.contains(&model) {
        return Err(RemoteError::invalid(format!("unknown model {model}")));
    }
    let (data, mime, file_name) = read_upload(path)?;
    let boundary = boundary();
    let lang = language.filter(|l| l.len() <= 8 && l.chars().all(|c| c.is_ascii_alphabetic()));
    let prompt: Option<String> = prompt
        .map(|p| p.replace(&boundary, "").chars().take(800).collect())
        .filter(|p: &String| !p.trim().is_empty());
    let mut fields: Vec<(&str, &str)> = vec![
        ("model", model),
        ("response_format", "json"),
        ("temperature", "0"),
    ];
    if let Some(l) = lang {
        fields.push(("language", l));
    }
    if let Some(p) = prompt.as_deref() {
        fields.push(("prompt", p));
    }
    let body = multipart(&boundary, &fields, &file_name, mime, &data);
    post_audio(&agent(Duration::from_secs(300)), GROQ_TRANSCRIBE, key, &boundary, &body, report)
}

/// Cohere's audio transcription (`POST /v2/audio/transcriptions`, multipart). `language` is
/// an ISO-639-1 code or `auto`; the API requires one, so anything else becomes `auto`.
pub fn cohere_transcribe(
    key: &str,
    path: &str,
    model: &str,
    language: Option<&str>,
    report: &dyn Fn(UploadProgress),
) -> Result<HttpReply, RemoteError> {
    if !COHERE_MODEL_IDS.contains(&model) {
        return Err(RemoteError::invalid(format!("unknown model {model}")));
    }
    let (data, mime, file_name) = read_upload(path)?;
    let lang = cohere_language(language);
    let fields: Vec<(&str, &str)> = vec![
        ("model", model),
        ("language", lang.as_str()),
        ("response_format", "json"),
        ("temperature", "0"),
    ];
    let boundary = boundary();
    let body = multipart(&boundary, &fields, &file_name, mime, &data);
    post_audio(&agent(Duration::from_secs(300)), COHERE_TRANSCRIBE, key, &boundary, &body, report)
}

fn cohere_language(language: Option<&str>) -> String {
    match language.map(|l| l.trim().to_ascii_lowercase()) {
        Some(l) if l.len() == 2 && l.chars().all(|c| c.is_ascii_lowercase()) => l,
        _ => "auto".into(),
    }
}

pub fn cohere_models(key: &str) -> Result<HttpReply, RemoteError> {
    finish(
        agent(Duration::from_secs(30))
            .get(COHERE_MODELS)
            .set("Authorization", &format!("Bearer {key}"))
            .call(),
    )
}

pub fn groq_models(key: &str) -> Result<HttpReply, RemoteError> {
    finish(
        agent(Duration::from_secs(30))
            .get(GROQ_MODELS)
            .set("Authorization", &format!("Bearer {key}"))
            .call(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upload_reader_stops_once_cancelled() {
        let data = vec![7u8; 200 * 1024];
        let cancel = AtomicBool::new(false);
        let mut r = CancelReader {
            inner: &data[..],
            cancel: &cancel,
        };
        let mut buf = vec![0u8; 128 * 1024];
        // Pieces are at most 64 KiB, so a cancel is seen soon in a large file.
        assert_eq!(r.read(&mut buf).unwrap(), 64 * 1024);
        cancel.store(true, Ordering::SeqCst);
        assert!(r.read(&mut buf).is_err());
    }

    /// Reads one HTTP request and answers it; returns the head and the body it got.
    fn answer_once(listener: std::net::TcpListener) -> (String, Vec<u8>) {
        use std::io::Write;
        let (mut stream, _) = listener.accept().unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut head = String::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            if line == "\r\n" {
                break;
            }
            head.push_str(&line.to_ascii_lowercase());
        }
        let len = head
            .lines()
            .find_map(|l| l.strip_prefix("content-length: "))
            .map(|v| v.trim().parse::<usize>().unwrap())
            .expect("a content-length header");
        let mut body = vec![0u8; len];
        reader.read_exact(&mut body).unwrap();
        let reply = r#"{"text":"salam"}"#;
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len()).unwrap();
        (head, body)
    }

    #[test]
    fn audio_is_sent_whole_and_its_progress_ends_at_the_total() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/transcriptions", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || answer_once(listener));
        let data: Vec<u8> = (0..3_000_000u32).map(|i| i as u8).collect();
        let body = multipart("BND", &[("model", "m")], "audio.mp3", "audio/mpeg", &data);
        let seen = std::cell::RefCell::new(Vec::new());
        // A plain agent: the app's own would follow a proxy set in the environment.
        let reply = post_audio(&ureq::Agent::new(), &url, "secret", "BND", &body, &|p| seen.borrow_mut().push(p)).unwrap();
        let (head, got) = server.join().unwrap();

        assert_eq!(reply.status, 200);
        assert_eq!(reply.body, r#"{"text":"salam"}"#);
        assert!(head.contains("authorization: bearer secret"));
        assert!(head.contains("content-type: multipart/form-data; boundary=bnd"));
        assert!(!head.contains("transfer-encoding"));
        assert!(got == body, "the body arrives byte for byte");
        let seen = seen.into_inner();
        let total = body.len() as u64;
        assert_eq!(seen.first(), Some(&UploadProgress { sent: 0, total }));
        assert_eq!(seen.last(), Some(&UploadProgress { sent: total, total }));
        assert!(seen.windows(2).all(|w| w[0].sent < w[1].sent));
    }

    #[test]
    fn upload_progress_counts_only_what_was_already_taken() {
        let data = [1u8; 10];
        let seen = std::cell::RefCell::new(Vec::new());
        let report = |p: UploadProgress| seen.borrow_mut().push(p.sent);
        let mut r = ProgressReader::new(&data[..], 10, &report);
        let mut buf = [0u8; 10];
        assert_eq!(r.read(&mut buf).unwrap(), 10);
        // The piece is read but not yet written: nothing is counted as sent.
        assert_eq!(*seen.borrow(), vec![0]);
        assert_eq!(r.read(&mut buf).unwrap(), 0);
        assert_eq!(r.read(&mut buf).unwrap(), 0);
        assert_eq!(*seen.borrow(), vec![0, 10]);
    }

    #[test]
    fn gemini_paths_stay_on_v1beta() {
        assert!(valid_gemini_path("v1beta/models/gemini-3.6-flash:generateContent"));
        assert!(valid_gemini_path("v1beta/interactions"));
        assert!(valid_gemini_path("v1beta/files/abc-123"));
        assert!(valid_gemini_path("v1beta/models?pageSize=1"));
        assert!(valid_gemini_path("v1beta/models/gemini-3.6-flash:streamGenerateContent?alt=sse"));
        assert!(!valid_gemini_path("v1/models"));
        assert!(!valid_gemini_path("v1beta/../upload"));
        assert!(!valid_gemini_path("v1beta//x"));
        assert!(!valid_gemini_path("v1beta/models?key=a b"));
        assert!(!valid_gemini_path("v1beta/x@evil.com/y"));
    }

    #[test]
    fn cohere_language_is_a_code_or_auto() {
        assert_eq!(cohere_language(Some("ar")), "ar");
        assert_eq!(cohere_language(Some(" EN ")), "en");
        assert_eq!(cohere_language(None), "auto");
        assert_eq!(cohere_language(Some("auto")), "auto");
        assert_eq!(cohere_language(Some("a\r")), "auto");
    }

    #[test]
    fn cohere_rejects_unknown_models() {
        let e = cohere_transcribe("k", "/nope.wav", "whisper-large-v3", None, &|_| {}).unwrap_err();
        assert_eq!(e.kind, "invalid");
    }

    #[test]
    fn multipart_shape() {
        let body = multipart("BND", &[("model", "whisper-large-v3")], "audio.mp3", "audio/mpeg", b"xyz");
        let s = String::from_utf8(body).unwrap();
        assert!(s.starts_with("--BND\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\nwhisper-large-v3\r\n"));
        assert!(s.contains("filename=\"audio.mp3\"\r\nContent-Type: audio/mpeg\r\n\r\nxyz\r\n--BND--\r\n"));
    }
}
