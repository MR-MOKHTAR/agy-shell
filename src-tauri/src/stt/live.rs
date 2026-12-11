//! Live transcription with Gemini Transcribe Live over the Live API WebSocket.
//!
//! The recorder hands this thread 100 ms blocks of 16 kHz mono PCM. The thread keeps every block
//! that no finished turn has covered yet (`pending`), so when the connection drops, Google is
//! busy or a key is refused, the next connection is sent that audio again and no words are lost.
//!
//! A Live session ends after 10 minutes, so after 9 minutes the thread waits for a quiet moment
//! (or at most 9¾ minutes), tells Google the audio has ended, waits for the last words and opens
//! a new session. While a session is being replaced the recorder keeps queuing audio, which the
//! new session gets first. A pause in the recording closes the session the same way, so a long
//! pause does not run down the session's ten minutes.
//!
//! The key never leaves Rust; it is only put on the WebSocket address here.

use std::collections::VecDeque;
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};
use tauri::ipc::Channel;
use tungstenite::protocol::CloseFrame;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

use super::record::{OUT_RATE, RecEvent};

const HOST: &str = "generativelanguage.googleapis.com";
const PATH: &str = "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
/// After this long a session is replaced at the next quiet moment.
const ROTATE_AFTER: Duration = Duration::from_secs(540);
/// ...and at this point whatever is being said.
const ROTATE_HARD: Duration = Duration::from_secs(585);
/// 300 ms of quiet counts as a pause between words.
const QUIET_BLOCKS: u32 = 3;
/// At most 90 s of audio is kept for sending again.
const PENDING_MAX: usize = 900;
/// How long a closing session may take to send its last words.
const FLUSH_WAIT: Duration = Duration::from_secs(6);
/// With no words on the way, a closing session ends after this much quiet.
const FLUSH_GRACE: Duration = Duration::from_millis(900);
/// Waits between tries after a failure, in seconds.
const BACKOFF: [u64; 5] = [1, 2, 4, 8, 15];
/// Failures on one key before the next key is tried.
const FAILS_PER_KEY: u32 = 4;
/// Tries left to send the last words after the recording stopped.
const FINAL_TRIES: u32 = 3;

pub struct LiveKey {
    pub id: String,
    pub secret: String,
}

pub struct LiveConfig {
    pub keys: Vec<LiveKey>,
    pub model: String,
    pub language_codes: Vec<String>,
    pub mode: String,
}

pub enum LiveMsg {
    Audio { pcm: Vec<i16>, quiet: bool },
    Pause,
    Resume,
}

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

/// Why a connection ended or could not start.
#[derive(Debug, PartialEq)]
enum Failure {
    /// The key was refused (`invalid`) or its allowance is spent (`quota`).
    Key { kind: &'static str, detail: String },
    /// The model or the request is not accepted: trying again will not help.
    Fatal(String),
    /// Busy, a network drop or a timeout: try again.
    Retry(String),
}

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
    if has(&["not found", "is not supported", "not supported for", "unsupported", "invalid argument", "invalid_argument", "location is not"])
        || matches!(status, Some(400 | 404))
    {
        return Failure::Fatal(detail);
    }
    Failure::Retry(detail)
}

fn classify_close(frame: Option<&CloseFrame>) -> Failure {
    let Some(f) = frame else { return Failure::Retry("closed".into()) };
    let code: u16 = f.code.into();
    let reason = f.reason.to_string();
    match classify_text(&reason, None) {
        Failure::Retry(_) if code == 1008 => Failure::Key { kind: "invalid", detail: format!("{code} {reason}") },
        Failure::Retry(_) => Failure::Retry(format!("{code} {reason}").trim().to_string()),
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
    if !cfg.mode.is_empty() {
        transcription["mode"] = json!(cfg.mode);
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
            "audio": { "data": STANDARD.encode(&bytes), "mimeType": format!("audio/pcm;rate={OUT_RATE}") }
        }
    })
    .to_string()
}

const END_MESSAGE: &str = r#"{"realtimeInput":{"audioStreamEnd":true}}"#;

/// Opens a session and waits for Google to accept its setup.
fn connect(key: &LiveKey, cfg: &LiveConfig, tls: &Arc<rustls::ClientConfig>) -> Result<Ws, Failure> {
    let hide = |s: String| s.replace(&key.secret, "***");
    let addr = (HOST, 443)
        .to_socket_addrs()
        .map_err(|e| Failure::Retry(e.to_string()))?
        .next()
        .ok_or_else(|| Failure::Retry("no address".into()))?;
    let tcp = TcpStream::connect_timeout(&addr, Duration::from_secs(10)).map_err(|e| Failure::Retry(e.to_string()))?;
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(15)));
    let _ = tcp.set_nodelay(true);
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
        if Instant::now() > deadline {
            return Err(Failure::Retry("setup timed out".into()));
        }
    }
    set_read_timeout(&ws, Duration::from_millis(20));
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

#[derive(Debug, Clone, Copy, PartialEq)]
enum EndKind {
    Pause,
    Rotate,
    Finish,
}

struct Session {
    ws: Ws,
    opened: Instant,
    /// Set once `audioStreamEnd` is sent: when, and why.
    ending: Option<(Instant, EndKind)>,
    last_message: Instant,
    /// Google said the session will end soon.
    go_away: bool,
    /// A turn is being spoken (interim text not yet finished).
    open_turn: bool,
    /// A finished turn arrived in this session.
    had_final: bool,
}

struct Live {
    cfg: LiveConfig,
    events: Channel<RecEvent>,
    tls: Arc<rustls::ClientConfig>,
    /// Blocks not yet covered by a finished turn, and whether each one is quiet.
    pending: VecDeque<(Vec<i16>, bool)>,
    /// How many of `pending` the current session has been sent.
    sent: usize,
    loud: usize,
    quiet_run: u32,
    dead: Vec<bool>,
    key: usize,
    fails: u32,
    attempts: u32,
    next_try: Instant,
    paused: bool,
    input_done: bool,
    final_tries: u32,
}

impl Live {
    fn emit_state(&self, state: &str, attempt: Option<u32>, detail: Option<String>) {
        let _ = self.events.send(RecEvent::Live {
            state: state.into(),
            key_id: Some(self.cfg.keys[self.key].id.clone()),
            attempt,
            detail,
        });
    }

    fn push(&mut self, pcm: Vec<i16>, quiet: bool) {
        self.quiet_run = if quiet { self.quiet_run + 1 } else { 0 };
        if !quiet {
            self.loud += 1;
        }
        self.pending.push_back((pcm, quiet));
        while self.pending.len() > PENDING_MAX {
            if let Some((_, q)) = self.pending.pop_front()
                && !q
            {
                self.loud -= 1;
            }
            self.sent = self.sent.saturating_sub(1);
        }
    }

    /// A finished turn covers everything sent so far.
    fn confirm_sent(&mut self) {
        for (_, q) in self.pending.drain(..self.sent) {
            if !q {
                self.loud -= 1;
            }
        }
        self.sent = 0;
    }

    fn next_key(&mut self) -> bool {
        let n = self.cfg.keys.len();
        for step in 1..=n {
            let i = (self.key + step) % n;
            if !self.dead[i] {
                self.key = i;
                return true;
            }
        }
        false
    }

    /// Handles a failed connection. Returns false when live transcription has to stop.
    fn on_failure(&mut self, f: Failure) -> bool {
        let _ = self.events.send(RecEvent::Interim { text: String::new() });
        self.sent = 0;
        match f {
            Failure::Key { kind, detail } => {
                let _ = self.events.send(RecEvent::KeyProblem {
                    key_id: self.cfg.keys[self.key].id.clone(),
                    kind: kind.into(),
                    detail: detail.clone(),
                });
                self.dead[self.key] = true;
                if !self.next_key() {
                    self.emit_state("failed", None, Some(format!("no_keys: {detail}")));
                    return false;
                }
                self.fails = 0;
                self.next_try = Instant::now();
                self.emit_state("retrying", Some(self.attempts), None);
            }
            Failure::Fatal(detail) => {
                self.emit_state("failed", None, Some(detail));
                return false;
            }
            Failure::Retry(detail) => {
                self.fails += 1;
                self.attempts += 1;
                if self.fails >= FAILS_PER_KEY && self.cfg.keys.len() > 1 && self.next_key() {
                    self.fails = 1;
                }
                let wait = BACKOFF[(self.fails.saturating_sub(1) as usize).min(BACKOFF.len() - 1)];
                self.next_try = Instant::now() + Duration::from_secs(wait);
                self.emit_state("retrying", Some(self.attempts), Some(detail));
            }
        }
        if self.input_done {
            self.final_tries = self.final_tries.saturating_sub(1);
        }
        true
    }

    /// Takes everything the recorder has queued; with `block`, waits up to 20 ms for it.
    fn drain_input(&mut self, rx: &Receiver<LiveMsg>, block: bool) {
        if block && !self.input_done {
            match rx.recv_timeout(Duration::from_millis(20)) {
                Ok(m) => self.take(m),
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => return,
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    self.input_done = true;
                    return;
                }
            }
        }
        while !self.input_done {
            match rx.try_recv() {
                Ok(m) => self.take(m),
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => self.input_done = true,
            }
        }
    }

    fn take(&mut self, m: LiveMsg) {
        match m {
            LiveMsg::Audio { pcm, quiet } => self.push(pcm, quiet),
            LiveMsg::Pause => self.paused = true,
            LiveMsg::Resume => self.paused = false,
        }
    }

    fn begin_end(&self, s: &mut Session, kind: EndKind) -> Result<(), Failure> {
        s.ending = Some((Instant::now(), kind));
        s.ws.send(Message::Text(END_MESSAGE.into())).map_err(|e| Failure::Retry(e.to_string()))
    }

    /// Reads one message (or none within 20 ms).
    fn read(&mut self, s: &mut Session) -> Result<(), Failure> {
        let msg = match s.ws.read() {
            Ok(m) => m,
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                return Ok(());
            }
            Err(e) => return Err(classify_ws(e)),
        };
        if let Message::Close(f) = &msg {
            return Err(classify_close(f.as_ref()));
        }
        let Some(v) = parse(&msg) else { return Ok(()) };
        s.last_message = Instant::now();
        if let Some(err) = v.get("error") {
            return Err(classify_text(&err.to_string(), None));
        }
        if v.get("goAway").is_some() {
            s.go_away = true;
        }
        if let Some(sc) = v.get("serverContent") {
            if let Some(t) = sc.pointer("/interimInputTranscription/text").and_then(Value::as_str) {
                s.open_turn = !t.trim().is_empty();
                let _ = self.events.send(RecEvent::Interim { text: t.to_string() });
            }
            if let Some(t) = sc.pointer("/inputTranscription/text").and_then(Value::as_str) {
                s.open_turn = false;
                s.had_final = true;
                self.fails = 0;
                self.confirm_sent();
                let _ = self.events.send(RecEvent::Interim { text: String::new() });
                if !t.trim().is_empty() {
                    let _ = self.events.send(RecEvent::Final { text: t.to_string() });
                }
            }
        }
        Ok(())
    }

    /// One turn of the loop with an open session. Returns the session if it stays open.
    fn step(&mut self, mut s: Session) -> Result<Option<Session>, Failure> {
        if s.ending.is_none() {
            // Send what is queued, a few blocks per turn so a backlog goes out quickly
            // without starving the reads.
            let mut n = 0;
            while self.sent < self.pending.len() && n < 5 {
                let msg = audio_message(&self.pending[self.sent].0);
                s.ws.send(Message::Text(msg)).map_err(|e| Failure::Retry(e.to_string()))?;
                self.sent += 1;
                n += 1;
            }
            let all_sent = self.sent == self.pending.len();
            let age = s.opened.elapsed();
            if all_sent && self.input_done {
                self.begin_end(&mut s, EndKind::Finish)?;
            } else if all_sent && self.paused {
                self.begin_end(&mut s, EndKind::Pause)?;
            } else if age >= ROTATE_HARD || ((age >= ROTATE_AFTER || s.go_away) && self.quiet_run >= QUIET_BLOCKS) {
                self.emit_state("rotating", None, None);
                self.begin_end(&mut s, EndKind::Rotate)?;
            }
        }
        self.read(&mut s)?;
        if let Some((since, kind)) = s.ending {
            let quiet_for = s.last_message.elapsed().min(since.elapsed());
            let done = since.elapsed() >= FLUSH_WAIT || (!s.open_turn && quiet_for >= FLUSH_GRACE);
            if done {
                let had_final = s.had_final;
                close(s.ws);
                match kind {
                    EndKind::Rotate => {
                        // Audio queued while the session was closing goes to the next one.
                        self.sent = 0;
                        self.next_try = Instant::now();
                        if had_final {
                            self.emit_state("rotated", None, None);
                        }
                    }
                    EndKind::Pause | EndKind::Finish => {
                        self.sent = 0;
                        self.emit_state("idle", None, None);
                    }
                }
                return Ok(None);
            }
        }
        Ok(Some(s))
    }
}

pub fn spawn(cfg: LiveConfig, rx: Receiver<LiveMsg>, cancel: Arc<AtomicBool>, events: Channel<RecEvent>) {
    let fallback = events.clone();
    let started = std::thread::Builder::new()
        .name("agyshell-live".into())
        .spawn(move || run(cfg, rx, cancel, events));
    if started.is_err() {
        let _ = fallback.send(RecEvent::LiveEnded);
    }
}

fn run(cfg: LiveConfig, rx: Receiver<LiveMsg>, cancel: Arc<AtomicBool>, events: Channel<RecEvent>) {
    if cfg.keys.is_empty() {
        let _ = events.send(RecEvent::Live { state: "failed".into(), key_id: None, attempt: None, detail: Some("no_keys".into()) });
        let _ = events.send(RecEvent::LiveEnded);
        return;
    }
    let n = cfg.keys.len();
    let mut live = Live {
        cfg,
        events: events.clone(),
        tls: tls_config(),
        pending: VecDeque::new(),
        sent: 0,
        loud: 0,
        quiet_run: 0,
        dead: vec![false; n],
        key: 0,
        fails: 0,
        attempts: 0,
        next_try: Instant::now(),
        paused: false,
        input_done: false,
        final_tries: FINAL_TRIES,
    };
    let mut session: Option<Session> = None;
    let mut announced_idle = true;

    loop {
        if cancel.load(Ordering::SeqCst) {
            if let Some(s) = session.take() {
                close(s.ws);
            }
            break;
        }
        live.drain_input(&rx, session.is_none());

        match session.take() {
            Some(s) => match live.step(s) {
                Ok(Some(s)) => session = Some(s),
                Ok(None) => {
                    announced_idle = true;
                    if live.input_done {
                        if live.loud == 0 {
                            break;
                        }
                        // Words that got no transcript yet: a few more tries, then stop.
                        live.final_tries = live.final_tries.saturating_sub(1);
                    }
                }
                Err(f) => {
                    announced_idle = false;
                    if !live.on_failure(f) {
                        break;
                    }
                }
            },
            None => {
                // Open a session only when there is speech to send, so silence and pauses
                // do not spend the session's minutes.
                let want = live.loud > 0 && (!live.paused || live.input_done);
                if live.input_done && (!want || live.final_tries == 0) {
                    break;
                }
                if want && Instant::now() >= live.next_try {
                    if announced_idle {
                        live.emit_state("connecting", None, None);
                    }
                    match connect(&live.cfg.keys[live.key], &live.cfg, &live.tls) {
                        Ok(ws) => {
                            live.sent = 0;
                            live.emit_state("open", None, None);
                            let now = Instant::now();
                            session = Some(Session {
                                ws,
                                opened: now,
                                ending: None,
                                last_message: now,
                                go_away: false,
                                open_turn: false,
                                had_final: false,
                            });
                        }
                        Err(f) => {
                            announced_idle = false;
                            if !live.on_failure(f) {
                                break;
                            }
                        }
                    }
                } else if !want {
                    std::thread::sleep(Duration::from_millis(5));
                }
            }
        }
    }
    let _ = events.send(RecEvent::Interim { text: String::new() });
    let _ = events.send(RecEvent::LiveEnded);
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
        let cfg = LiveConfig { keys: vec![], model: "gemini-transcribe-live-1".into(), language_codes: vec!["fa".into()], mode: "VERBATIM".into() };
        let v = setup_message(&cfg);
        assert_eq!(v["setup"]["model"], "models/gemini-transcribe-live-1");
        assert_eq!(v["setup"]["inputAudioTranscription"]["languageCodes"][0], "fa");
    }

    #[test]
    fn audio_is_base64_pcm() {
        let msg: Value = serde_json::from_str(&audio_message(&[1, -1])).unwrap();
        assert_eq!(msg["realtimeInput"]["audio"]["data"], "AQD//w==");
        assert_eq!(msg["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000");
    }
}
