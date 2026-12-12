//! In-app pseudo-terminal (PTY) for installing, signing in/out of, and updating `agy`.
//!
//! Commands are strictly fixed per [`PtyKind`] in Rust — the frontend can never
//! pass an arbitrary shell command string.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PtyKind {
    Install,
    Login,
    Logout,
    Update,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum PtyEvent {
    Data { data: String },
    Exit { code: Option<i32> },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PtyCommandSpec {
    pub program: String,
    pub args: Vec<String>,
}

impl PtyCommandSpec {
    /// `block_browser`: put no-op browser openers first on PATH so this process cannot open
    /// sign-in tabs by itself (used for the logout TUI and the account probe, which must never
    /// start a sign-in; only the explicit sign-in flow may open the browser).
    fn into_command_builder(self, cwd: Option<&Path>, block_browser: bool) -> CommandBuilder {
        let mut cmd = CommandBuilder::new(&self.program);
        for arg in &self.args {
            cmd.arg(arg);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        if block_browser {
            cmd.env("PATH", crate::agy::headless_path());
            if !cfg!(windows) {
                cmd.env("BROWSER", "true");
            }
        } else {
            cmd.env("PATH", crate::agy::augmented_path());
        }
        if let Some(dir) = cwd {
            cmd.cwd(dir);
        }
        cmd
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AccountTuiProbe {
    pub email: String,
    pub plan: Option<String>,
}

/// Returns the dedicated directory used as `cwd` when launching the interactive
/// `agy` TUI for `/logout`, so any workspace-trust prompt only affects it.
pub(crate) fn logout_dir_for(home: Option<&Path>) -> PathBuf {
    match home {
        Some(h) => h.join(".agyshell").join("logout"),
        None => std::env::temp_dir().join("agyshell-logout"),
    }
}

/// Returns the dedicated directory used as `cwd` when probing the TUI header
/// for the signed-in email and plan name.
pub(crate) fn probe_dir_for(home: Option<&Path>) -> PathBuf {
    match home {
        Some(h) => h.join(".agyshell").join("probe"),
        None => std::env::temp_dir().join("agyshell-probe"),
    }
}

fn ensure_logout_cwd() -> Result<PathBuf, String> {
    let dir = logout_dir_for(crate::agy::home_dir().as_deref());
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("pty_failed: could not create the temporary folder for signing out: {e}"))?;
    Ok(dir)
}

fn ensure_probe_cwd() -> Result<PathBuf, String> {
    let dir = probe_dir_for(crate::agy::home_dir().as_deref());
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("pty_failed: could not create the temporary folder for the account check: {e}"))?;
    Ok(dir)
}

/// Builds the fixed program and argument list for a given PTY flow and OS.
pub fn build_command_spec(
    kind: PtyKind,
    resolved_bin: Option<&Path>,
    is_windows: bool,
) -> Result<PtyCommandSpec, String> {
    match kind {
        PtyKind::Install => {
            if is_windows {
                Ok(PtyCommandSpec {
                    program: "powershell".to_string(),
                    args: vec![
                        "-NoProfile".to_string(),
                        "-ExecutionPolicy".to_string(),
                        "Bypass".to_string(),
                        "-Command".to_string(),
                        "irm https://antigravity.google/cli/install.ps1 | iex".to_string(),
                    ],
                })
            } else {
                Ok(PtyCommandSpec {
                    program: "bash".to_string(),
                    args: vec![
                        "-lc".to_string(),
                        "curl -fsSL https://antigravity.google/cli/install.sh | bash".to_string(),
                    ],
                })
            }
        }
        PtyKind::Login => {
            let bin = resolved_bin.ok_or_else(|| "not_found: the path to the agy executable is unknown".to_string())?;
            Ok(PtyCommandSpec {
                program: bin.display().to_string(),
                args: vec!["acp".to_string(), "--login".to_string()],
            })
        }
        PtyKind::Logout => {
            let bin = resolved_bin.ok_or_else(|| "not_found: the path to the agy executable is unknown".to_string())?;
            Ok(PtyCommandSpec {
                program: bin.display().to_string(),
                args: Vec::new(),
            })
        }
        PtyKind::Update => {
            let bin = resolved_bin.ok_or_else(|| "not_found: the path to the agy executable is unknown".to_string())?;
            Ok(PtyCommandSpec {
                program: bin.display().to_string(),
                args: vec!["update".to_string()],
            })
        }
    }
}

struct PtySession {
    kind: PtyKind,
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    killed: Arc<AtomicBool>,
}

impl PtySession {
    fn kill(&self) {
        self.killed.store(true, Ordering::SeqCst);
        if let Ok(mut killer) = self.killer.lock() {
            let _ = killer.kill();
        }
    }
}

pub struct PtyState {
    sessions: Arc<Mutex<HashMap<String, Arc<PtySession>>>>,
    next_id: AtomicU64,
}

impl Default for PtyState {
    fn default() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU64::new(1),
        }
    }
}

impl PtyState {
    /// Terminates any running sessions of the given kind, so a flow (e.g. sign-in) never runs
    /// twice at once: two `agy acp --login` processes would each open a browser tab with a
    /// different OAuth state, and only the newest one could accept the pasted code.
    fn kill_kind(&self, kind: PtyKind) {
        let same: Vec<Arc<PtySession>> = {
            let Ok(mut map) = self.sessions.lock() else {
                return;
            };
            let ids: Vec<String> = map
                .iter()
                .filter(|(_, s)| s.kind == kind)
                .map(|(id, _)| id.clone())
                .collect();
            ids.iter().filter_map(|id| map.remove(id)).collect()
        };
        for session in same {
            session.kill();
        }
    }

    /// Terminates every active PTY child process (called on app exit).
    pub fn kill_all(&self) {
        let all: Vec<Arc<PtySession>> = {
            let Ok(mut map) = self.sessions.lock() else {
                return;
            };
            map.drain().map(|(_, s)| s).collect()
        };
        for session in all {
            session.kill();
        }
    }
}

impl Drop for PtyState {
    fn drop(&mut self) {
        self.kill_all();
    }
}

/// Decodes valid UTF-8 from `pending`, replacing malformed bytes with U+FFFD
/// while keeping any incomplete trailing multi-byte sequence until more bytes
/// arrive (or flushing everything on EOF).
fn drain_utf8(pending: &mut Vec<u8>, flush: bool) -> String {
    if pending.is_empty() {
        return String::new();
    }
    if flush {
        let out = String::from_utf8_lossy(pending).into_owned();
        pending.clear();
        return out;
    }
    let mut out = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                out.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    out.push_str(std::str::from_utf8(&pending[..valid_up_to]).unwrap_or_default());
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        pending.drain(..valid_up_to + invalid_len);
                    }
                    None => {
                        if valid_up_to > 0 {
                            pending.drain(..valid_up_to);
                        }
                        break;
                    }
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn pty_start(
    state: State<'_, PtyState>,
    kind: PtyKind,
    cols: u16,
    rows: u16,
    bin: Option<String>,
    on_event: Channel<PtyEvent>,
) -> Result<String, String> {
    let resolved_bin = match kind {
        PtyKind::Install => None,
        PtyKind::Login | PtyKind::Logout | PtyKind::Update => {
            Some(crate::agy::resolve_bin(bin.as_deref())?)
        }
    };
    let cwd = match kind {
        PtyKind::Logout => Some(ensure_logout_cwd()?),
        PtyKind::Install | PtyKind::Login | PtyKind::Update => crate::agy::home_dir(),
    };
    let spec = build_command_spec(kind, resolved_bin.as_deref(), cfg!(windows))?;
    let cmd = spec.into_command_builder(cwd.as_deref(), kind == PtyKind::Logout);

    // One session per flow: a leftover or duplicate start (e.g. a dialog reopened, or React
    // mounting the terminal twice in development) must not leave a second process running.
    state.kill_kind(kind);

    let pty_system = native_pty_system();
    let size = PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    };
    let pair = pty_system
        .openpty(size)
        .map_err(|e| format!("pty_failed: could not open a terminal: {e}"))?;

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("spawn_failed: could not run the command in the terminal: {e}"))?;
    // Drop the slave handle in the parent so the master sees EOF when the child exits.
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("pty_failed: could not read the terminal output: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("pty_failed: could not write to the terminal: {e}"))?;
    let killer = child.clone_killer();
    let killed = Arc::new(AtomicBool::new(false));

    let id = format!("pty-{}", state.next_id.fetch_add(1, Ordering::Relaxed));
    let session = Arc::new(PtySession {
        kind,
        master: Mutex::new(pair.master),
        writer: Mutex::new(writer),
        killer: Mutex::new(killer),
        killed: Arc::clone(&killed),
    });

    {
        let mut map = state
            .sessions
            .lock()
            .map_err(|_| "pty_failed: could not access the terminal sessions".to_string())?;
        map.insert(id.clone(), session);
    }

    let sessions = Arc::clone(&state.sessions);
    let session_id = id.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut pending = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let chunk = drain_utf8(&mut pending, false);
                    if !chunk.is_empty() && on_event.send(PtyEvent::Data { data: chunk }).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let tail = drain_utf8(&mut pending, true);
        if !tail.is_empty() {
            let _ = on_event.send(PtyEvent::Data { data: tail });
        }

        let status = child.wait();
        if let Ok(mut map) = sessions.lock() {
            map.remove(&session_id);
        }

        let code = if killed.load(Ordering::SeqCst) {
            None
        } else {
            status.ok().map(|s| s.exit_code() as i32)
        };
        let _ = on_event.send(PtyEvent::Exit { code });
    });

    Ok(id)
}

#[tauri::command]
pub async fn pty_write(state: State<'_, PtyState>, id: String, data: String) -> Result<(), String> {
    let session = {
        let map = state
            .sessions
            .lock()
            .map_err(|_| "pty_failed: could not access the terminal sessions".to_string())?;
        map.get(&id).cloned()
    };
    let Some(session) = session else {
        return Ok(());
    };
    tokio::task::spawn_blocking(move || {
        if let Ok(mut w) = session.writer.lock() {
            let _ = w.write_all(data.as_bytes());
            let _ = w.flush();
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn pty_resize(
    state: State<'_, PtyState>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = {
        let map = state
            .sessions
            .lock()
            .map_err(|_| "pty_failed: could not access the terminal sessions".to_string())?;
        map.get(&id).cloned()
    };
    if let Some(session) = session {
        if let Ok(master) = session.master.lock() {
            let _ = master.resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            });
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn pty_kill(state: State<'_, PtyState>, id: String) -> Result<(), String> {
    let session = {
        let mut map = state
            .sessions
            .lock()
            .map_err(|_| "pty_failed: could not access the terminal sessions".to_string())?;
        map.remove(&id)
    };
    if let Some(session) = session {
        session.kill();
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Passive TUI header probe (`email (Plan name)`)
// ---------------------------------------------------------------------------

/// Strips ANSI CSI, OSC, and 2-byte escape sequences from terminal output.
/// Converts CSI cursor-forward (`\x1b[...C`) into a single space so adjacent
/// words rendered via cursor moves stay separated.
pub(crate) fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\x1b' {
            out.push(c);
            continue;
        }
        match chars.peek().copied() {
            Some('[') => {
                chars.next();
                for ch in chars.by_ref() {
                    if ('@'..='~').contains(&ch) {
                        if ch == 'C' {
                            out.push(' ');
                        }
                        break;
                    }
                }
            }
            Some(']') => {
                chars.next();
                while let Some(ch) = chars.next() {
                    if ch == '\x07' {
                        break;
                    }
                    if ch == '\x1b' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
            }
            Some(_) => {
                chars.next();
            }
            None => {}
        }
    }
    out
}

/// Parses an ANSI-stripped TUI header looking for `<email>` and optional `(<plan>)`,
/// e.g. `someone@gmail.com (Google AI Pro)`.
pub(crate) fn parse_tui_account_header(stripped: &str) -> Option<AccountTuiProbe> {
    let mut fallback: Option<AccountTuiProbe> = None;

    for raw_line in stripped.split(['\n', '\r']) {
        let cleaned: String = raw_line
            .chars()
            .map(|c| match c {
                '│' | '┃' | '║' | '┌' | '┐' | '└' | '┘' | '─' | '━' | '╭' | '╮' | '╰' | '╯' | '├' | '┤' => ' ',
                _ => c,
            })
            .collect();

        // Walk whitespace-separated tokens with their byte offsets so we can inspect
        // both what precedes the token and any `(Plan name)` immediately following it.
        let bytes = cleaned.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            while i < bytes.len() && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            if i >= bytes.len() {
                break;
            }
            let start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            let end = i;
            let token = &cleaned[start..end];
            if !crate::agy::is_valid_email(token) {
                continue;
            }

            let after = cleaned[end..].trim();
            let plan = if let Some(rest) = after.strip_prefix('(') {
                rest.find(')').and_then(|close_idx| {
                    let collapsed: String = rest[..close_idx]
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ");
                    if collapsed.is_empty()
                        || collapsed.len() > 80
                        || collapsed.contains("http://")
                        || collapsed.contains("https://")
                    {
                        None
                    } else {
                        Some(collapsed)
                    }
                })
            } else {
                None
            };

            let probe = AccountTuiProbe {
                email: token.to_string(),
                plan,
            };
            if probe.plan.is_some() {
                return Some(probe);
            }
            if fallback.is_none() {
                fallback = Some(probe);
            }
        }
    }

    fallback
}

/// Launches the interactive `agy` TUI passively in `~/.agyshell/probe` for up to
/// 15 seconds to read the `<email> (<plan>)` header line, then sends Ctrl+C twice
/// and terminates the child. Never sends any other input.
#[tauri::command]
pub async fn probe_account_tui(bin: Option<String>) -> Option<AccountTuiProbe> {
    let resolved_bin = crate::agy::resolve_bin(bin.as_deref()).ok()?;
    let probe_dir = ensure_probe_cwd().ok()?;

    tokio::task::spawn_blocking(move || {
        let spec = PtyCommandSpec {
            program: resolved_bin.display().to_string(),
            args: Vec::new(),
        };
        let cmd = spec.into_command_builder(Some(&probe_dir), true);

        let pty_system = native_pty_system();
        let size = PtySize {
            rows: 32,
            cols: 120,
            pixel_width: 0,
            pixel_height: 0,
        };
        let pair = pty_system.openpty(size).ok()?;
        let mut child = pair.slave.spawn_command(cmd).ok()?;
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().ok()?;
        let mut writer = pair.master.take_writer().ok()?;
        let mut killer = child.clone_killer();

        let (tx, rx) = mpsc::channel::<String>();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut pending = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        pending.extend_from_slice(&buf[..n]);
                        let chunk = drain_utf8(&mut pending, false);
                        if !chunk.is_empty() && tx.send(chunk).is_err() {
                            break;
                        }
                    }
                }
            }
        });

        let deadline = Instant::now() + Duration::from_secs(15);
        let mut acc = String::new();
        let mut found: Option<AccountTuiProbe> = None;
        let mut fallback: Option<AccountTuiProbe> = None;
        let mut fallback_since: Option<Instant> = None;

        while Instant::now() < deadline {
            let remaining = deadline.saturating_duration_since(Instant::now());
            let wait_for = if let Some(since) = fallback_since {
                let grace = Duration::from_millis(700).saturating_sub(since.elapsed());
                if grace.is_zero() {
                    break;
                }
                remaining.min(grace)
            } else {
                remaining.min(Duration::from_millis(250))
            };

            match rx.recv_timeout(wait_for) {
                Ok(chunk) => {
                    acc.push_str(&strip_ansi(&chunk));
                    if let Some(probe) = parse_tui_account_header(&acc) {
                        if probe.plan.is_some() {
                            found = Some(probe);
                            break;
                        }
                        if fallback.is_none() {
                            fallback = Some(probe);
                            fallback_since = Some(Instant::now());
                        }
                    }
                    if fallback.is_some() && acc.to_lowercase().contains("? for shortcuts") {
                        break;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(since) = fallback_since {
                        if since.elapsed() >= Duration::from_millis(700) {
                            break;
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }

        // Send Ctrl+C twice, never any other input, then terminate cleanly.
        let _ = writer.write_all(b"\x03");
        let _ = writer.flush();
        std::thread::sleep(Duration::from_millis(150));
        let _ = writer.write_all(b"\x03");
        let _ = writer.flush();
        std::thread::sleep(Duration::from_millis(150));
        let _ = killer.kill();
        drop(writer);
        drop(pair.master);
        let _ = child.wait();

        found.or(fallback)
    })
    .await
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_install_command_per_os() {
        let unix = build_command_spec(PtyKind::Install, None, false).expect("unix install");
        assert_eq!(unix.program, "bash");
        assert_eq!(
            unix.args,
            vec!["-lc", "curl -fsSL https://antigravity.google/cli/install.sh | bash"]
        );

        let win = build_command_spec(PtyKind::Install, None, true).expect("windows install");
        assert_eq!(win.program, "powershell");
        assert_eq!(
            win.args,
            vec![
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "irm https://antigravity.google/cli/install.ps1 | iex"
            ]
        );
    }

    #[test]
    fn builds_login_logout_and_update_commands() {
        let bin = PathBuf::from("/home/user/.local/bin/agy");

        let login = build_command_spec(PtyKind::Login, Some(&bin), false).expect("login");
        assert_eq!(login.program, "/home/user/.local/bin/agy");
        assert_eq!(login.args, vec!["acp", "--login"]);

        let logout = build_command_spec(PtyKind::Logout, Some(&bin), false).expect("logout");
        assert_eq!(logout.program, "/home/user/.local/bin/agy");
        assert!(logout.args.is_empty());

        let update = build_command_spec(PtyKind::Update, Some(&bin), true).expect("update");
        assert_eq!(update.program, "/home/user/.local/bin/agy");
        assert_eq!(update.args, vec!["update"]);

        assert!(build_command_spec(PtyKind::Login, None, false).is_err());
        assert!(build_command_spec(PtyKind::Logout, None, false).is_err());
        assert!(build_command_spec(PtyKind::Update, None, false).is_err());
        assert!(build_command_spec(PtyKind::Login, None, false).unwrap_err().starts_with("not_found: "));
    }

    #[test]
    fn builds_dedicated_logout_dir() {
        let home = PathBuf::from("/home/tester");
        assert_eq!(
            logout_dir_for(Some(&home)),
            PathBuf::from("/home/tester/.agyshell/logout")
        );
        assert_eq!(
            logout_dir_for(None),
            std::env::temp_dir().join("agyshell-logout")
        );
        assert_eq!(
            probe_dir_for(Some(&home)),
            PathBuf::from("/home/tester/.agyshell/probe")
        );
        assert_eq!(
            probe_dir_for(None),
            std::env::temp_dir().join("agyshell-probe")
        );
    }

    #[test]
    fn strips_ansi_escape_sequences() {
        let raw = "\x1b[36mAntigravity CLI\x1b[0m\x1b[1C1.5.22\r\n\x1b]0;title\x07someone@gmail.com (Google AI Pro)\n";
        let clean = strip_ansi(raw);
        assert!(clean.contains("Antigravity CLI 1.5.22"));
        assert!(clean.contains("someone@gmail.com (Google AI Pro)"));
        assert!(!clean.contains("\x1b"));
    }

    #[test]
    fn parses_tui_account_header() {
        let with_plan = "Antigravity CLI 1.5.22\nsomeone@gmail.com (Google AI Pro)\ngemini-4-neon\n";
        assert_eq!(
            parse_tui_account_header(with_plan),
            Some(AccountTuiProbe {
                email: "someone@gmail.com".to_string(),
                plan: Some("Google AI Pro".to_string()),
            })
        );

        let without_plan = "Antigravity CLI 1.5.22\n  someone@gmail.com  \n? for shortcuts\n";
        assert_eq!(
            parse_tui_account_header(without_plan),
            Some(AccountTuiProbe {
                email: "someone@gmail.com".to_string(),
                plan: None,
            })
        );

        let extra_spaces = "│   user.name+1@example.org    (  Google   AI   Ultra  )   │\n";
        assert_eq!(
            parse_tui_account_header(extra_spaces),
            Some(AccountTuiProbe {
                email: "user.name+1@example.org".to_string(),
                plan: Some("Google AI Ultra".to_string()),
            })
        );

        let empty_parens = "someone@gmail.com (   )\n";
        assert_eq!(
            parse_tui_account_header(empty_parens),
            Some(AccountTuiProbe {
                email: "someone@gmail.com".to_string(),
                plan: None,
            })
        );

        let no_email = "Welcome to the Antigravity CLI. You are currently not signed in.\n";
        assert_eq!(parse_tui_account_header(no_email), None);

        // Must ignore emails embedded inside key=value log strings.
        let kv_line = "applyAuthResult: email=someone@gmail.com, authMethod=consumer\n";
        assert_eq!(parse_tui_account_header(kv_line), None);
    }

    #[test]
    fn drains_split_utf8_sequences() {
        let mut pending = vec![b'A', 0xD8];
        assert_eq!(drain_utf8(&mut pending, false), "A");
        assert_eq!(pending, vec![0xD8]);

        pending.push(0xB3); // U+0633 ARABIC LETTER SEEN ("س")
        assert_eq!(drain_utf8(&mut pending, false), "س");
        assert!(pending.is_empty());

        pending.extend_from_slice(&[0xFF, b'x']);
        assert_eq!(drain_utf8(&mut pending, false), "\u{FFFD}x");
        assert!(pending.is_empty());
    }
}
