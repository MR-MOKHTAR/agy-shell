//! Gemini Transcribe Live over its WebSocket, for an audio file or for the microphone while it
//! records. Which audio goes to which session, when a session is replaced before its
//! 10-minute limit, what is sent again after a failure and which words are kept is decided in
//! [`super::live_core`]; this file is its connection to the world: the WebSocket, the clock,
//! the audio source and the webview.
//!
//! * A file is decoded to 16 kHz mono PCM and fed in 100 ms blocks at the pace the user chose
//!   (real time by default); the feeder waits whenever a few seconds are queued and unsent, so
//!   a reconnect never builds up a large backlog.
//! * The microphone's blocks come from the recorder (`record.rs`) as they are captured, after
//!   its clean-up, so the words match the saved WAV.
//!
//! The model is never changed; the keys are tried in order. A key never leaves Rust: it is only
//! put on the WebSocket address here.

use std::collections::VecDeque;
use std::io::{ErrorKind, Read as _, Write as _};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, TryRecvError};
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use serde_json::{Value, json};
use tungstenite::protocol::CloseFrame;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

use super::live_core::{self, BLOCK, Core, Event, Failure, Input, Io, Options, RATE, ServerMsg, TICK};

const HOST: &str = "generativelanguage.googleapis.com";
const PATH: &str = "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
/// The file feeder waits while this many blocks (3 s) are queued and unsent.
const BACKLOG_MAX: usize = 30;
/// How fast the microphone's backlog may go out after a reconnect, in multiples of real time.
const MIC_CATCH_UP: f64 = 2.0;

/// What the webview hears about a run, in order.
#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum LiveEvent {
    /// The turn being spoken, replacing the previous interim text.
    Interim { text: String },
    /// A finished turn; `paragraph` when a long pause came before it.
    Final { text: String, paragraph: bool },
    /// The connection's state: `waiting` (for speech), `connecting`, `open`, `rotating`,
    /// `retrying`, `failed`, `idle`.
    State {
        state: String,
        key_id: Option<String>,
        attempt: Option<u32>,
        detail: Option<String>,
    },
    /// Google refused a key (`invalid`) or it is over its allowance (`quota`).
    KeyProblem { key_id: String, kind: String, detail: String },
    /// How much of the file has been fed (files only).
    Progress { sent_secs: f64, total_secs: f64 },
    /// Seconds of audio waiting to be sent, at most every 500 ms while above a second, and once
    /// more with 0 when the queue has caught up.
    Backlog { secs: f64 },
}

/// Where a run's events go.
pub type Sink = Arc<dyn Fn(LiveEvent) + Send + Sync>;

pub struct LiveKey {
    pub id: String,
    pub secret: String,
}

pub struct LiveConfig {
    pub keys: Vec<LiveKey>,
    pub model: String,
    pub language_codes: Vec<String>,
    /// Words to recognise (`customVocabulary`), at most [`VOCABULARY_MAX`].
    pub vocabulary: Vec<String>,
}

/// Google takes up to 1,000 custom vocabulary terms.
pub const VOCABULARY_MAX: usize = 1_000;

/// Trimmed terms without empties or repeats (case-insensitive), at most [`VOCABULARY_MAX`].
pub fn clean_vocabulary(terms: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    terms
        .iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty() && seen.insert(t.to_lowercase()))
        .take(VOCABULARY_MAX)
        .collect()
}

/// The live model always writes word for word. In `SMART` mode Google sends the whole cleaned
/// transcript of the session with every finished turn, which this run (and the core) would
/// append again and again; bookish correction cleans the text afterwards instead.
pub const LIVE_MODE: &str = "VERBATIM";

/// The transcript, and why it stopped early when it did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveResult {
    pub text: String,
    /// Set when the run ended before every word was written: an English detail.
    pub failure: Option<String>,
    /// What kind of failure, for the webview to put in words: `location`, `invalid_key`,
    /// `quota`, `network`, `model_unavailable` or `unanswered_audio`.
    pub failure_code: Option<String>,
    /// With `unanswered_audio`: how many seconds of audio got no answer.
    pub failure_secs: Option<f64>,
    pub duration_secs: f64,
}

/// Sorts the core's failure text into a code (and the unanswered seconds when there are some).
pub fn failure_code(failure: &str) -> (&'static str, Option<f64>) {
    let lower = failure.to_lowercase();
    if let Some(n) = lower.strip_suffix(" s of audio got no answer") {
        return ("unanswered_audio", n.trim().parse::<f64>().ok());
    }
    if lower.starts_with("invalid:") {
        return ("invalid_key", None);
    }
    if lower.starts_with("quota:") {
        return ("quota", None);
    }
    if lower.contains("location is not") || lower.contains("user location") {
        return ("location", None);
    }
    if ["not found", "is not supported", "not supported for", "unsupported", "invalid argument", "invalid_argument"]
        .iter()
        .any(|w| lower.contains(w))
    {
        return ("model_unavailable", None);
    }
    ("network", None)
}

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

/// Sorts a message from Google (a close reason or an error body).
fn classify_text(text: &str, status: Option<u16>) -> Failure {
    let lower = text.to_lowercase();
    let detail = text.chars().take(300).collect::<String>();
    let has = |words: &[&str]| words.iter().any(|w| lower.contains(w));
    if has(&["api key not valid", "api_key_invalid", "api key expired", "unauthenticated", "permission_denied", "permission denied"])
        || matches!(status, Some(401 | 403))
    {
        return Failure::Key { kind: "invalid", detail };
    }
    if has(&["quota", "resource_exhausted", "resource exhausted", "rate limit", "too many requests"]) || status == Some(429) {
        return Failure::Key { kind: "quota", detail };
    }
    if has(&["overloaded", "unavailable", "high demand", "try again", "deadline", "internal error"]) {
        return Failure::Retry(detail);
    }
    if has(&["not found", "is not supported", "not supported for", "unsupported", "invalid argument", "invalid_argument", "location is not", "user location"])
        || matches!(status, Some(400 | 404))
    {
        return Failure::Fatal(detail);
    }
    Failure::Retry(detail)
}

/// Whether a close reason is about the key or its permissions.
fn names_auth(reason: &str) -> bool {
    let lower = reason.to_lowercase();
    ["api key", "api_key", "unauthenticated", "permission_denied", "permission denied"].iter().any(|w| lower.contains(w))
}

fn classify_close(frame: Option<&CloseFrame>) -> Failure {
    let Some(f) = frame else { return Failure::Retry("closed".into()) };
    let code: u16 = f.code.into();
    classify_close_code(code, &f.reason)
}

/// Google closes with 1008 (policy violation) for a refused key, but also after 120 s with no
/// client message and for other misuse. Only a reason that names the key or its permissions
/// marks the key invalid (which keeps it out of every Gemini model until it is tested again);
/// any other 1008 is tried again.
fn classify_close_code(code: u16, reason: &str) -> Failure {
    let detail = format!("{code} {reason}").trim().to_string();
    match classify_text(reason, None) {
        Failure::Retry(_) if code == 1008 && names_auth(reason) => Failure::Key { kind: "invalid", detail },
        Failure::Retry(_) => Failure::Retry(detail),
        other => other,
    }
}

fn classify_ws(e: tungstenite::Error) -> Failure {
    match e {
        tungstenite::Error::Http(resp) => {
            let status = resp.status().as_u16();
            let body = resp.body().as_ref().map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default();
            let text = if body.is_empty() { format!("HTTP {status}") } else { body };
            match classify_text(&text, Some(status)) {
                Failure::Retry(d) if status >= 500 || status == 408 => Failure::Retry(d),
                Failure::Retry(d) => Failure::Fatal(d),
                other => other,
            }
        }
        other => Failure::Retry(other.to_string()),
    }
}

fn tls_config() -> Arc<rustls::ClientConfig> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("TLS 1.2 and 1.3 are available")
        .with_root_certificates(roots)
        .with_no_client_auth();
    Arc::new(config)
}

fn set_read_timeout(ws: &Ws, t: Duration) {
    let sock = match ws.get_ref() {
        MaybeTlsStream::Plain(s) => s,
        MaybeTlsStream::Rustls(s) => s.get_ref(),
        _ => return,
    };
    let _ = sock.set_read_timeout(Some(t));
}

fn parse(msg: &Message) -> Option<Value> {
    match msg {
        Message::Text(t) => serde_json::from_str(t).ok(),
        Message::Binary(b) => serde_json::from_slice(b).ok(),
        _ => None,
    }
}

fn setup_message(cfg: &LiveConfig) -> Value {
    let mut transcription = json!({});
    if !cfg.language_codes.is_empty() {
        transcription["languageCodes"] = json!(cfg.language_codes);
    }
    transcription["mode"] = json!(LIVE_MODE);
    let vocabulary = clean_vocabulary(&cfg.vocabulary);
    if !vocabulary.is_empty() {
        transcription["customVocabulary"] = json!(vocabulary);
    }
    json!({
        "setup": {
            "model": format!("models/{}", cfg.model),
            "generationConfig": { "responseModalities": ["TEXT"] },
            "inputAudioTranscription": transcription,
        }
    })
}

fn audio_message(pcm: &[i16]) -> String {
    let mut bytes = Vec::with_capacity(pcm.len() * 2);
    for s in pcm {
        bytes.extend_from_slice(&s.to_le_bytes());
    }
    json!({
        "realtimeInput": {
            "audio": { "data": STANDARD.encode(&bytes), "mimeType": format!("audio/pcm;rate={RATE}") }
        }
    })
    .to_string()
}

const END_MESSAGE: &str = r#"{"realtimeInput":{"audioStreamEnd":true}}"#;

/// Seconds in a protobuf Duration as JSON gives it: `"1.5s"` (or `{seconds, nanos}`).
fn offset_secs(v: &Value) -> Option<f64> {
    match v {
        Value::String(s) => live_core::duration_secs(s),
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite() && *x >= 0.0),
        Value::Object(o) if o.contains_key("seconds") || o.contains_key("nanos") => {
            let num = |k: &str| match o.get(k) {
                Some(Value::Number(n)) => n.as_f64(),
                Some(Value::String(s)) => s.parse::<f64>().ok(),
                _ => None,
            };
            let secs = num("seconds").unwrap_or(0.0) + num("nanos").unwrap_or(0.0) / 1e9;
            (secs.is_finite() && secs >= 0.0).then_some(secs)
        }
        _ => None,
    }
}

/// What a server message says, in the order the run should hear it.
fn server_msgs(v: &Value) -> Result<Vec<ServerMsg>, Failure> {
    if let Some(err) = v.get("error") {
        return Err(classify_text(&err.to_string(), None));
    }
    let mut out = Vec::new();
    // `voiceActivity` sits beside the message's own content: an end of speech comes first, so
    // a finished turn in the same message can use its offset.
    if let Some(a) = v.get("voiceActivity")
        && a.get("type").and_then(Value::as_str) == Some("ACTIVITY_END")
    {
        out.push(ServerMsg::ActivityEnd(a.get("audioOffset").and_then(offset_secs)));
    }
    if let Some(sc) = v.get("serverContent") {
        if let Some(t) = sc.get("inputTranscription") {
            let text = t.get("text").and_then(Value::as_str).unwrap_or_default().to_string();
            out.push(ServerMsg::Final { text, end: t.get("endOffset").and_then(offset_secs) });
        }
        if let Some(t) = sc.pointer("/interimInputTranscription/text").and_then(Value::as_str) {
            out.push(ServerMsg::Interim(t.to_string()));
        }
    }
    if let Some(g) = v.get("goAway") {
        out.push(ServerMsg::GoAway(g.get("timeLeft").and_then(offset_secs).map(Duration::from_secs_f64)));
    }
    Ok(out)
}

// ---- network: addresses and proxy ---------------------------------------------------------

/// How long each resolved address gets to answer.
const DIAL_TIMEOUT: Duration = Duration::from_secs(4);

/// Tries `addrs` in turn, `preferred` first when it is among them (the address that worked
/// earlier in this run). After an IPv6 address fails, IPv4 addresses go first, since a broken
/// IPv6 route usually fails for every IPv6 address. Returns the stream and the address that
/// answered.
fn dial_any(
    addrs: Vec<SocketAddr>,
    preferred: Option<SocketAddr>,
    mut dial: impl FnMut(SocketAddr) -> std::io::Result<TcpStream>,
) -> Result<(TcpStream, SocketAddr), String> {
    let mut left = addrs;
    if let Some(p) = preferred
        && let Some(i) = left.iter().position(|a| *a == p)
    {
        let p = left.remove(i);
        left.insert(0, p);
    }
    let mut v6_failed = false;
    let mut last = "no address".to_string();
    while !left.is_empty() {
        let i = if v6_failed { left.iter().position(SocketAddr::is_ipv4).unwrap_or(0) } else { 0 };
        let addr = left.remove(i);
        match dial(addr) {
            Ok(s) => return Ok((s, addr)),
            Err(e) => {
                v6_failed |= addr.is_ipv6();
                last = format!("{addr}: {e}");
            }
        }
    }
    Err(last)
}

/// An HTTP proxy to tunnel through, from the environment.
#[derive(Debug, Clone, PartialEq)]
struct Proxy {
    host: String,
    port: u16,
    /// `user:password`, already decoded.
    auth: Option<String>,
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%'
            && i + 2 < b.len()
            && let Some(Ok(v)) = s.get(i + 1..i + 3).map(|h| u8::from_str_radix(h, 16))
        {
            out.push(v);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads `http://user:pass@host:port` (the scheme may be left out; the port defaults to 80).
/// Other schemes, such as `https://` (TLS to the proxy) or `socks5://`, are not handled here and
/// are ignored, so the run connects directly as before.
fn parse_proxy(url: &str) -> Option<Proxy> {
    let url = url.trim();
    let rest = match url.split_once("://") {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("http") => rest,
        Some(_) => return None,
        None => url,
    };
    let rest = rest.split('/').next().unwrap_or_default();
    let (auth, hostport) = match rest.rsplit_once('@') {
        Some((a, h)) => (Some(a), h),
        None => (None, rest),
    };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) if !p.contains(']') => (h, p.parse::<u16>().ok()?),
        _ => (hostport, 80),
    };
    let host = host.trim_start_matches('[').trim_end_matches(']').to_string();
    if host.is_empty() {
        return None;
    }
    let auth = auth.map(|a| match a.split_once(':') {
        Some((u, p)) => format!("{}:{}", percent_decode(u), percent_decode(p)),
        None => format!("{}:", percent_decode(a)),
    });
    Some(Proxy { host, port, auth })
}

/// Whether `NO_PROXY` exempts `host`: `*`, the host itself, or a domain it ends in (with or
/// without a leading dot).
fn no_proxy_matches(list: &str, host: &str) -> bool {
    let host = host.to_lowercase();
    list.split(',').map(|e| e.trim().to_lowercase()).filter(|e| !e.is_empty()).any(|e| {
        if e == "*" {
            return true;
        }
        let e = e.split(':').next().unwrap_or_default().trim_start_matches("*.").trim_start_matches('.').to_string();
        host == e || host.ends_with(&format!(".{e}"))
    })
}

/// The proxy for `host` from `HTTPS_PROXY`, `https_proxy`, `ALL_PROXY` or `all_proxy`, unless
/// `NO_PROXY`/`no_proxy` exempts it. `env` reads a variable (the real environment outside tests).
fn proxy_for(host: &str, env: impl Fn(&str) -> Option<String>) -> Option<Proxy> {
    let get = |names: &[&str]| names.iter().find_map(|n| env(n).filter(|v| !v.trim().is_empty()));
    if let Some(list) = get(&["NO_PROXY", "no_proxy"])
        && no_proxy_matches(&list, host)
    {
        return None;
    }
    get(&["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]).and_then(|u| parse_proxy(&u))
}

/// Asks the proxy on `stream` to open a tunnel to `host:port` (HTTP `CONNECT`). Returns once the
/// proxy answers 2xx; anything the proxy sent after its answer would be lost, but a proxy sends
/// nothing before the client speaks TLS.
fn tunnel(stream: &mut TcpStream, proxy: &Proxy, host: &str, port: u16) -> Result<(), String> {
    let mut req = format!("CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n");
    if let Some(auth) = &proxy.auth {
        req.push_str(&format!("Proxy-Authorization: Basic {}\r\n", STANDARD.encode(auth)));
    }
    req.push_str("\r\n");
    stream.write_all(req.as_bytes()).map_err(|e| format!("proxy: {e}"))?;
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if head.len() > 16 * 1024 {
            return Err("proxy: answer too long".into());
        }
        match stream.read(&mut byte) {
            Ok(0) => return Err("proxy: closed the connection".into()),
            Ok(_) => head.push(byte[0]),
            Err(e) => return Err(format!("proxy: {e}")),
        }
    }
    let text = String::from_utf8_lossy(&head);
    let status = text.lines().next().unwrap_or_default().to_string();
    let code = status.split_whitespace().nth(1).and_then(|c| c.parse::<u16>().ok()).unwrap_or(0);
    if (200..300).contains(&code) { Ok(()) } else { Err(format!("proxy refused the tunnel: {status}")) }
}

/// A TCP connection to Google, through the environment's HTTP proxy when there is one. `good`
/// keeps the address that answered, for the rest of the run.
fn open_tcp(good: &mut Option<SocketAddr>) -> Result<TcpStream, Failure> {
    let proxy = proxy_for(HOST, |n| std::env::var(n).ok());
    let (target, port) = match &proxy {
        Some(p) => (p.host.clone(), p.port),
        None => (HOST.to_string(), 443),
    };
    let addrs: Vec<SocketAddr> =
        (target.as_str(), port).to_socket_addrs().map_err(|e| Failure::Retry(e.to_string()))?.collect();
    let (mut tcp, addr) =
        dial_any(addrs, *good, |a| TcpStream::connect_timeout(&a, DIAL_TIMEOUT)).map_err(Failure::Retry)?;
    *good = Some(addr);
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(15)));
    let _ = tcp.set_nodelay(true);
    if let Some(p) = &proxy {
        tunnel(&mut tcp, p, HOST, 443).map_err(Failure::Retry)?;
    }
    Ok(tcp)
}

/// Opens a session and waits for Google to accept its setup.
fn connect(
    key: &LiveKey,
    cfg: &LiveConfig,
    tls: &Arc<rustls::ClientConfig>,
    cancel: &AtomicBool,
    good: &mut Option<SocketAddr>,
) -> Result<Ws, Failure> {
    let hide = |s: String| s.replace(&key.secret, "***");
    let tcp = open_tcp(good)?;
    let url = format!("wss://{HOST}{PATH}?key={}", key.secret);
    let (mut ws, _) = tungstenite::client_tls_with_config(
        url.as_str(),
        tcp,
        None,
        Some(tungstenite::Connector::Rustls(tls.clone())),
    )
    .map_err(|e| match e {
        tungstenite::HandshakeError::Failure(err) => match classify_ws(err) {
            Failure::Key { kind, detail } => Failure::Key { kind, detail: hide(detail) },
            Failure::Fatal(d) => Failure::Fatal(hide(d)),
            Failure::Retry(d) => Failure::Retry(hide(d)),
        },
        tungstenite::HandshakeError::Interrupted(_) => Failure::Retry("handshake timed out".into()),
    })?;
    ws.send(Message::Text(setup_message(cfg).to_string()))
        .map_err(|e| Failure::Retry(hide(e.to_string())))?;
    // Short reads from here on, so a cancel is seen while the setup is awaited.
    set_read_timeout(&ws, Duration::from_millis(200));
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        match ws.read() {
            Ok(Message::Close(f)) => return Err(classify_close(f.as_ref())),
            Ok(m) => {
                if let Some(v) = parse(&m) {
                    if v.get("setupComplete").is_some() {
                        break;
                    }
                    if let Some(err) = v.get("error") {
                        return Err(classify_text(&err.to_string(), None));
                    }
                }
            }
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(e) => return Err(classify_ws(e)),
        }
        if cancel.load(Ordering::SeqCst) {
            let _ = ws.close(None);
            return Err(Failure::Retry("cancelled".into()));
        }
        if Instant::now() > deadline {
            return Err(Failure::Retry("setup timed out".into()));
        }
    }
    set_read_timeout(&ws, TICK);
    Ok(ws)
}

fn close(mut ws: Ws) {
    let _ = ws.close(None);
    for _ in 0..10 {
        match ws.read() {
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
}

/// The run's world: the real clock, one WebSocket at a time, the audio source and the webview.
struct WsIo<'a> {
    cfg: &'a LiveConfig,
    tls: Arc<rustls::ClientConfig>,
    ws: Option<Ws>,
    /// Messages read but not yet handed over (one server message may say several things).
    queue: VecDeque<ServerMsg>,
    start: Instant,
    input: Receiver<Input>,
    input_ended: bool,
    cancel: Arc<AtomicBool>,
    sink: Sink,
    /// Unsent blocks, for a file feeder that waits for them.
    backlog: Option<Arc<AtomicUsize>>,
    /// The address that answered, tried first next time.
    good_addr: Option<SocketAddr>,
    /// When the backlog was last reported, and whether the webview is showing one.
    backlog_said: Option<Instant>,
    backlog_shown: bool,
}

impl WsIo<'_> {
    fn send(&mut self, text: String) -> Result<(), Failure> {
        let ws = self.ws.as_mut().ok_or_else(|| Failure::Retry("not connected".into()))?;
        ws.send(Message::Text(text)).map_err(|e| Failure::Retry(e.to_string()))
    }

    fn key_id(&self, key: usize) -> String {
        self.cfg.keys.get(key).map(|k| k.id.clone()).unwrap_or_default()
    }
}

impl Io for WsIo<'_> {
    fn now(&self) -> Duration {
        self.start.elapsed()
    }

    fn sleep(&mut self, d: Duration) {
        std::thread::sleep(d);
    }

    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    fn input(&mut self, wait: bool) -> Option<Input> {
        if self.input_ended {
            if wait {
                std::thread::sleep(TICK);
            }
            return None;
        }
        let got = if wait {
            match self.input.recv_timeout(TICK) {
                Ok(i) => Some(i),
                Err(RecvTimeoutError::Timeout) => return None,
                Err(RecvTimeoutError::Disconnected) => None,
            }
        } else {
            match self.input.try_recv() {
                Ok(i) => Some(i),
                Err(TryRecvError::Empty) => return None,
                Err(TryRecvError::Disconnected) => None,
            }
        };
        match got {
            Some(Input::End) | None => {
                self.input_ended = true;
                Some(Input::End)
            }
            other => other,
        }
    }

    fn connect(&mut self, key: usize) -> Result<(), Failure> {
        self.close();
        let k = self.cfg.keys.get(key).ok_or_else(|| Failure::Fatal("no key".into()))?;
        self.ws = Some(connect(k, self.cfg, &self.tls, &self.cancel, &mut self.good_addr)?);
        Ok(())
    }

    fn send_audio(&mut self, pcm: &[i16]) -> Result<(), Failure> {
        self.send(audio_message(pcm))
    }

    fn send_end(&mut self) -> Result<(), Failure> {
        self.send(END_MESSAGE.to_string())
    }

    fn read(&mut self) -> Result<Option<ServerMsg>, Failure> {
        if let Some(m) = self.queue.pop_front() {
            return Ok(Some(m));
        }
        let ws = self.ws.as_mut().ok_or_else(|| Failure::Retry("not connected".into()))?;
        let msg = match ws.read() {
            Ok(m) => m,
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                return Ok(None);
            }
            Err(e) => return Err(classify_ws(e)),
        };
        if let Message::Close(f) = &msg {
            return Err(classify_close(f.as_ref()));
        }
        let Some(v) = parse(&msg) else { return Ok(None) };
        self.queue.extend(server_msgs(&v)?);
        Ok(self.queue.pop_front())
    }

    fn close(&mut self) {
        self.queue.clear();
        if let Some(ws) = self.ws.take() {
            close(ws);
        }
    }

    fn emit(&mut self, ev: Event) {
        let ev = match ev {
            Event::Interim(text) => LiveEvent::Interim { text },
            Event::Final { text, paragraph } => LiveEvent::Final { text, paragraph },
            Event::State { state, key, attempt, detail } => {
                LiveEvent::State { state: state.into(), key_id: key.map(|k| self.key_id(k)), attempt, detail }
            }
            Event::KeyProblem { key, kind, detail } => {
                LiveEvent::KeyProblem { key_id: self.key_id(key), kind: kind.into(), detail }
            }
        };
        (self.sink)(ev);
    }

    fn backlog(&mut self, unsent: usize) {
        if let Some(b) = &self.backlog {
            b.store(unsent, Ordering::SeqCst);
        }
        // More than a second waiting is worth showing, at most twice a second.
        if unsent > 10 {
            if self.backlog_said.is_none_or(|t| t.elapsed() >= Duration::from_millis(500)) {
                self.backlog_said = Some(Instant::now());
                self.backlog_shown = true;
                (self.sink)(LiveEvent::Backlog { secs: unsent as f64 * BLOCK as f64 / RATE as f64 });
            }
        } else if self.backlog_shown {
            self.backlog_shown = false;
            self.backlog_said = None;
            (self.sink)(LiveEvent::Backlog { secs: 0.0 });
        }
    }
}

/// Runs the core over the WebSocket until the input has ended and its words are written.
fn run(
    cfg: &LiveConfig,
    input: Receiver<Input>,
    cancel: Arc<AtomicBool>,
    sink: Sink,
    backlog: Option<Arc<AtomicUsize>>,
    opt: Options,
) -> Result<LiveResult, String> {
    let mut io = WsIo {
        cfg,
        tls: tls_config(),
        ws: None,
        queue: VecDeque::new(),
        start: Instant::now(),
        input,
        input_ended: false,
        cancel,
        sink,
        backlog,
        good_addr: None,
        backlog_said: None,
        backlog_shown: false,
    };
    let out = Core::new(opt).run(&mut io);
    io.close();
    if out.cancelled {
        return Err("cancelled".into());
    }
    let (failure_code, failure_secs) = match out.failure.as_deref().map(failure_code) {
        Some((code, secs)) => (Some(code.to_string()), secs),
        None => (None, None),
    };
    Ok(LiveResult { text: out.text, failure: out.failure, failure_code, failure_secs, duration_secs: out.audio_secs })
}

/// Loudness (RMS, 0..1) of each 100 ms block and whether it sounds like speech, against a
/// slowly rising noise floor (the recorder uses the same rule).
fn block_levels(samples: &[i16]) -> Vec<(bool, f32)> {
    let mut floor = 0.0f32;
    samples
        .chunks(BLOCK)
        .map(|block| {
            let sum: f64 = block.iter().map(|&s| (s as f64) * (s as f64)).sum();
            let rms = ((sum / block.len().max(1) as f64).sqrt() / 32768.0) as f32;
            if floor == 0.0 || rms < floor {
                floor = rms;
            } else {
                floor += (rms - floor) * 0.01;
            }
            (rms > (floor * 2.5).max(0.006), rms)
        })
        .collect()
}

/// Feeds the blocks at `pace` times real time, waiting while too much is queued and unsent.
fn feed(
    samples: Vec<i16>,
    pace: f64,
    tx: mpsc::Sender<Input>,
    backlog: Arc<AtomicUsize>,
    stop: Arc<AtomicBool>,
    sink: Sink,
) {
    let total_secs = samples.len() as f64 / RATE as f64;
    let levels = block_levels(&samples);
    let step = Duration::from_secs_f64(0.1 / pace);
    let mut due = Instant::now();
    let mut heard = false;
    let mut reported = Instant::now();
    for (i, block) in samples.chunks(BLOCK).enumerate() {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        while backlog.load(Ordering::SeqCst) > BACKLOG_MAX {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(TICK);
            due = Instant::now();
        }
        let (loud, level) = levels[i];
        heard |= loud;
        // Silence before the first words is skipped through.
        if heard {
            let now = Instant::now();
            if due > now {
                std::thread::sleep(due - now);
            }
            // Never bank more than a second of lateness, so a slow moment is not
            // followed by a burst.
            due += step;
            let floor = Instant::now().checked_sub(Duration::from_secs(1)).unwrap_or_else(Instant::now);
            if due < floor {
                due = floor;
            }
        }
        let b = live_core::Block { pcm: block.to_vec(), quiet: !loud, level };
        if tx.send(Input::Block(b)).is_err() {
            return;
        }
        if reported.elapsed() >= Duration::from_millis(500) {
            reported = Instant::now();
            let sent_secs = ((i + 1) * BLOCK) as f64 / RATE as f64;
            sink(LiveEvent::Progress { sent_secs: sent_secs.min(total_secs), total_secs });
        }
    }
    sink(LiveEvent::Progress { sent_secs: total_secs, total_secs });
}

/// Transcribes the audio file at `path`. Returns when the last words are written, the run
/// failed for good, or with `Err("cancelled")` once `cancel` is set.
pub fn transcribe_file(
    cfg: LiveConfig,
    path: &Path,
    pace: f64,
    cancel: Arc<AtomicBool>,
    sink: Sink,
) -> Result<LiveResult, String> {
    if cfg.keys.is_empty() {
        return Err("no_keys".into());
    }
    // A decode error is marked, so the webview can tell it from a failure of the run.
    let samples = super::audio::decode_mono_16k(path).map_err(|e| format!("audio_read: {e}"))?;
    let duration_secs = samples.len() as f64 / RATE as f64;
    let pace = pace.clamp(0.5, 8.0);
    let backlog = Arc::new(AtomicUsize::new(0));
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel::<Input>();
    {
        let (backlog, stop, sink) = (backlog.clone(), stop.clone(), sink.clone());
        std::thread::Builder::new()
            .name("agyshell-live-feed".into())
            .spawn(move || feed(samples, pace, tx, backlog, stop, sink))
            .map_err(|e| e.to_string())?;
    }
    let opt = Options { keys: cfg.keys.len(), max_speed: (pace * 1.5).clamp(MIC_CATCH_UP, 8.0), live_input: false };
    let result = run(&cfg, rx, cancel, sink, Some(backlog), opt);
    // Lets a feeder that is still waiting see the end.
    stop.store(true, Ordering::SeqCst);
    result.map(|r| LiveResult { duration_secs, ..r })
}

/// Transcribes the microphone while it records: `input` carries the recorder's blocks (and its
/// pauses) and ends when the recording stops. Returns once the last words are written. If the
/// run fails for good it keeps taking the input until it ends, so the recording is never held
/// up.
pub fn transcribe_stream(
    cfg: LiveConfig,
    input: Receiver<Input>,
    cancel: Arc<AtomicBool>,
    sink: Sink,
) -> Result<LiveResult, String> {
    if cfg.keys.is_empty() {
        return Err("no_keys".into());
    }
    let opt = Options { keys: cfg.keys.len(), max_speed: MIC_CATCH_UP, live_input: true };
    run(&cfg, input, cancel, sink, None, opt)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_google_messages() {
        assert!(matches!(classify_text("API key not valid. Please pass a valid API key.", None), Failure::Key { kind: "invalid", .. }));
        assert!(matches!(classify_text("You exceeded your current quota", None), Failure::Key { kind: "quota", .. }));
        assert!(matches!(classify_text("The model is overloaded. Please try again later.", None), Failure::Retry(_)));
        assert!(matches!(classify_text("models/x is not found for API version v1beta", None), Failure::Fatal(_)));
        assert!(matches!(classify_text("", Some(503)), Failure::Retry(_)));
    }

    #[test]
    fn setup_names_the_model() {
        let cfg = LiveConfig { keys: vec![], model: "gemini-transcribe-live-1".into(), language_codes: vec!["fa-IR".into()], vocabulary: vec![] };
        let v = setup_message(&cfg);
        assert_eq!(v["setup"]["model"], "models/gemini-transcribe-live-1");
        assert_eq!(v["setup"]["inputAudioTranscription"]["languageCodes"][0], "fa-IR");
    }

    #[test]
    fn setup_is_always_verbatim() {
        let cfg = LiveConfig { keys: vec![], model: "gemini-transcribe-live-1".into(), language_codes: vec![], vocabulary: vec![] };
        let v = setup_message(&cfg);
        assert_eq!(v["setup"]["inputAudioTranscription"]["mode"], "VERBATIM");
        assert!(!v.to_string().contains("SMART"));
    }

    #[test]
    fn setup_carries_the_words_to_recognise() {
        let words = ["  اصول ", "Kifayah", "", "kifayah", "Najaf"].map(String::from).to_vec();
        let cfg = LiveConfig { keys: vec![], model: "gemini-transcribe-live-1".into(), language_codes: vec![], vocabulary: words };
        let v = setup_message(&cfg);
        assert_eq!(v["setup"]["inputAudioTranscription"]["customVocabulary"], json!(["اصول", "Kifayah", "Najaf"]));
        // No words, no field.
        let cfg = LiveConfig { keys: vec![], model: "m".into(), language_codes: vec![], vocabulary: vec![" ".into()] };
        assert!(setup_message(&cfg)["setup"]["inputAudioTranscription"].get("customVocabulary").is_none());
        // At most 1,000 terms are sent.
        let many: Vec<String> = (0..1_200).map(|i| format!("w{i}")).collect();
        assert_eq!(clean_vocabulary(&many).len(), VOCABULARY_MAX);
    }

    #[test]
    fn policy_close_marks_a_key_only_when_it_names_one() {
        assert!(matches!(classify_close_code(1008, "Request ABORTED: no client message"), Failure::Retry(_)));
        assert!(matches!(classify_close_code(1008, ""), Failure::Retry(_)));
        assert!(matches!(classify_close_code(1008, "API key not valid. Please pass a valid API key."), Failure::Key { kind: "invalid", .. }));
        assert!(matches!(classify_close_code(1008, "PERMISSION_DENIED"), Failure::Key { kind: "invalid", .. }));
        assert!(matches!(classify_close_code(1008, "Quota exceeded for this API key"), Failure::Key { kind: "quota", .. }));
        assert!(matches!(classify_close_code(1008, "The API key was revoked"), Failure::Key { kind: "invalid", .. }));
        assert!(matches!(classify_close_code(1011, "Internal error"), Failure::Retry(_)));
        assert!(matches!(classify_close_code(1007, "Request contains an invalid argument."), Failure::Fatal(_)));
    }

    // ---- network -------------------------------------------------------------------------

    fn env_of(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let vars: Vec<(String, String)> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |name| vars.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone())
    }

    #[test]
    fn proxy_comes_from_the_environment() {
        assert_eq!(proxy_for(HOST, env_of(&[])), None);
        let p = proxy_for(HOST, env_of(&[("HTTPS_PROXY", "http://10.0.0.1:3128")])).unwrap();
        assert_eq!((p.host.as_str(), p.port, p.auth), ("10.0.0.1", 3128, None));
        let p = proxy_for(HOST, env_of(&[("https_proxy", "proxy.lan:8080/")])).unwrap();
        assert_eq!((p.host.as_str(), p.port), ("proxy.lan", 8080));
        let p = proxy_for(HOST, env_of(&[("ALL_PROXY", "http://me:p%40ss@proxy.lan")])).unwrap();
        assert_eq!((p.host.as_str(), p.port, p.auth.as_deref()), ("proxy.lan", 80, Some("me:p@ss")));
        let p = proxy_for(HOST, env_of(&[("HTTPS_PROXY", "http://[::1]:9000")])).unwrap();
        assert_eq!((p.host.as_str(), p.port), ("::1", 9000));
        // HTTPS_PROXY wins over ALL_PROXY; unsupported schemes are ignored.
        let p = proxy_for(HOST, env_of(&[("ALL_PROXY", "http://a:1"), ("HTTPS_PROXY", "http://b:2")])).unwrap();
        assert_eq!(p.host, "b");
        assert_eq!(proxy_for(HOST, env_of(&[("ALL_PROXY", "socks5://a:1080")])), None);
        assert_eq!(proxy_for(HOST, env_of(&[("HTTPS_PROXY", "https://a:443")])), None);
        assert_eq!(proxy_for(HOST, env_of(&[("HTTPS_PROXY", "http://a:notaport")])), None);
    }

    #[test]
    fn no_proxy_exempts_matching_hosts() {
        let with = |list: &str| proxy_for(HOST, env_of(&[("HTTPS_PROXY", "http://p:1"), ("NO_PROXY", list)]));
        assert!(with("*").is_none());
        assert!(with("googleapis.com").is_none());
        assert!(with(".googleapis.com").is_none());
        assert!(with("localhost, *.googleapis.com").is_none());
        assert!(with("generativelanguage.googleapis.com:443").is_none());
        assert!(with("example.com,apis.com").is_some());
        assert!(with("").is_some());
    }

    /// A one-shot HTTP proxy on localhost: checks the CONNECT request, answers `status`, then
    /// sends `hello` through the "tunnel".
    fn fake_proxy(status: &'static str, want_auth: Option<&'static str>) -> (SocketAddr, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut head = Vec::new();
            let mut b = [0u8; 1];
            while !head.ends_with(b"\r\n\r\n") {
                s.read_exact(&mut b).unwrap();
                head.push(b[0]);
            }
            let head = String::from_utf8(head).unwrap();
            if let Some(auth) = want_auth {
                assert!(head.contains(&format!("Proxy-Authorization: Basic {}\r\n", STANDARD.encode(auth))), "{head}");
            }
            s.write_all(format!("HTTP/1.1 {status}\r\nX-Note: hi\r\n\r\n").as_bytes()).unwrap();
            if status.starts_with('2') {
                s.write_all(b"hello").unwrap();
            }
            head
        });
        (addr, handle)
    }

    #[test]
    fn tunnel_through_a_proxy() {
        let (addr, server) = fake_proxy("200 Connection established", Some("me:p@ss"));
        let proxy = Proxy { host: "127.0.0.1".into(), port: addr.port(), auth: Some("me:p@ss".into()) };
        let mut s = TcpStream::connect(addr).unwrap();
        tunnel(&mut s, &proxy, HOST, 443).unwrap();
        let mut got = [0u8; 5];
        s.read_exact(&mut got).unwrap();
        assert_eq!(&got, b"hello", "bytes after the answer belong to the tunnel");
        let head = server.join().unwrap();
        assert!(head.starts_with(&format!("CONNECT {HOST}:443 HTTP/1.1\r\nHost: {HOST}:443\r\n")), "{head}");
    }

    #[test]
    fn a_refused_tunnel_is_a_retry_detail() {
        let (addr, server) = fake_proxy("407 Proxy Authentication Required", None);
        let proxy = Proxy { host: "127.0.0.1".into(), port: addr.port(), auth: None };
        let mut s = TcpStream::connect(addr).unwrap();
        let err = tunnel(&mut s, &proxy, HOST, 443).unwrap_err();
        assert!(err.contains("407"), "{err}");
        assert!(!server.join().unwrap().contains("Proxy-Authorization"));
    }

    #[test]
    fn dial_moves_to_ipv4_after_ipv6_fails_and_keeps_the_good_address() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let ok = listener.local_addr().unwrap();
        let v6a: SocketAddr = "[2001:db8::1]:443".parse().unwrap();
        let v6b: SocketAddr = "[2001:db8::2]:443".parse().unwrap();
        let v4a: SocketAddr = "192.0.2.1:443".parse().unwrap();
        let v4b: SocketAddr = "192.0.2.2:443".parse().unwrap();
        let mut tried = Vec::new();
        let dial = |tried: &mut Vec<SocketAddr>, a: SocketAddr, good: SocketAddr| {
            tried.push(a);
            if a == good { TcpStream::connect(ok) } else { Err(std::io::Error::new(ErrorKind::TimedOut, "timed out")) }
        };
        // IPv6 first as resolved; after it fails the IPv4 addresses go first.
        let (_, used) = dial_any(vec![v6a, v6b, v4a, v4b], None, |a| dial(&mut tried, a, v4b)).unwrap();
        assert_eq!(used, v4b);
        assert_eq!(tried, vec![v6a, v4a, v4b]);
        // The next connection of the run starts with the address that worked.
        tried.clear();
        let (_, used) = dial_any(vec![v6a, v6b, v4a, v4b], Some(v4b), |a| dial(&mut tried, a, v4b)).unwrap();
        assert_eq!(used, v4b);
        assert_eq!(tried, vec![v4b]);
        // Nothing answers: the last error is kept.
        tried.clear();
        let err = dial_any(vec![v4a, v6a], None, |a| dial(&mut tried, a, v4b)).unwrap_err();
        assert!(err.contains("2001:db8::1"), "{err}");
        assert_eq!(tried, vec![v4a, v6a]);
        assert_eq!(dial_any(vec![], None, |a| dial(&mut tried, a, v4b)).unwrap_err(), "no address");
    }

    #[test]
    fn failures_get_codes() {
        assert_eq!(failure_code("12.5 s of audio got no answer"), ("unanswered_audio", Some(12.5)));
        assert_eq!(failure_code("invalid: 1008 API key not valid").0, "invalid_key");
        assert_eq!(failure_code("quota: 429 RESOURCE_EXHAUSTED").0, "quota");
        assert_eq!(failure_code("User location is not supported for the API use.").0, "location");
        assert_eq!(failure_code("400 FAILED_PRECONDITION: billing").0, "network");
        assert_eq!(failure_code("models/x is not found for API version v1beta").0, "model_unavailable");
        assert_eq!(failure_code("last words missing").0, "network");
        assert_eq!(failure_code("connection reset by peer").0, "network");
    }

    /// A real run against Google, by hand: compares language hints and paces on one recording.
    /// Needs a key and a file, and costs live sessions:
    ///
    /// ```sh
    /// AGYSHELL_LIVE_KEY=... AGYSHELL_LIVE_WAV=/path/lesson.wav \
    ///   cargo test --locked --lib live_eval -- --ignored --nocapture
    /// ```
    ///
    /// Transcripts go to `src-tauri/target/live-eval/<language>-pace<n>.txt`. See AGENTS.md.
    #[test]
    #[ignore = "calls Google with a real key; run by hand"]
    fn live_eval() {
        let (Ok(secret), Ok(wav)) = (std::env::var("AGYSHELL_LIVE_KEY"), std::env::var("AGYSHELL_LIVE_WAV")) else {
            panic!("set AGYSHELL_LIVE_KEY and AGYSHELL_LIVE_WAV");
        };
        let model = std::env::var("AGYSHELL_LIVE_MODEL").unwrap_or_else(|_| "gemini-transcribe-live-1".into());
        let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/live-eval");
        std::fs::create_dir_all(&out).unwrap();
        let languages: [(&str, &[&str]); 4] =
            [("auto", &[]), ("fa-IR", &["fa-IR"]), ("ar-EG", &["ar-EG"]), ("fa+ar", &["fa-IR", "ar-EG"])];
        for (name, codes) in languages {
            for pace in [1.0, 2.0] {
                let cfg = LiveConfig {
                    keys: vec![LiveKey { id: "eval".into(), secret: secret.clone() }],
                    model: model.clone(),
                    language_codes: codes.iter().map(|c| c.to_string()).collect(),
                    vocabulary: vec![],
                };
                let started = Instant::now();
                let sink: Sink = Arc::new(|_| {});
                let res = transcribe_file(cfg, std::path::Path::new(&wav), pace, Arc::new(AtomicBool::new(false)), sink);
                let file = out.join(format!("{name}-pace{pace}.txt"));
                let body = match res {
                    Ok(r) => format!(
                        "language: {name}\npace: {pace}\naudio: {:.1} s\ntook: {:.1} s\nfailure: {}\n\n{}\n",
                        r.duration_secs,
                        started.elapsed().as_secs_f64(),
                        r.failure.as_deref().unwrap_or("none"),
                        r.text
                    ),
                    Err(e) => format!("language: {name}\npace: {pace}\nerror: {e}\n"),
                };
                std::fs::write(&file, body).unwrap();
                println!("wrote {}", file.display());
            }
        }
    }

    #[test]
    fn audio_is_base64_pcm() {
        let msg: Value = serde_json::from_str(&audio_message(&[1, -1])).unwrap();
        assert_eq!(msg["realtimeInput"]["audio"]["data"], "AQD//w==");
        assert_eq!(msg["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000");
    }

    #[test]
    fn hears_speech_over_quiet() {
        let mut s = vec![10i16; BLOCK * 5];
        s.extend(std::iter::repeat_n(8000i16, BLOCK * 2));
        let f = block_levels(&s);
        assert_eq!(f.len(), 7);
        assert!(!f[0].0 && !f[4].0);
        assert!(f[5].0 && f[6].0);
        assert!(f[5].1 > 0.2 && f[0].1 < 0.001);
    }

    #[test]
    fn reads_server_messages() {
        let msgs = |s: &str| server_msgs(&serde_json::from_str(s).unwrap()).unwrap();
        assert_eq!(
            msgs(r#"{"serverContent":{"interimInputTranscription":{"text":"سلام"}}}"#),
            [ServerMsg::Interim("سلام".into())]
        );
        assert_eq!(
            msgs(r#"{"serverContent":{"inputTranscription":{"text":"hello there","startOffset":"0.5s","endOffset":"2.300s"}}}"#),
            [ServerMsg::Final { text: "hello there".into(), end: Some(2.3) }]
        );
        assert_eq!(
            msgs(r#"{"serverContent":{"inputTranscription":{"text":"x","endOffset":{"seconds":"3","nanos":500000000}}}}"#),
            [ServerMsg::Final { text: "x".into(), end: Some(3.5) }]
        );
        assert_eq!(
            msgs(r#"{"serverContent":{"inputTranscription":{"text":"no offset"}}}"#),
            [ServerMsg::Final { text: "no offset".into(), end: None }]
        );
        assert_eq!(msgs(r#"{"goAway":{"timeLeft":"12s"}}"#), [ServerMsg::GoAway(Some(Duration::from_secs(12)))]);
        assert_eq!(msgs(r#"{"goAway":{}}"#), [ServerMsg::GoAway(None)]);
        assert_eq!(
            msgs(r#"{"voiceActivity":{"type":"ACTIVITY_END","audioOffset":"4.2s"},"serverContent":{"inputTranscription":{"text":"y"}}}"#),
            [ServerMsg::ActivityEnd(Some(4.2)), ServerMsg::Final { text: "y".into(), end: None }]
        );
        assert!(msgs(r#"{"voiceActivity":{"type":"ACTIVITY_START","audioOffset":"1s"}}"#).is_empty());
        assert!(msgs(r#"{"usageMetadata":{"totalTokenCount":5}}"#).is_empty());
        assert!(matches!(
            server_msgs(&serde_json::from_str(r#"{"error":{"message":"API key not valid"}}"#).unwrap()),
            Err(Failure::Key { kind: "invalid", .. })
        ));
    }
}
