//! Gemini Transcribe Live as an ordinary transcription model: an audio file is decoded to
//! 16 kHz mono PCM and streamed to the Live API WebSocket in 100 ms blocks, like a microphone
//! would, and the finished turns are joined into the transcript.
//!
//! Every block that no finished turn has covered yet stays in `pending`, so when the connection
//! drops, Google is busy or a key is refused, the next connection is sent that audio again and
//! no words are lost. Failures wait 1, 2, 4, 8 and 15 seconds; after four failures (or at once
//! when a key is refused) the next key takes over.
//!
//! A Live session ends after 10 minutes, so after 9 minutes (of time or of audio sent, whichever
//! is more) the session waits for a quiet moment, or at most 9¾ minutes, tells Google the audio
//! has ended, waits for the last words and a new session takes over with what is left.
//!
//! The model is made for live speech, so the file is fed at the pace the user chose (real time
//! by default); the feeder waits whenever more than a few seconds are queued and unsent, so a
//! reconnect never builds up a large backlog.
//!
//! The key never leaves Rust; it is only put on the WebSocket address here.

use std::collections::VecDeque;
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, TryRecvError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::ipc::Channel;
use tungstenite::protocol::CloseFrame;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

const HOST: &str = "generativelanguage.googleapis.com";
const PATH: &str = "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
/// Sample rate of the audio sent.
const RATE: usize = 16_000;
/// One block: 100 ms.
const BLOCK: usize = RATE / 10;
/// After this long a session is replaced at the next quiet moment.
const ROTATE_AFTER: Duration = Duration::from_secs(540);
/// ...and at this point whatever is being said.
const ROTATE_HARD: Duration = Duration::from_secs(585);
/// 300 ms of quiet counts as a pause between words.
const QUIET_BLOCKS: u32 = 3;
/// A pause this long before a turn starts a new paragraph (1.5 s).
const PARAGRAPH_BLOCKS: usize = 15;
/// Blocks kept for sending again; ten minutes.
const PENDING_MAX: usize = 6_000;
/// Quiet blocks kept before the first speech.
const LEAD_IN: usize = 30;
/// The feeder waits while this many blocks (3 s) are queued and unsent.
const BACKLOG_MAX: usize = 30;
/// How long a closing session may take to send its last words.
const FLUSH_WAIT: Duration = Duration::from_secs(6);
/// With no words on the way, a closing session ends after this much quiet.
const FLUSH_GRACE: Duration = Duration::from_millis(900);
/// Waits between tries after a failure, in seconds.
const BACKOFF: [u64; 5] = [1, 2, 4, 8, 15];
/// Failures on one key before the next key is tried.
const FAILS_PER_KEY: u32 = 4;
/// Tries left to send the last words after the file has been fed.
const FINAL_TRIES: u32 = 3;

/// What the webview hears about a run, in order.
#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum LiveEvent {
    /// The turn being spoken, replacing the previous interim text.
    Interim { text: String },
    /// A finished turn; `paragraph` when a long pause came before it.
    Final { text: String, paragraph: bool },
    /// The connection's state (`connecting`, `open`, `rotating`, `rotated`, `idle`,
    /// `retrying`, `failed`).
    State {
        state: String,
        key_id: Option<String>,
        attempt: Option<u32>,
        detail: Option<String>,
    },
    /// Google refused a key (`invalid` or `quota`); the next key takes over.
    KeyProblem { key_id: String, kind: String, detail: String },
    /// How much of the file has been sent.
    Progress { sent_secs: f64, total_secs: f64 },
}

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

/// The transcript, and why it stopped early when it did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveResult {
    pub text: String,
    /// Set when the run ended before every word was written.
    pub failure: Option<String>,
    pub duration_secs: f64,
}

struct Block {
    pcm: Vec<i16>,
    quiet: bool,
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
            "audio": { "data": STANDARD.encode(&bytes), "mimeType": format!("audio/pcm;rate={RATE}") }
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
    Rotate,
    Finish,
}

struct Session {
    ws: Ws,
    opened: Instant,
    /// Blocks sent in this session.
    sent_blocks: usize,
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

impl Session {
    /// The session's age: its time or its audio, whichever is longer.
    fn age(&self) -> Duration {
        self.opened.elapsed().max(Duration::from_millis(self.sent_blocks as u64 * 100))
    }
}

struct Live {
    cfg: LiveConfig,
    events: Channel<LiveEvent>,
    tls: Arc<rustls::ClientConfig>,
    /// Blocks not yet covered by a finished turn.
    pending: VecDeque<Block>,
    /// How many of `pending` the current session has been sent.
    sent: usize,
    loud: usize,
    quiet_run: u32,
    /// Unsent speech, shared with the feeder so it can wait.
    backlog: Arc<AtomicUsize>,
    dead: Vec<bool>,
    key: usize,
    fails: u32,
    attempts: u32,
    next_try: Instant,
    input_done: bool,
    final_tries: u32,
    text: String,
    last_failure: Option<String>,
}

impl Live {
    fn emit_state(&self, state: &str, attempt: Option<u32>, detail: Option<String>) {
        let _ = self.events.send(LiveEvent::State {
            state: state.into(),
            key_id: Some(self.cfg.keys[self.key].id.clone()),
            attempt,
            detail,
        });
    }

    fn push(&mut self, b: Block) {
        self.quiet_run = if b.quiet { self.quiet_run + 1 } else { 0 };
        if !b.quiet {
            self.loud += 1;
        }
        self.pending.push_back(b);
        // Before any speech only a short lead-in is worth sending.
        while self.loud == 0 && self.sent == 0 && self.pending.len() > LEAD_IN {
            self.pending.pop_front();
        }
        while self.pending.len() > PENDING_MAX {
            if let Some(b) = self.pending.pop_front()
                && !b.quiet
            {
                self.loud -= 1;
            }
            self.sent = self.sent.saturating_sub(1);
        }
    }

    fn publish_backlog(&self) {
        let unsent = if self.loud == 0 { 0 } else { self.pending.len() - self.sent };
        self.backlog.store(unsent, Ordering::SeqCst);
    }

    /// A finished turn covers everything sent so far. Returns whether a long pause led it.
    fn confirm_sent(&mut self) -> bool {
        let lead = self.pending.iter().take(self.sent).take_while(|b| b.quiet).count();
        for b in self.pending.drain(..self.sent) {
            if !b.quiet {
                self.loud -= 1;
            }
        }
        self.sent = 0;
        lead >= PARAGRAPH_BLOCKS
    }

    fn add_text(&mut self, t: &str, paragraph: bool) {
        let t = t.trim();
        if t.is_empty() {
            return;
        }
        if !self.text.is_empty() {
            self.text.push_str(if paragraph { "\n\n" } else { " " });
        }
        self.text.push_str(t);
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

    /// Handles a failed connection. Returns false when the run has to stop.
    fn on_failure(&mut self, f: Failure) -> bool {
        let _ = self.events.send(LiveEvent::Interim { text: String::new() });
        self.sent = 0;
        match f {
            Failure::Key { kind, detail } => {
                let _ = self.events.send(LiveEvent::KeyProblem {
                    key_id: self.cfg.keys[self.key].id.clone(),
                    kind: kind.into(),
                    detail: detail.clone(),
                });
                self.dead[self.key] = true;
                if !self.next_key() {
                    let why = format!("{kind}: {detail}");
                    self.emit_state("failed", None, Some(why.clone()));
                    self.last_failure = Some(why);
                    return false;
                }
                self.fails = 0;
                self.next_try = Instant::now();
                self.emit_state("retrying", Some(self.attempts), None);
            }
            Failure::Fatal(detail) => {
                self.emit_state("failed", None, Some(detail.clone()));
                self.last_failure = Some(detail);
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
                self.emit_state("retrying", Some(self.attempts), Some(detail.clone()));
                self.last_failure = Some(detail);
            }
        }
        if self.input_done {
            self.final_tries = self.final_tries.saturating_sub(1);
        }
        true
    }

    /// Takes everything the feeder has queued; with `block`, waits up to 20 ms for it.
    fn drain_input(&mut self, rx: &Receiver<Block>, block: bool) {
        if block && !self.input_done {
            match rx.recv_timeout(Duration::from_millis(20)) {
                Ok(b) => self.push(b),
                Err(mpsc::RecvTimeoutError::Timeout) => return,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    self.input_done = true;
                    return;
                }
            }
        }
        while !self.input_done {
            match rx.try_recv() {
                Ok(b) => self.push(b),
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => self.input_done = true,
            }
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
                let _ = self.events.send(LiveEvent::Interim { text: t.to_string() });
            }
            if let Some(t) = sc.pointer("/inputTranscription/text").and_then(Value::as_str) {
                s.open_turn = false;
                s.had_final = true;
                self.fails = 0;
                let paragraph = self.confirm_sent();
                let _ = self.events.send(LiveEvent::Interim { text: String::new() });
                if !t.trim().is_empty() {
                    self.add_text(t, paragraph);
                    let _ = self.events.send(LiveEvent::Final { text: t.to_string(), paragraph });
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
                let msg = audio_message(&self.pending[self.sent].pcm);
                s.ws.send(Message::Text(msg)).map_err(|e| Failure::Retry(e.to_string()))?;
                self.sent += 1;
                s.sent_blocks += 1;
                n += 1;
            }
            let all_sent = self.sent == self.pending.len();
            let age = s.age();
            if all_sent && self.input_done {
                self.begin_end(&mut s, EndKind::Finish)?;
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
                // Audio not covered by a finished turn goes to the next session.
                self.sent = 0;
                match kind {
                    EndKind::Rotate => {
                        self.next_try = Instant::now();
                        if had_final {
                            self.emit_state("rotated", None, None);
                        }
                    }
                    EndKind::Finish => self.emit_state("idle", None, None),
                }
                return Ok(None);
            }
        }
        Ok(Some(s))
    }
}

/// Whether each 100 ms block sounds like speech, against a slowly rising noise floor.
fn speech_flags(samples: &[i16]) -> Vec<bool> {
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
            rms > (floor * 2.5).max(0.006)
        })
        .collect()
}

/// Feeds the blocks at `pace` times real time, waiting while too much is queued and unsent.
fn feed(
    samples: Vec<i16>,
    pace: f64,
    tx: mpsc::Sender<Block>,
    backlog: Arc<AtomicUsize>,
    cancel: Arc<AtomicBool>,
    events: Channel<LiveEvent>,
) {
    let total_secs = samples.len() as f64 / RATE as f64;
    let flags = speech_flags(&samples);
    let step = Duration::from_secs_f64(0.1 / pace.clamp(0.5, 8.0));
    let mut due = Instant::now();
    let mut heard = false;
    let mut reported = Instant::now();
    for (i, block) in samples.chunks(BLOCK).enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return;
        }
        while backlog.load(Ordering::SeqCst) > BACKLOG_MAX {
            if cancel.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
            due = Instant::now();
        }
        let loud = flags[i];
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
        if tx.send(Block { pcm: block.to_vec(), quiet: !loud }).is_err() {
            return;
        }
        if reported.elapsed() >= Duration::from_millis(500) {
            reported = Instant::now();
            let sent_secs = ((i + 1) * BLOCK) as f64 / RATE as f64;
            let _ = events.send(LiveEvent::Progress { sent_secs: sent_secs.min(total_secs), total_secs });
        }
    }
    let _ = events.send(LiveEvent::Progress { sent_secs: total_secs, total_secs });
}

/// Transcribes the audio file at `path`. Returns when the last words are written, the run
/// failed for good or `cancel` was set.
pub fn transcribe_file(
    cfg: LiveConfig,
    path: &Path,
    pace: f64,
    cancel: Arc<AtomicBool>,
    events: Channel<LiveEvent>,
) -> Result<LiveResult, String> {
    if cfg.keys.is_empty() {
        return Err("no_keys".into());
    }
    let samples = super::audio::decode_mono_16k(path)?;
    let duration_secs = samples.len() as f64 / RATE as f64;
    let backlog = Arc::new(AtomicUsize::new(0));
    let (tx, rx) = mpsc::channel::<Block>();
    {
        let backlog = backlog.clone();
        let cancel = cancel.clone();
        let events = events.clone();
        std::thread::Builder::new()
            .name("agyshell-live-feed".into())
            .spawn(move || feed(samples, pace, tx, backlog, cancel, events))
            .map_err(|e| e.to_string())?;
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
        backlog,
        dead: vec![false; n],
        key: 0,
        fails: 0,
        attempts: 0,
        next_try: Instant::now(),
        input_done: false,
        final_tries: FINAL_TRIES,
        text: String::new(),
        last_failure: None,
    };
    let mut session: Option<Session> = None;
    let mut announced_idle = true;
    let mut stopped: Option<String> = None;

    loop {
        if cancel.load(Ordering::SeqCst) {
            if let Some(s) = session.take() {
                close(s.ws);
            }
            stopped = Some("cancelled".into());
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
                        stopped = live.last_failure.clone().or(Some("failed".into()));
                        break;
                    }
                }
            },
            None => {
                // Open a session only when there is speech to send.
                let want = live.loud > 0;
                if live.input_done && (!want || live.final_tries == 0) {
                    if want {
                        stopped = Some(live.last_failure.clone().unwrap_or_else(|| "last words missing".into()));
                    }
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
                                sent_blocks: 0,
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
                                stopped = live.last_failure.clone().or(Some("failed".into()));
                                break;
                            }
                        }
                    }
                } else if !want {
                    std::thread::sleep(Duration::from_millis(5));
                }
            }
        }
        live.publish_backlog();
    }
    // Lets a waiting feeder see the end.
    cancel.store(true, Ordering::SeqCst);
    let _ = events.send(LiveEvent::Interim { text: String::new() });
    if stopped.as_deref() == Some("cancelled") {
        return Err("cancelled".into());
    }
    Ok(LiveResult { text: live.text, failure: stopped, duration_secs })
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
        let cfg = LiveConfig { keys: vec![], model: "gemini-transcribe-live-1".into(), language_codes: vec!["fa-IR".into()], mode: "VERBATIM".into() };
        let v = setup_message(&cfg);
        assert_eq!(v["setup"]["model"], "models/gemini-transcribe-live-1");
        assert_eq!(v["setup"]["inputAudioTranscription"]["languageCodes"][0], "fa-IR");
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
        let f = speech_flags(&s);
        assert_eq!(f.len(), 7);
        assert!(!f[0] && !f[4]);
        assert!(f[5] && f[6]);
    }
}
