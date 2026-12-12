//! Process management for the Antigravity CLI (`agy`).
//!
//! The app never talks to a model directly: every request is executed by
//! spawning the separately-installed `agy` binary in headless mode with
//! `--output-format stream-json`, and every NDJSON event is forwarded to the
//! frontend through a Tauri [`Channel`].

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};

/// Prompts larger than this are sent through stdin (`--input-format stream-json`)
/// instead of argv, to stay well under the OS argument-size limits.
const ARGV_PROMPT_LIMIT: usize = 96 * 1024;

type RunningMap = Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>;

#[derive(Default)]
pub struct AgyState {
    running: RunningMap,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    pub run_id: String,
    pub bin: Option<String>,
    pub prompt: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub mode: Option<String>,
    pub cwd: Option<String>,
    #[serde(default)]
    pub add_dirs: Vec<String>,
    pub timeout: Option<String>,
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub skip_permissions: bool,
    #[serde(default)]
    pub extra_args: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RunEvent {
    Started { pid: Option<u32>, command: String },
    Json { data: serde_json::Value },
    Stdout { line: String },
    Stderr { line: String },
    Exit { code: Option<i32>, canceled: bool },
    Error { message: String },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgyInfo {
    pub path: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub current: Option<String>,
    pub latest: Option<String>,
    pub update_available: bool,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AccountInfo {
    pub email: String,
    pub auth_method: String,
    pub seen_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ModelInfo {
    pub slug: String,
    pub label: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct QuotaBucket {
    pub id: String,
    pub name: String,
    pub description: String,
    pub window: String,
    pub remaining_fraction: f64,
    pub reset_time: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct QuotaGroup {
    pub name: String,
    pub description: String,
    pub buckets: Vec<QuotaBucket>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct QuotaInfo {
    pub description: Option<String>,
    pub groups: Vec<QuotaGroup>,
}

// ---------------------------------------------------------------------------
// Binary resolution
// ---------------------------------------------------------------------------

/// The home folder `agy` resolves `~` to. On Windows that is `%USERPROFILE%`; `HOME`
/// may point elsewhere there (e.g. set by Git for Windows or MSYS), so it is only a fallback.
pub(crate) fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let found = std::env::var_os("USERPROFILE")
        .filter(|v| !v.is_empty())
        .or_else(|| std::env::var_os("HOME").filter(|v| !v.is_empty()));
    #[cfg(not(windows))]
    let found = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .or_else(|| std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()));
    found.map(PathBuf::from)
}

/// Directories that GUI launchers frequently leave out of `PATH`.
fn extra_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = home_dir() {
        for rel in [
            ".local/bin",
            "bin",
            ".antigravity/bin",
            ".gemini/antigravity-cli/bin",
            ".npm-global/bin",
            ".bun/bin",
            ".cargo/bin",
            ".volta/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    #[cfg(windows)]
    {
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local_app_data).join("agy").join("bin"));
        } else if let Some(home) = home_dir() {
            dirs.push(home.join("AppData").join("Local").join("agy").join("bin"));
        }
    }
    #[cfg(not(windows))]
    for abs in ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/snap/bin"] {
        dirs.push(PathBuf::from(abs));
    }
    dirs
}

/// `PATH` for the child process: the inherited one plus the extra dirs.
pub(crate) fn augmented_path() -> OsString {
    let mut paths: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for d in extra_search_dirs() {
        if !paths.contains(&d) {
            paths.push(d);
        }
    }
    std::env::join_paths(paths).unwrap_or_default()
}

pub(crate) fn resolve_bin(bin: Option<&str>) -> Result<PathBuf, String> {
    let bin = bin.map(str::trim).filter(|b| !b.is_empty()).unwrap_or("agy");
    let expanded = if let Some(rest) = bin.strip_prefix("~/") {
        home_dir().map(|h| h.join(rest)).unwrap_or_else(|| PathBuf::from(bin))
    } else {
        PathBuf::from(bin)
    };

    if expanded.components().count() > 1 || expanded.is_absolute() {
        return if expanded.is_file() {
            Ok(expanded)
        } else {
            Err(format!("not_found: executable not found: {}", expanded.display()))
        };
    }

    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    which::which_in(&expanded, Some(augmented_path()), cwd).map_err(|_| {
        format!(
            "not_found: `{}` was not found in PATH. Install the Antigravity CLI or enter its full path in Settings.",
            bin
        )
    })
}

/// Marker at the start of the error returned when a headless `agy` run stops because the
/// user is not signed in. The frontend treats it as "not signed in" (see `isNotSignedInError`).
pub(crate) const AUTH_REQUIRED_MARKER: &str = "AUTH_REQUIRED:";

/// When the user is signed out, every headless `agy` run prints "Authentication required.
/// Please visit the URL to log in" and opens the sign-in page in the default browser, then
/// waits. Background checks (quota, models) would each open a new browser tab. These phrases
/// let us stop such a run at once.
pub(crate) fn is_auth_required_text(text: &str) -> bool {
    let t = text.to_lowercase();
    t.contains("authentication required")
        || t.contains("please visit the url to log in")
        || t.contains("open this link in a browser to log in")
}

/// A folder of no-op "browser opener" commands put first on PATH for headless runs, so agy
/// cannot pop up sign-in tabs on its own (Linux/macOS; on Windows the run is just stopped
/// as soon as the sign-in notice appears). Sign-in itself runs in the PTY flow, not here.
fn no_browser_dir() -> Option<PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join("AgyShell").join("no-browser");
        std::fs::create_dir_all(&dir).ok()?;
        let names: &[&str] = if cfg!(target_os = "macos") {
            &["open"]
        } else {
            &["xdg-open", "gio", "gnome-open", "kde-open", "kde-open5", "sensible-browser", "x-www-browser", "www-browser"]
        };
        for name in names {
            let path = dir.join(name);
            if !path.exists() {
                std::fs::write(&path, "#!/bin/sh\nexit 0\n").ok()?;
                let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755));
            }
        }
        Some(dir)
    }
    #[cfg(not(unix))]
    {
        None
    }
}

pub(crate) fn headless_path() -> OsString {
    let base = augmented_path();
    match no_browser_dir() {
        Some(dir) => {
            let mut paths = vec![dir];
            paths.extend(std::env::split_paths(&base));
            std::env::join_paths(paths).unwrap_or(base)
        }
        None => base,
    }
}

fn base_command(bin: &Path) -> Command {
    let mut cmd = Command::new(bin);
    cmd.env("PATH", headless_path())
        .env("BROWSER", if cfg!(windows) { "" } else { "true" })
        .env("NO_COLOR", "1")
        .env("TERM", "dumb")
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW: don't flash a console window.
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

struct SimpleOutput {
    code: Option<i32>,
    success: bool,
    stdout: String,
    stderr: String,
}

async fn run_simple_raw(bin: &Path, args: &[&str], timeout: Duration) -> Result<SimpleOutput, String> {
    let mut cmd = base_command(bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    // Read both streams line by line; stop as soon as agy says it needs a sign-in, instead
    // of waiting for the timeout while it sits on its login prompt.
    let (auth_tx, mut auth_rx) = tokio::sync::mpsc::unbounded_channel::<()>();
    let collect = |stream: Option<Box<dyn tokio::io::AsyncRead + Unpin + Send>>,
                   tx: tokio::sync::mpsc::UnboundedSender<()>| {
        tokio::spawn(async move {
            let mut text = String::new();
            if let Some(stream) = stream {
                let mut lines = BufReader::new(stream).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if is_auth_required_text(&line) {
                        let _ = tx.send(());
                    }
                    text.push_str(&line);
                    text.push('\n');
                }
            }
            text
        })
    };
    let out_task = collect(stdout.map(|s| Box::new(s) as _), auth_tx.clone());
    let err_task = collect(stderr.map(|s| Box::new(s) as _), auth_tx);

    enum Ended {
        Exited(std::io::Result<std::process::ExitStatus>),
        AuthRequired,
        TimedOut,
    }
    let ended = tokio::select! {
        status = child.wait() => Ended::Exited(status),
        Some(()) = auth_rx.recv() => Ended::AuthRequired,
        _ = tokio::time::sleep(timeout) => Ended::TimedOut,
    };
    match ended {
        Ended::Exited(status) => {
            let status = status.map_err(|e| e.to_string())?;
            let stdout = out_task.await.unwrap_or_default();
            let stderr = err_task.await.unwrap_or_default();
            Ok(SimpleOutput {
                code: status.code(),
                success: status.success(),
                stdout: stdout.trim().to_string(),
                stderr: stderr.trim().to_string(),
            })
        }
        Ended::AuthRequired => {
            let _ = child.kill().await;
            out_task.abort();
            err_task.abort();
            Err(format!("{AUTH_REQUIRED_MARKER} agy is not signed in (Authentication required)"))
        }
        Ended::TimedOut => {
            let _ = child.kill().await;
            out_task.abort();
            err_task.abort();
            Err("timeout: the command did not finish in time".to_string())
        }
    }
}

async fn run_simple(bin: &Path, args: &[&str], timeout: Duration) -> Result<String, String> {
    let res = run_simple_raw(bin, args, timeout).await?;
    if res.success {
        Ok(res.stdout)
    } else {
        Err(if res.stderr.is_empty() { res.stdout } else { res.stderr })
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn detect_agy(bin: Option<String>) -> AgyInfo {
    let path = match resolve_bin(bin.as_deref()) {
        Ok(p) => p,
        Err(e) => {
            return AgyInfo { path: None, version: None, error: Some(e) };
        }
    };
    let path_str = path.display().to_string();
    match run_simple(&path, &["--version"], Duration::from_secs(15)).await {
        Ok(v) => AgyInfo {
            path: Some(path_str),
            version: Some(v.lines().next().unwrap_or_default().to_string()),
            error: None,
        },
        Err(e) => AgyInfo { path: Some(path_str), version: None, error: Some(e) },
    }
}

#[tauri::command]
pub async fn list_models(bin: Option<String>) -> Result<Vec<ModelInfo>, String> {
    let path = resolve_bin(bin.as_deref())?;
    let out = run_simple(&path, &["models"], Duration::from_secs(60)).await?;
    Ok(parse_models(&out))
}

#[tauri::command]
pub async fn get_quota(bin: Option<String>) -> Result<QuotaInfo, String> {
    let path = resolve_bin(bin.as_deref())?;
    let res = run_simple_raw(
        &path,
        &["-p", "/usage", "--output-format", "json"],
        Duration::from_secs(45),
    )
    .await?;
    if !res.success {
        let combined = format!("{}\n{}", res.stderr, res.stdout).to_lowercase();
        if res.code == Some(2)
            || combined.contains("gemini_api_key")
            || combined.contains("api_key")
            || combined.contains("api key")
        {
            return Err("api_key_mode: this account is connected with an API key and has no account quota".to_string());
        }
        let msg = match (res.stderr.is_empty(), res.stdout.is_empty()) {
            (false, true) => res.stderr,
            (true, false) => res.stdout,
            (false, false) => format!("{}\n{}", res.stderr, res.stdout),
            (true, true) => String::new(),
        };
        return Err(if msg.is_empty() {
            format!(
                "quota_failed: could not get the quota (exit code {})",
                res.code.map_or_else(|| "unknown".to_string(), |c| c.to_string())
            )
        } else {
            msg
        });
    }
    parse_quota(&res.stdout)
}

fn parse_quota(out: &str) -> Result<QuotaInfo, String> {
    let trimmed = out.trim();
    let extract = |v: serde_json::Value| -> Option<Result<QuotaInfo, String>> {
        let obj = v.as_object()?;
        if let Some(cmd) = obj.get("command") {
            let data = match cmd.get("data") {
                Some(d) if d.is_object() => d.clone(),
                _ => return Some(Err("quota_failed: agy's quota output has no command.data".to_string())),
            };
            return Some(
                serde_json::from_value::<QuotaInfo>(data)
                    .map_err(|e| format!("quota_failed: could not read the quota data: {e}")),
            );
        }
        let err_msg = obj
            .get("error")
            .and_then(|e| e.as_str())
            .or_else(|| {
                obj.get("result")
                    .and_then(|r| r.get("error"))
                    .and_then(|e| e.as_str())
            })
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(err) = err_msg {
            return Some(Err(err.to_string()));
        }
        None
    };

    if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed)
        && let Some(res) = extract(v)
    {
        return res;
    }

    for line in trimmed.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(line)
            && let Some(res) = extract(v)
        {
            return res;
        }
    }

    Err("quota_failed: could not read agy's quota output".to_string())
}

// ---------------------------------------------------------------------------
// Update checking (official auto-updater manifest)
// ---------------------------------------------------------------------------

const MANIFEST_BASE_URL: &str =
    "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";

pub(crate) fn manifest_platform_for(os: &str, arch: &str, is_musl: bool) -> Option<&'static str> {
    match (os, arch, is_musl) {
        ("linux", "x86_64", false) => Some("linux_amd64"),
        ("linux", "x86_64", true) => Some("linux_amd64_musl"),
        ("linux", "aarch64", false) => Some("linux_arm64"),
        ("linux", "aarch64", true) => Some("linux_arm64_musl"),
        ("macos", "x86_64", _) => Some("darwin_amd64"),
        ("macos", "aarch64", _) => Some("darwin_arm64"),
        ("windows", "x86_64", _) => Some("windows_amd64"),
        ("windows", "aarch64", _) => Some("windows_arm64"),
        _ => None,
    }
}

fn is_musl_runtime() -> bool {
    if cfg!(target_env = "musl") {
        return true;
    }
    #[cfg(target_os = "linux")]
    {
        let has_glibc = Path::new("/lib64/ld-linux-x86-64.so.2").exists()
            || Path::new("/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2").exists()
            || Path::new("/lib/ld-linux-aarch64.so.1").exists()
            || Path::new("/lib64/ld-linux-aarch64.so.1").exists();
        let has_musl = Path::new("/etc/alpine-release").exists()
            || Path::new("/lib/ld-musl-x86_64.so.1").exists()
            || Path::new("/lib/ld-musl-aarch64.so.1").exists();
        has_musl && !has_glibc
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

pub(crate) fn current_manifest_url() -> Option<String> {
    let platform = manifest_platform_for(
        std::env::consts::OS,
        std::env::consts::ARCH,
        is_musl_runtime(),
    )?;
    Some(format!("{MANIFEST_BASE_URL}/{platform}.json"))
}

/// Extracts numeric dot-separated version segments (plus whether a prerelease
/// tag like `-rc1` is present) from strings such as `"1.5.21"`, `"v1.5.21"`,
/// or `"agy 1.5.21"`.
pub(crate) fn parse_version(raw: &str) -> Option<(Vec<u64>, bool)> {
    let token = raw.split_whitespace().find_map(|tok| {
        let t = tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '-' && c != '+');
        let t = t.strip_prefix('v').or_else(|| t.strip_prefix('V')).unwrap_or(t);
        if t.chars().next().is_some_and(|c| c.is_ascii_digit()) {
            Some(t)
        } else {
            None
        }
    })?;
    let no_build = token.split('+').next().unwrap_or(token);
    let (core, pre) = match no_build.split_once('-') {
        Some((c, p)) if !p.is_empty() => (c, true),
        _ => (no_build, false),
    };
    let segments: Option<Vec<u64>> = core.split('.').map(|s| s.parse::<u64>().ok()).collect();
    let segments = segments?;
    if segments.is_empty() {
        return None;
    }
    Some((segments, pre))
}

/// Returns `true` when `latest` is strictly newer than `current` using numeric
/// comparison per dot-separated segment.
pub(crate) fn is_newer_version(current: &str, latest: &str) -> bool {
    let (Some((cur, cur_pre)), Some((lat, lat_pre))) = (parse_version(current), parse_version(latest)) else {
        return false;
    };
    let len = cur.len().max(lat.len());
    for i in 0..len {
        let a = *cur.get(i).unwrap_or(&0);
        let b = *lat.get(i).unwrap_or(&0);
        if b != a {
            return b > a;
        }
    }
    // Equal numeric segments: a stable release is newer than a prerelease.
    cur_pre && !lat_pre
}

fn parse_manifest_version(json_text: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json_text.trim()).ok()?;
    let ver = v.get("version")?.as_str()?.trim();
    if ver.is_empty() {
        None
    } else {
        Some(ver.to_string())
    }
}

fn parse_manifest_size(json_text: &str) -> Option<u64> {
    let v: serde_json::Value = serde_json::from_str(json_text.trim()).ok()?;
    v.get("size")
        .and_then(|s| s.as_u64())
        .or_else(|| v.get("size_bytes").and_then(|s| s.as_u64()))
}

async fn fetch_manifest_json(url: &str) -> Option<String> {
    let mut cmd = {
        #[cfg(windows)]
        {
            let script = format!(
                "$ProgressPreference = 'SilentlyContinue'; (Invoke-RestMethod -TimeoutSec 10 -Uri '{url}') | ConvertTo-Json -Compress"
            );
            let mut c = Command::new("powershell");
            c.args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script.as_str(),
            ]);
            c.creation_flags(0x0800_0000);
            c
        }
        #[cfg(not(windows))]
        {
            let mut c = Command::new("curl");
            c.args(["-fsSL", "--max-time", "10", url]);
            c
        }
    };
    cmd.env("PATH", augmented_path())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_secs(10), cmd.output())
        .await
        .ok()?
        .ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[tauri::command]
pub async fn check_agy_update(bin: Option<String>) -> UpdateInfo {
    let current = match resolve_bin(bin.as_deref()) {
        Ok(path) => run_simple(&path, &["--version"], Duration::from_secs(10))
            .await
            .ok()
            .and_then(|v| v.lines().next().map(|l| l.trim().to_string()))
            .filter(|s| !s.is_empty()),
        Err(_) => None,
    };

    let manifest_body = match current_manifest_url() {
        Some(url) => fetch_manifest_json(&url).await,
        None => None,
    };
    let latest = manifest_body
        .as_deref()
        .and_then(parse_manifest_version);
    let size = manifest_body
        .as_deref()
        .and_then(parse_manifest_size);

    let update_available = match (&current, &latest) {
        (Some(cur), Some(lat)) => is_newer_version(cur, lat),
        _ => false,
    };

    UpdateInfo {
        current,
        latest,
        update_available,
        size,
    }
}

// ---------------------------------------------------------------------------
// Account info from local agy logs (`applyAuthResult` line only)
// ---------------------------------------------------------------------------

const MAX_ACCOUNT_LOG_FILES: usize = 15;
const MAX_ACCOUNT_LOG_BYTES: u64 = 20 * 1024 * 1024;

fn default_agy_log_dir() -> Option<PathBuf> {
    home_dir().map(|h| h.join(".gemini").join("antigravity-cli").join("log"))
}

/// Strict ASCII email validation (local@domain.tld, no spaces or trailing punctuation).
pub(crate) fn is_valid_email(email: &str) -> bool {
    if email.is_empty() || email.len() > 254 || !email.is_ascii() {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    if domain.contains('@') {
        return false;
    }
    if local.is_empty()
        || local.len() > 64
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
        || !local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'%' | b'+' | b'-'))
    {
        return false;
    }
    if domain.is_empty() || !domain.contains('.') {
        return false;
    }
    let mut last_label = "";
    for label in domain.split('.') {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return false;
        }
        last_label = label;
    }
    last_label.len() >= 2 && last_label.bytes().all(|b| b.is_ascii_alphabetic())
}

/// Extracts glog timestamp (`I1201 23:51:59.555073 ...` -> `"12-01 23:51:59"`) if present.
fn parse_glog_timestamp(line: &str) -> Option<String> {
    let b = line.as_bytes();
    if b.len() < 14 {
        return None;
    }
    if !matches!(b[0], b'I' | b'W' | b'E' | b'F') {
        return None;
    }
    if !b[1..5].iter().all(u8::is_ascii_digit) || b[5] != b' ' {
        return None;
    }
    let time = &b[6..14];
    if time[2] != b':'
        || time[5] != b':'
        || !time[0..2].iter().all(u8::is_ascii_digit)
        || !time[3..5].iter().all(u8::is_ascii_digit)
        || !time[6..8].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    let month = &line[1..3];
    let day = &line[3..5];
    let hms = &line[6..14];
    Some(format!("{month}-{day} {hms}"))
}

/// Parses a single agy log line for `applyAuthResult: email=..., authMethod=...`.
/// Never extracts or returns any other field or log content.
pub(crate) fn parse_apply_auth_result_line(line: &str) -> Option<AccountInfo> {
    const MARKER: &str = "applyAuthResult:";
    let idx = line.find(MARKER)?;
    let rest = &line[idx + MARKER.len()..];

    let mut email: Option<String> = None;
    let mut auth_method = String::new();

    for part in rest.split(',') {
        let part = part.trim();
        let Some((key, raw_val)) = part.split_once('=') else {
            continue;
        };
        let key = key.trim();
        let val = raw_val.trim().trim_end_matches(',');
        match key {
            "email" => {
                let candidate = val.split_whitespace().next().unwrap_or("").trim_end_matches(',');
                if is_valid_email(candidate) {
                    email = Some(candidate.to_string());
                }
            }
            "authMethod" => {
                let candidate = val.split_whitespace().next().unwrap_or("").trim_end_matches(',');
                if !candidate.is_empty()
                    && candidate
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'/'))
                {
                    auth_method = candidate.to_string();
                }
            }
            _ => {}
        }
    }

    let email = email?;
    Some(AccountInfo {
        email,
        auth_method,
        seen_at: parse_glog_timestamp(line),
    })
}

pub(crate) fn get_account_info_in(log_dir: &Path) -> Option<AccountInfo> {
    let entries = std::fs::read_dir(log_dir).ok()?;
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_ACCOUNT_LOG_BYTES {
            continue;
        }
        let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
        files.push((modified, path));
    }

    // Newest first (tie-break by path descending for deterministic ordering).
    files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    for (_, path) in files.into_iter().take(MAX_ACCOUNT_LOG_FILES) {
        let Ok(bytes) = std::fs::read(&path) else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        if let Some(info) = text.lines().rev().find_map(parse_apply_auth_result_line) {
            return Some(info);
        }
    }
    None
}

#[tauri::command]
pub async fn get_account_info() -> Option<AccountInfo> {
    let dir = default_agy_log_dir()?;
    tokio::task::spawn_blocking(move || get_account_info_in(&dir))
        .await
        .ok()
        .flatten()
}

fn parse_models(out: &str) -> Vec<ModelInfo> {
    out.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with("...") {
                return None;
            }
            let (slug, rest) = line.split_once(char::is_whitespace)?;
            if slug.chars().any(|c| !(c.is_ascii_alphanumeric() || "-_.:/".contains(c))) {
                return None;
            }
            let label = rest.trim();
            Some(ModelInfo {
                slug: slug.to_string(),
                label: if label.is_empty() { slug.to_string() } else { label.to_string() },
            })
        })
        .collect()
}

#[tauri::command]
pub async fn cancel_agy(state: State<'_, AgyState>, run_id: String) -> Result<bool, String> {
    let tx = state.running.lock().await.remove(&run_id);
    Ok(match tx {
        Some(tx) => tx.send(()).is_ok(),
        None => false,
    })
}

/// Receives every [`RunEvent`]; returns `false` once the receiver is gone.
pub type Sink = Arc<dyn Fn(RunEvent) -> bool + Send + Sync>;

#[tauri::command]
pub async fn run_agy(
    state: State<'_, AgyState>,
    req: RunRequest,
    on_event: Channel<RunEvent>,
) -> Result<(), String> {
    let sink: Sink = Arc::new(move |ev| on_event.send(ev).is_ok());
    spawn_run(state.running.clone(), req, sink).await
}

/// Spawns `agy` for `req` and streams its events into `sink`. Returns as soon
/// as the process has started; the final event is always [`RunEvent::Exit`].
pub async fn spawn_run(running: RunningMap, req: RunRequest, sink: Sink) -> Result<(), String> {
    let bin = resolve_bin(req.bin.as_deref())?;
    let use_stdin = req.prompt.len() > ARGV_PROMPT_LIMIT;

    let mut args: Vec<String> = Vec::new();
    if use_stdin {
        args.extend(["--input-format".into(), "stream-json".into()]);
    } else {
        args.extend(["-p".into(), req.prompt.clone()]);
    }
    args.extend(["--output-format".into(), "stream-json".into()]);
    let mut opt = |flag: &str, val: &Option<String>| {
        if let Some(v) = val.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            args.push(flag.into());
            args.push(v.into());
        }
    };
    opt("--model", &req.model);
    opt("--effort", &req.effort);
    opt("--mode", &req.mode);
    opt("--print-timeout", &req.timeout);
    opt("--conversation", &req.conversation_id);
    for d in req.add_dirs.iter().filter(|d| !d.trim().is_empty()) {
        args.push("--add-dir".into());
        args.push(d.clone());
    }
    if req.skip_permissions {
        args.push("--dangerously-skip-permissions".into());
    }
    args.extend(req.extra_args.iter().filter(|a| !a.trim().is_empty()).cloned());

    let mut cmd = base_command(&bin);
    cmd.args(&args)
        .stdin(if use_stdin { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(cwd) = req.cwd.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
        if !Path::new(cwd).is_dir() {
            return Err(format!("cwd_missing: the working folder does not exist: {cwd}"));
        }
        cmd.current_dir(cwd);
    } else if let Some(home) = home_dir() {
        cmd.current_dir(home);
    }
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = cmd.spawn().map_err(|e| format!("spawn_failed: could not start agy: {e}"))?;
    let pid = child.id();

    let display_cmd = std::iter::once(bin.display().to_string())
        .chain(args.iter().map(|a| {
            if use_stdin || a != &req.prompt {
                shell_quote(a)
            } else {
                "\"<prompt>\"".to_string()
            }
        }))
        .collect::<Vec<_>>()
        .join(" ");
    sink(RunEvent::Started { pid, command: display_cmd });

    if use_stdin
        && let Some(mut stdin) = child.stdin.take()
    {
        let line = serde_json::json!({
            "event": "user",
            "message": { "content": req.prompt }
        })
        .to_string()
            + "\n";
        let ch = sink.clone();
        tokio::spawn(async move {
            if let Err(e) = stdin.write_all(line.as_bytes()).await {
                ch(RunEvent::Error { message: format!("stdin: {e}") });
            }
            // Closing stdin ends the streaming session after this turn.
            let _ = stdin.shutdown().await;
            drop(stdin);
        });
    }

    let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
    running.lock().await.insert(req.run_id.clone(), cancel_tx);

    // stdout -> JSON events. Read raw bytes so invalid UTF-8 can't end the stream early.
    let stdout = child.stdout.take().expect("piped stdout");
    let ch_out = sink.clone();
    let out_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let line = String::from_utf8_lossy(&buf);
            let line = line.trim_end_matches(['\r', '\n']);
            if line.trim().is_empty() {
                continue;
            }
            let ev = match serde_json::from_str::<serde_json::Value>(line.trim()) {
                Ok(data) if data.is_object() => RunEvent::Json { data },
                _ => RunEvent::Stdout { line: line.to_string() },
            };
            if !ch_out(ev) {
                break;
            }
        }
    });

    // stderr -> diagnostic lines
    let stderr = child.stderr.take().expect("piped stderr");
    let ch_err = sink.clone();
    let err_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stderr);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let line = String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string();
            if !ch_err(RunEvent::Stderr { line }) {
                break;
            }
        }
    });

    let run_id = req.run_id.clone();
    let ch_exit = sink.clone();
    tokio::spawn(async move {
        let mut canceled = false;
        let status = tokio::select! {
            s = child.wait() => s,
            _ = cancel_rx => {
                canceled = true;
                terminate(&mut child).await;
                child.wait().await
            }
        };
        // Grandchildren may keep the pipes open; don't wait on them forever.
        let drain = async {
            let _ = out_task.await;
            let _ = err_task.await;
        };
        let _ = tokio::time::timeout(Duration::from_secs(3), drain).await;
        let code = status.ok().and_then(|s| s.code());
        running.lock().await.remove(&run_id);
        ch_exit(RunEvent::Exit { code, canceled });
    });

    Ok(())
}

/// Gracefully stop a run: SIGINT to the process group first (agy reports
/// `INTERRUPTED`), then a hard kill if it doesn't exit quickly.
async fn terminate(child: &mut tokio::process::Child) {
    // The child leads its own process group (`process_group(0)` at spawn), so its id is the
    // group id. Signal the group directly: shelling out to `kill -INT -<pid>` depends on how
    // the system's `kill` parses a negative id, and can hit the caller's own group.
    #[cfg(unix)]
    if let Some(pgid) = child.id().and_then(|id| libc::pid_t::try_from(id).ok()).filter(|&id| id > 1) {
        // SAFETY: killpg only sends a signal to the given process group.
        unsafe { libc::killpg(pgid, libc::SIGINT) };
        if tokio::time::timeout(Duration::from_secs(4), child.wait()).await.is_ok() {
            return;
        }
        // SAFETY: as above.
        unsafe { libc::killpg(pgid, libc::SIGKILL) };
    }
    let _ = child.kill().await;
}

fn shell_quote(s: &str) -> String {
    if !s.is_empty()
        && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_./:=@%+,".contains(c))
    {
        s.to_string()
    } else {
        format!("'{}'", s.replace('\'', "'\\''"))
    }
}

// ---------------------------------------------------------------------------
// Small file helpers (text in / text out)
// ---------------------------------------------------------------------------

/// Largest text file `read_text_file` reads.
const MAX_TEXT_FILE_BYTES: u64 = 20 * 1024 * 1024;

#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, String> {
    // Check the size before reading, so a huge file is never loaded into memory.
    let meta = tokio::fs::metadata(&path).await.map_err(|e| e.to_string())?;
    if meta.len() > MAX_TEXT_FILE_BYTES {
        return Err("file_too_large: the file is larger than 20 MB".into());
    }
    let bytes = tokio::fs::read(&path).await.map_err(|e| e.to_string())?;
    Ok(decode_text(&bytes))
}

/// Decodes a text file: UTF-16 (LE or BE) when it starts with that byte-order mark, otherwise
/// UTF-8 with any byte-order mark removed. Invalid sequences become U+FFFD.
fn decode_text(bytes: &[u8]) -> String {
    let utf16 = |rest: &[u8], le: bool| -> String {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, true),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, false),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

#[tauri::command]
pub async fn write_text_file(path: String, contents: String) -> Result<(), String> {
    tokio::fs::write(&path, contents).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn file_info(path: String) -> Result<serde_json::Value, String> {
    let p = Path::new(&path);
    let meta = std::fs::metadata(p).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "path": path,
        "name": p.file_name().map(|n| n.to_string_lossy().to_string()),
        "dir": p.parent().map(|d| d.display().to_string()),
        "size": meta.len(),
        "isFile": meta.is_file(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_auth_required_notice() {
        assert!(is_auth_required_text("Authentication required. Please visit the URL to log in:"));
        assert!(is_auth_required_text("Open this link in a browser to log in with Google:"));
        assert!(!is_auth_required_text("Gemini Models\tWeekly Limit Remaining\t90%"));
    }

    #[test]
    fn parses_model_table() {
        let out = "gemini-4-neon-high            Gemini 4 Neon (High)\n\
                   gemini-3.8-flash-medium       Gemini 3.8 Flash (Medium)\n...\n";
        let m = parse_models(out);
        assert_eq!(m.len(), 2);
        assert_eq!(m[0].slug, "gemini-4-neon-high");
        assert_eq!(m[1].label, "Gemini 3.8 Flash (Medium)");
    }

    const SAMPLE_QUOTA_JSON: &str = r#"{"conversation_id":"","status":"SUCCESS","response":"Gemini Models\tWeekly Limit Remaining\t90%\t2026-12-08T07:31:02Z","duration_seconds":0,"num_turns":0,"usage":{},"command":{"name":"usage","data":{"description":"Within each group, models share a weekly limit and a 5-hour limit.","groups":[{"name":"Gemini Models","description":"Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), Orchestrator (Argon)","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","description":"You have used some of your weekly limit, it will fully refresh in 6 days, 14 hours.","window":"weekly","remaining_fraction":0.8953,"reset_time":"2026-12-08T07:31:02Z"},{"id":"gemini-5h","name":"Five Hour Limit Remaining","description":"Five hour limit","window":"5h","remaining_fraction":0.6119,"reset_time":"2026-12-01T17:31:02Z"}]},{"name":"Claude and GPT models","description":"Models within this group: Claude Opus 5.5, Claude Sonnet 5.5","buckets":[{"id":"3p-weekly","name":"Weekly Limit Remaining","description":"Weekly limit","window":"weekly","remaining_fraction":0.0358,"reset_time":"2026-12-04T16:01:36Z"},{"id":"3p-5h","name":"Five Hour Limit Remaining","description":"You have hit your 5-hour limit, it will refresh in 27 minutes.","window":"5h","remaining_fraction":0,"reset_time":"2026-12-01T17:46:14Z"}]}]}}}"#;

    #[test]
    fn parses_quota_json() {
        let info = parse_quota(SAMPLE_QUOTA_JSON).expect("valid quota json");
        assert!(info.description.is_some());
        assert_eq!(info.groups.len(), 2);
        assert_eq!(info.groups[0].name, "Gemini Models");
        assert_eq!(info.groups[0].buckets.len(), 2);
        assert_eq!(info.groups[0].buckets[0].id, "gemini-weekly");
        assert_eq!(info.groups[0].buckets[0].window, "weekly");
        assert!((info.groups[0].buckets[0].remaining_fraction - 0.8953).abs() < 1e-6);
        assert_eq!(info.groups[1].name, "Claude and GPT models");
        assert_eq!(info.groups[1].buckets[1].id, "3p-5h");
        assert_eq!(info.groups[1].buckets[1].remaining_fraction, 0.0);
        assert_eq!(
            info.groups[1].buckets[1].reset_time.as_deref(),
            Some("2026-12-01T17:46:14Z")
        );
    }

    #[test]
    fn parses_quota_with_leading_junk() {
        let out = format!("warming up...\n{}\n", SAMPLE_QUOTA_JSON);
        let info = parse_quota(&out).expect("quota json after junk line");
        assert_eq!(info.groups.len(), 2);
        assert_eq!(info.groups[0].buckets[1].window, "5h");
    }

    #[test]
    fn rejects_invalid_quota() {
        assert!(parse_quota("not json at all").unwrap_err().starts_with("quota_failed: "));
        assert!(parse_quota("{}").unwrap_err().starts_with("quota_failed: "));
        assert!(parse_quota(r#"{"command":{}}"#).unwrap_err().starts_with("quota_failed: "));
    }

    #[test]
    fn unknown_bin_is_not_found_in_english() {
        let err = resolve_bin(Some("agy-definitely-missing-xyz")).unwrap_err();
        assert!(err.starts_with("not_found: "), "{err}");
        assert!(err.contains("agy-definitely-missing-xyz"));
        assert!(err.is_ascii(), "{err}");
    }

    #[test]
    fn decodes_text_files() {
        assert_eq!(decode_text(b"plain"), "plain");
        assert_eq!(decode_text("\u{FEFF}سلام".as_bytes()), "سلام");
        let le: Vec<u8> = [0xFF, 0xFE].into_iter().chain("hé س".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        assert_eq!(decode_text(&le), "hé س");
        let be: Vec<u8> = [0xFE, 0xFF].into_iter().chain("hé س".encode_utf16().flat_map(u16::to_be_bytes)).collect();
        assert_eq!(decode_text(&be), "hé س");
        assert_eq!(decode_text(&[0x66, 0xFF, 0x6F]), "f\u{FFFD}o");
    }

    #[tokio::test]
    async fn read_text_file_checks_size_first_and_strips_bom() {
        let dir = std::env::temp_dir().join(format!("agyshell-read-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let small = dir.join("small.txt");
        std::fs::write(&small, b"\xEF\xBB\xBFhello").unwrap();
        assert_eq!(read_text_file(small.display().to_string()).await.unwrap(), "hello");
        let big = dir.join("big.txt");
        let f = std::fs::File::create(&big).unwrap();
        f.set_len(MAX_TEXT_FILE_BYTES + 1).unwrap();
        let err = read_text_file(big.display().to_string()).await.unwrap_err();
        assert!(err.starts_with("file_too_large: "), "{err}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn quotes_shell_args() {
        assert_eq!(shell_quote("--model"), "--model");
        assert_eq!(shell_quote("a b"), "'a b'");
        assert_eq!(shell_quote("it's"), "'it'\\''s'");
    }

    #[test]
    fn maps_manifest_platforms() {
        assert_eq!(manifest_platform_for("linux", "x86_64", false), Some("linux_amd64"));
        assert_eq!(manifest_platform_for("linux", "x86_64", true), Some("linux_amd64_musl"));
        assert_eq!(manifest_platform_for("linux", "aarch64", false), Some("linux_arm64"));
        assert_eq!(manifest_platform_for("linux", "aarch64", true), Some("linux_arm64_musl"));
        assert_eq!(manifest_platform_for("macos", "x86_64", false), Some("darwin_amd64"));
        assert_eq!(manifest_platform_for("macos", "aarch64", false), Some("darwin_arm64"));
        assert_eq!(manifest_platform_for("windows", "x86_64", false), Some("windows_amd64"));
        assert_eq!(manifest_platform_for("windows", "aarch64", false), Some("windows_arm64"));
        assert_eq!(manifest_platform_for("freebsd", "x86_64", false), None);
    }

    #[test]
    fn compares_versions_numerically() {
        assert!(is_newer_version("1.5.20", "1.5.21"));
        assert!(is_newer_version("1.9.9", "1.10.0"));
        assert!(is_newer_version("agy 1.5.3", "1.5.21"));
        assert!(is_newer_version("v1.5", "1.5.1"));
        assert!(is_newer_version("1.5.21-rc1", "1.5.21"));
        assert!(!is_newer_version("1.5.21", "1.5.21"));
        assert!(!is_newer_version("1.5.0", "1.5"));
        assert!(!is_newer_version("1.5.22", "1.5.21"));
        assert!(!is_newer_version("1.10.0", "1.9.9"));
        assert!(!is_newer_version("1.5.21", "1.5.21-rc1"));
        assert!(!is_newer_version("not-a-version", "1.5.21"));
    }

    #[test]
    fn parses_manifest_version_json() {
        let json = r#"{"version":"1.5.21","url":"https://example.com/agy","sha512":"abc"}"#;
        assert_eq!(parse_manifest_version(json).as_deref(), Some("1.5.21"));
        assert_eq!(parse_manifest_version("{}"), None);
        assert_eq!(parse_manifest_version("not json"), None);
    }

    #[test]
    fn preserves_json_error_in_parse_quota() {
        let err = parse_quota(r#"{"status":"ERROR","error":"Please sign in first"}"#).unwrap_err();
        assert!(err.contains("Please sign in"));
    }

    #[test]
    fn parses_apply_auth_result_lines() {
        let normal = "I1201 23:51:59.555073       1 server_oauth.go:221] applyAuthResult: email=someone@gmail.com, authMethod=consumer, quotaProject=";
        assert_eq!(
            parse_apply_auth_result_line(normal),
            Some(AccountInfo {
                email: "someone@gmail.com".to_string(),
                auth_method: "consumer".to_string(),
                seen_at: Some("12-01 23:51:59".to_string()),
            })
        );

        let missing_method =
            "I1201 08:15:02.100000 1 server_oauth.go:221] applyAuthResult: email=user.name+tag@example.org,";
        assert_eq!(
            parse_apply_auth_result_line(missing_method),
            Some(AccountInfo {
                email: "user.name+tag@example.org".to_string(),
                auth_method: String::new(),
                seen_at: Some("12-01 08:15:02".to_string()),
            })
        );

        let enterprise = "applyAuthResult: email=dev@corp.io, authMethod=adc, quotaProject=my-proj";
        assert_eq!(
            parse_apply_auth_result_line(enterprise),
            Some(AccountInfo {
                email: "dev@corp.io".to_string(),
                auth_method: "adc".to_string(),
                seen_at: None,
            })
        );

        // Garbage / non-matching lines must be rejected.
        assert_eq!(parse_apply_auth_result_line("unrelated log line"), None);
        assert_eq!(
            parse_apply_auth_result_line("applyAuthResult: email=not-an-email, authMethod=consumer"),
            None
        );
        assert_eq!(
            parse_apply_auth_result_line("applyAuthResult: email=, authMethod=consumer"),
            None
        );
        assert_eq!(
            parse_apply_auth_result_line("applyAuthResult: token=secret_value"),
            None
        );
    }

    #[test]
    fn selects_newest_log_file_and_last_match() {
        let dir = std::env::temp_dir().join(format!("agyshell-account-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        // Missing directory returns None.
        assert_eq!(get_account_info_in(&dir), None);

        std::fs::create_dir_all(&dir).expect("create temp log dir");

        let older = dir.join("cli-20261201_100000.log");
        std::fs::write(
            &older,
            "I1201 10:00:01.000000 1 server_oauth.go:221] applyAuthResult: email=older@gmail.com, authMethod=consumer, quotaProject=\n",
        )
        .expect("write older");

        std::thread::sleep(Duration::from_millis(30));

        let newer = dir.join("cli-20261201_200000.log");
        std::fs::write(
            &newer,
            concat!(
                "I1201 20:00:01.000000 1 server_oauth.go:221] applyAuthResult: email=first@gmail.com, authMethod=consumer, quotaProject=\n",
                "I1201 20:00:05.000000 1 server_oauth.go:221] applyAuthResult: email=second@gmail.com, authMethod=enterprise, quotaProject=\n"
            ),
        )
        .expect("write newer");

        std::thread::sleep(Duration::from_millis(30));

        // Even newer file without an applyAuthResult line should be skipped.
        let newest_no_auth = dir.join("cli-20261201_210000.log");
        std::fs::write(&newest_no_auth, "I1201 21:00:00.000000 1 main.go:10] started\n")
            .expect("write newest_no_auth");

        let got = get_account_info_in(&dir).expect("should find account");
        assert_eq!(got.email, "second@gmail.com");
        assert_eq!(got.auth_method, "enterprise");
        assert_eq!(got.seen_at.as_deref(), Some("12-01 20:00:05"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    // -- End-to-end tests against scripts/mock-agy.sh ------------------------

    #[cfg(unix)]
    mod mock {
        use super::super::*;
        use std::time::Instant;
        use tokio::sync::mpsc;

        /// A signed-out agy prints a sign-in notice and then waits; background runs must stop
        /// at once instead of hanging until their timeout.
        #[cfg(unix)]
        #[tokio::test]
        async fn signed_out_run_stops_immediately() {
            use std::os::unix::fs::PermissionsExt;
            let dir = std::env::temp_dir().join(format!("agyshell-auth-test-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let script = dir.join("fake-agy.sh");
            std::fs::write(
                &script,
                "#!/bin/sh\necho 'Authentication required. Please visit the URL to log in:'\necho '  https://accounts.google.com/o/oauth2/auth?x=1'\nsleep 30\n",
            )
            .unwrap();
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            let started = Instant::now();
            let res = run_simple_raw(&script, &["-p", "/usage"], Duration::from_secs(20)).await;
            let err = match res {
                Err(e) => e,
                Ok(_) => panic!("expected an auth-required error"),
            };
            assert!(err.starts_with(AUTH_REQUIRED_MARKER), "{err}");
            assert!(started.elapsed() < Duration::from_secs(5), "took {:?}", started.elapsed());
            let _ = std::fs::remove_dir_all(&dir);
        }

        fn mock_bin() -> String {
            concat!(env!("CARGO_MANIFEST_DIR"), "/../scripts/mock-agy.sh").to_string()
        }

        fn req(prompt: &str) -> RunRequest {
            RunRequest {
                run_id: format!("test-{}", prompt.len()),
                bin: Some(mock_bin()),
                prompt: prompt.to_string(),
                model: Some("mock-model".into()),
                effort: None,
                mode: None,
                cwd: Some(std::env::temp_dir().display().to_string()),
                add_dirs: vec![],
                timeout: None,
                conversation_id: None,
                skip_permissions: false,
                extra_args: vec![],
            }
        }

        struct Run {
            running: RunningMap,
            rx: mpsc::UnboundedReceiver<RunEvent>,
        }

        async fn start(r: RunRequest) -> Run {
            let (tx, rx) = mpsc::unbounded_channel();
            let sink: Sink = Arc::new(move |ev| tx.send(ev).is_ok());
            let running = RunningMap::default();
            spawn_run(running.clone(), r, sink).await.expect("spawn");
            Run { running, rx }
        }

        /// Collects events until (and including) `Exit`.
        async fn collect(rx: &mut mpsc::UnboundedReceiver<RunEvent>) -> Vec<RunEvent> {
            let mut out = Vec::new();
            let fut = async {
                while let Some(ev) = rx.recv().await {
                    let done = matches!(ev, RunEvent::Exit { .. });
                    out.push(ev);
                    if done {
                        break;
                    }
                }
            };
            tokio::time::timeout(Duration::from_secs(20), fut).await.expect("run timed out");
            out
        }

        fn json_events<'a>(evs: &'a [RunEvent], kind: &str) -> Vec<&'a serde_json::Value> {
            evs.iter()
                .filter_map(|e| match e {
                    RunEvent::Json { data } if data["event"] == kind => Some(data),
                    _ => None,
                })
                .collect()
        }

        fn streamed_text(evs: &[RunEvent]) -> String {
            json_events(evs, "step_update")
                .iter()
                .filter_map(|d| d["step_update"]["text_delta"].as_str())
                .collect()
        }

        fn exit(evs: &[RunEvent]) -> (Option<i32>, bool) {
            match evs.last() {
                Some(RunEvent::Exit { code, canceled }) => (*code, *canceled),
                other => panic!("last event is not Exit: {other:?}"),
            }
        }

        #[tokio::test]
        async fn detects_version_and_models() {
            let info = detect_agy(Some(mock_bin())).await;
            assert_eq!(info.version.as_deref(), Some("agy 0.0.0-mock"));
            let models = list_models(Some(mock_bin())).await.unwrap();
            assert_eq!(models.len(), 2);
            assert_eq!(models[0].slug, "gemini-4-neon-high");
        }

        #[tokio::test]
        async fn fetches_quota_from_mock() {
            let quota = get_quota(Some(mock_bin())).await.unwrap();
            assert_eq!(quota.groups.len(), 2);
            assert_eq!(quota.groups[0].name, "Gemini Models");
            assert_eq!(quota.groups[0].buckets.len(), 2);
            assert_eq!(quota.groups[1].buckets[1].remaining_fraction, 0.0);
        }

        #[tokio::test]
        async fn missing_binary_is_reported() {
            let mut r = req("hi");
            r.bin = Some("/nonexistent/agy".into());
            let (tx, _rx) = mpsc::unbounded_channel();
            let sink: Sink = Arc::new(move |ev| tx.send(ev).is_ok());
            let err = spawn_run(RunningMap::default(), r, sink).await.unwrap_err();
            assert!(err.starts_with("not_found: "), "{err}");
            assert!(err.contains("/nonexistent/agy"));
        }

        #[tokio::test]
        async fn streams_success() {
            let mut run = start(req("سلام دنیا")).await;
            let evs = collect(&mut run.rx).await;
            match &evs[0] {
                RunEvent::Started { command, pid } => {
                    assert!(pid.is_some());
                    assert!(command.contains("\"<prompt>\""), "prompt hidden: {command}");
                    assert!(command.contains("--model mock-model"));
                }
                e => panic!("expected Started, got {e:?}"),
            }
            assert_eq!(json_events(&evs, "init").len(), 1);
            assert_eq!(streamed_text(&evs), "این یک پاسخ **آزمایشی** است.");
            let res = json_events(&evs, "result");
            assert_eq!(res[0]["result"]["status"], "SUCCESS");
            assert!(evs.iter().any(|e| matches!(e, RunEvent::Stderr { line } if line.contains("answering"))));
            assert_eq!(exit(&evs), (Some(0), false));
            assert!(run.running.lock().await.is_empty());
        }

        #[tokio::test]
        async fn reports_tool_steps() {
            let mut run = start(req("MOCK:tool")).await;
            let evs = collect(&mut run.rx).await;
            let tools: Vec<_> = json_events(&evs, "step_update")
                .into_iter()
                .filter(|d| d["step_update"]["step_type"] == "tool_call")
                .collect();
            assert_eq!(tools.len(), 2);
            assert_eq!(tools[0]["step_update"]["tool_info"]["parameters"]["AbsolutePath"], "/tmp/a.txt");
            assert_eq!(exit(&evs), (Some(0), false));
        }

        #[tokio::test]
        async fn error_result_and_exit_code() {
            let mut run = start(req("MOCK:error")).await;
            let evs = collect(&mut run.rx).await;
            let res = json_events(&evs, "result");
            assert_eq!(res[0]["result"]["status"], "ERROR");
            assert_eq!(res[0]["result"]["error"], "model quota exceeded");
            assert_eq!(exit(&evs), (Some(1), false));
        }

        #[tokio::test]
        async fn crash_without_json() {
            let mut run = start(req("MOCK:crash")).await;
            let evs = collect(&mut run.rx).await;
            assert!(json_events(&evs, "result").is_empty());
            assert!(evs.iter().any(|e| matches!(e, RunEvent::Stderr { line } if line.contains("not authenticated"))));
            assert_eq!(exit(&evs), (Some(3), false));
        }

        #[tokio::test]
        async fn non_json_lines_become_stdout() {
            let mut run = start(req("MOCK:garbage")).await;
            let evs = collect(&mut run.rx).await;
            let plain: Vec<_> = evs
                .iter()
                .filter_map(|e| match e {
                    RunEvent::Stdout { line } => Some(line.as_str()),
                    _ => None,
                })
                .collect();
            assert_eq!(plain, ["warming up...", "[1, 2, 3]"]);
            assert_eq!(json_events(&evs, "result").len(), 1);
        }

        #[tokio::test]
        async fn large_prompt_goes_through_stdin() {
            let big = "متن ".repeat(30_000); // ~210KB, above ARGV_PROMPT_LIMIT
            let mut run = start(req(&big)).await;
            let evs = collect(&mut run.rx).await;
            match &evs[0] {
                RunEvent::Started { command, .. } => {
                    assert!(command.contains("--input-format stream-json"));
                    assert!(!command.contains(" -p "));
                    assert!(command.len() < 1000, "prompt must not be in the command line");
                }
                e => panic!("expected Started, got {e:?}"),
            }
            let expected = serde_json::json!({"event": "user", "message": {"content": big}})
                .to_string()
                .len();
            assert_eq!(streamed_text(&evs), format!("stdin:{expected}"));
            assert_eq!(exit(&evs), (Some(0), false));
        }

        #[tokio::test]
        async fn cancel_interrupts_gracefully() {
            let r = req("MOCK:slow");
            let id = r.run_id.clone();
            let mut run = start(r).await;
            // Wait for the first streamed chunk, then cancel.
            let mut evs = Vec::new();
            while let Some(ev) = run.rx.recv().await {
                let first_delta = matches!(&ev, RunEvent::Json { data } if data["event"] == "step_update"
                    && data["step_update"]["text_delta"].is_string());
                evs.push(ev);
                if first_delta {
                    break;
                }
            }
            let t = Instant::now();
            let tx = run.running.lock().await.remove(&id).expect("registered");
            tx.send(()).unwrap();
            evs.extend(collect(&mut run.rx).await);
            assert!(t.elapsed() < Duration::from_secs(3), "SIGINT should stop it quickly");
            let res = json_events(&evs, "result");
            assert_eq!(res.last().unwrap()["result"]["status"], "INTERRUPTED");
            assert!(exit(&evs).1);
        }

        #[tokio::test]
        async fn cancel_falls_back_to_kill() {
            let r = req("MOCK:stubborn");
            let id = r.run_id.clone();
            let mut run = start(r).await;
            tokio::time::sleep(Duration::from_millis(300)).await;
            let t = Instant::now();
            let tx = run.running.lock().await.remove(&id).expect("registered");
            tx.send(()).unwrap();
            let evs = collect(&mut run.rx).await;
            let took = t.elapsed();
            assert!(took >= Duration::from_secs(3) && took < Duration::from_secs(10), "took {took:?}");
            assert_eq!(exit(&evs), (None, true));
        }

        #[tokio::test]
        async fn invalid_cwd_is_rejected() {
            let mut r = req("hi");
            r.cwd = Some("/definitely/not/here".into());
            let (tx, _rx) = mpsc::unbounded_channel();
            let sink: Sink = Arc::new(move |ev| tx.send(ev).is_ok());
            let err = spawn_run(RunningMap::default(), r, sink).await.unwrap_err();
            assert!(err.starts_with("cwd_missing: "), "{err}");
        }
    }
}
