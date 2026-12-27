//! Native installer for `agy`.
//!
//! The official one-liners (`curl … install.sh | bash` and `irm … install.ps1 | iex`) download a
//! 100–250 MB release silently and with no timeout, so on a slow or filtered connection the
//! in-app terminal looked frozen ("Downloading release package…" forever on Linux, a blank
//! terminal on Windows). This module performs the same steps as those scripts:
//!
//! 1. read the platform manifest (`version`, `url`, `sha512`) from the official release server,
//! 2. download the release package,
//! 3. verify its SHA-512 checksum,
//! 4. extract (`.tar.gz` on Linux/macOS) and place the binary where the scripts put it
//!    (`~/.local/bin/agy`, `%LOCALAPPDATA%\agy\bin\agy.exe`),
//! 5. run `agy install` for the CLI's own shell/PATH setup (non-fatal, like the scripts),
//!
//! but with live progress, connect/stall timeouts, automatic resumable retries (HTTP `Range`),
//! cancellation, and errors that name the host that could not be reached.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use tauri::State;
use tauri::ipc::Channel;

/// Time allowed to open a TCP/TLS connection.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// A download that receives no bytes for this long is treated as stalled and retried.
const STALL_TIMEOUT: Duration = Duration::from_secs(45);
/// Whole-request timeout for the small manifest JSON.
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(25);
/// Download attempts (the later ones resume from the bytes already on disk).
const MAX_ATTEMPTS: u32 = 4;
/// Minimum gap between two progress events sent to the frontend.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);
/// Upper bound for `agy install` (shell/PATH setup).
const SETUP_TIMEOUT: Duration = Duration::from_secs(120);
/// Upper bound for post-update `<target> --version` verification.
const VERIFY_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallStage {
    Manifest,
    Download,
    Verify,
    Extract,
    Configure,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum InstallEvent {
    Stage {
        stage: InstallStage,
    },
    Manifest {
        version: String,
        url: String,
        host: Option<String>,
    },
    Progress {
        downloaded: u64,
        total: Option<u64>,
        /// Bytes per second over the last few seconds.
        speed: f64,
        resumed: bool,
    },
    Retry {
        attempt: u32,
        max: u32,
        reason: String,
    },
    Log {
        line: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FailCode {
    /// DNS / connection / TLS failure, or the connection dropped repeatedly.
    Network,
    /// No data arrived for [`STALL_TIMEOUT`] on every attempt.
    Stalled,
    /// The server answered with an HTTP error status.
    Http,
    /// The manifest could not be parsed.
    Manifest,
    /// The downloaded package did not match the manifest's SHA-512.
    Checksum,
    /// Extracting the archive failed.
    Extract,
    /// The binary could not be written (permissions, file in use…).
    Write,
    /// The newly installed binary failed its post-update self-check and was rolled back.
    Verify,
    /// No release exists for this OS/CPU.
    Unsupported,
    Cancelled,
    Other,
}

#[derive(Debug, Clone, Serialize)]
pub struct InstallFailure {
    pub code: FailCode,
    /// Technical detail (English), shown under the localized explanation.
    pub message: String,
    /// The host involved, for network-related failures.
    pub host: Option<String>,
}

impl InstallFailure {
    pub(crate) fn new(code: FailCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            host: None,
        }
    }

    pub(crate) fn with_host(mut self, url: &str) -> Self {
        self.host = host_of(url);
        self
    }

    fn retryable(&self) -> bool {
        matches!(self.code, FailCode::Network | FailCode::Stalled)
            || (self.code == FailCode::Http && self.message.starts_with("retryable"))
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct InstallResult {
    pub path: String,
    pub version: String,
}

#[derive(Debug, Clone, Deserialize)]
struct Manifest {
    version: String,
    url: String,
    sha512: String,
}

/// Where and how to install or update; [`Plan::for_this_machine`] mirrors the official scripts.
#[derive(Debug, Clone)]
pub(crate) struct Plan {
    pub manifest_url: String,
    pub target_path: PathBuf,
    pub staging_dir: PathBuf,
    pub run_setup: bool,
    pub is_update: bool,
}

pub(crate) fn binary_file_name() -> &'static str {
    if cfg!(windows) { "agy.exe" } else { "agy" }
}

fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| crate::agy::home_dir().map(|h| h.join("AppData").join("Local")))
}

impl Plan {
    pub(crate) fn for_this_machine() -> Result<Self, InstallFailure> {
        let manifest_url = crate::agy::current_manifest_url().ok_or_else(|| {
            InstallFailure::new(
                FailCode::Unsupported,
                format!(
                    "no agy release for {}/{}",
                    std::env::consts::OS,
                    std::env::consts::ARCH
                ),
            )
        })?;
        let (target_dir, staging_dir) = if cfg!(windows) {
            let base = local_app_data()
                .ok_or_else(|| InstallFailure::new(FailCode::Write, "LOCALAPPDATA is not set"))?;
            (
                base.join("agy").join("bin"),
                base.join("AgyShell").join("downloads"),
            )
        } else {
            let home = crate::agy::home_dir()
                .ok_or_else(|| InstallFailure::new(FailCode::Write, "HOME is not set"))?;
            let cache = std::env::var_os("XDG_CACHE_HOME")
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .unwrap_or_else(|| home.join(".cache"));
            (
                home.join(".local").join("bin"),
                cache.join("agyshell").join("downloads"),
            )
        };
        Ok(Self {
            manifest_url,
            target_path: target_dir.join(binary_file_name()),
            staging_dir,
            run_setup: true,
            is_update: false,
        })
    }

    pub(crate) fn for_update(bin: Option<&str>) -> Result<Self, InstallFailure> {
        let mut plan = Self::for_this_machine()?;
        if let Ok(resolved) = crate::agy::resolve_bin(bin) {
            plan.target_path = resolved;
        }
        plan.run_setup = false;
        plan.is_update = true;
        Ok(plan)
    }
}

pub(crate) fn host_of(url: &str) -> Option<String> {
    let rest = url.split_once("://").map(|(_, r)| r).unwrap_or(url);
    let host = rest.split(['/', '?', '#']).next()?;
    let host = host.rsplit_once('@').map(|(_, h)| h).unwrap_or(host);
    let host = host.split(':').next()?.trim();
    if host.is_empty() {
        None
    } else {
        Some(host.to_string())
    }
}

/// Parses the total size from a `Content-Range: bytes 100-199/2000` header.
pub(crate) fn parse_content_range_total(value: &str) -> Option<u64> {
    let total = value.trim().rsplit_once('/')?.1.trim();
    total.parse().ok()
}

pub(crate) fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(CONNECT_TIMEOUT)
        .timeout_read(STALL_TIMEOUT)
        .timeout_write(Duration::from_secs(30))
        .try_proxy_from_env(true)
        .user_agent(concat!("ScribelyStudio/", env!("CARGO_PKG_VERSION")))
        .build()
}

fn is_timeout(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
    )
}

fn io_error_in<'a>(err: &'a (dyn std::error::Error + 'static)) -> Option<&'a io::Error> {
    let mut cur: Option<&'a (dyn std::error::Error + 'static)> = Some(err);
    while let Some(e) = cur {
        if let Some(io) = e.downcast_ref::<io::Error>() {
            return Some(io);
        }
        cur = e.source();
    }
    None
}

/// Maps a `ureq` request error to an [`InstallFailure`].
pub(crate) fn request_failure(err: ureq::Error, url: &str) -> InstallFailure {
    match err {
        ureq::Error::Status(code, _) => {
            let retry = code == 408 || code == 429 || code >= 500;
            InstallFailure::new(
                FailCode::Http,
                format!(
                    "{}HTTP {code} from {url}",
                    if retry { "retryable: " } else { "" }
                ),
            )
            .with_host(url)
        }
        ureq::Error::Transport(t) => {
            let stalled = io_error_in(&t).is_some_and(is_timeout);
            let code = if stalled {
                FailCode::Stalled
            } else {
                FailCode::Network
            };
            InstallFailure::new(code, t.to_string()).with_host(url)
        }
    }
}

/// Sends events to the frontend, dropping them silently if the window went away.
pub(crate) type Emit<'a> = &'a (dyn Fn(InstallEvent) + Sync);

pub(crate) fn check_cancel(cancel: &AtomicBool) -> Result<(), InstallFailure> {
    if cancel.load(Ordering::SeqCst) {
        Err(InstallFailure::new(FailCode::Cancelled, "cancelled"))
    } else {
        Ok(())
    }
}

fn fetch_manifest(agent: &ureq::Agent, url: &str) -> Result<Manifest, InstallFailure> {
    let body = agent
        .get(url)
        .timeout(MANIFEST_TIMEOUT)
        .call()
        .map_err(|e| request_failure(e, url))?
        .into_string()
        .map_err(|e| {
            let code = if is_timeout(&e) {
                FailCode::Stalled
            } else {
                FailCode::Network
            };
            InstallFailure::new(code, e.to_string()).with_host(url)
        })?;
    let m: Manifest = serde_json::from_str(body.trim())
        .map_err(|e| InstallFailure::new(FailCode::Manifest, format!("bad manifest: {e}")))?;
    if m.url.trim().is_empty() || m.sha512.trim().is_empty() {
        return Err(InstallFailure::new(
            FailCode::Manifest,
            "manifest has no url/sha512",
        ));
    }
    Ok(m)
}

/// Rolling transfer-rate estimate over the last few seconds.
struct SpeedMeter {
    samples: std::collections::VecDeque<(Instant, u64)>,
}

impl SpeedMeter {
    fn new(start: u64) -> Self {
        let mut samples = std::collections::VecDeque::new();
        samples.push_back((Instant::now(), start));
        Self { samples }
    }

    fn update(&mut self, now: Instant, bytes: u64) -> f64 {
        self.samples.push_back((now, bytes));
        while self.samples.len() > 2
            && now.duration_since(self.samples[0].0) > Duration::from_secs(5)
        {
            self.samples.pop_front();
        }
        let (t0, b0) = self.samples[0];
        let dt = now.duration_since(t0).as_secs_f64();
        if dt <= 0.0 {
            0.0
        } else {
            bytes.saturating_sub(b0) as f64 / dt
        }
    }
}

/// One download attempt into `part`, resuming from its current length when possible.
fn download_once(
    agent: &ureq::Agent,
    url: &str,
    part: &Path,
    emit: Emit,
    cancel: &AtomicBool,
) -> Result<(), InstallFailure> {
    let existing = fs::metadata(part).map(|m| m.len()).unwrap_or(0);
    let mut req = agent.get(url);
    if existing > 0 {
        req = req.set("Range", &format!("bytes={existing}-"));
    }
    let resp = match req.call() {
        Ok(r) => r,
        Err(ureq::Error::Status(416, _)) if existing > 0 => {
            // The partial file is bigger than (or equal to) the remote file: start over.
            let _ = fs::remove_file(part);
            return Err(InstallFailure::new(
                FailCode::Network,
                "range not satisfiable; restarting download",
            )
            .with_host(url));
        }
        Err(e) => return Err(request_failure(e, url)),
    };

    let resumed = existing > 0 && resp.status() == 206;
    let content_length: Option<u64> = resp
        .header("Content-Length")
        .and_then(|v| v.trim().parse().ok());
    let total = if resumed {
        resp.header("Content-Range")
            .and_then(parse_content_range_total)
            .or_else(|| content_length.map(|l| l + existing))
    } else {
        content_length
    };
    let mut downloaded = if resumed { existing } else { 0 };

    let mut file = if resumed {
        OpenOptions::new().append(true).open(part)
    } else {
        File::create(part)
    }
    .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", part.display())))?;

    if resumed {
        emit(InstallEvent::Log {
            line: format!("Resuming download at {downloaded} bytes"),
        });
    }

    let mut reader = resp.into_reader();
    let mut buf = vec![0u8; 64 * 1024];
    let mut meter = SpeedMeter::new(downloaded);
    let mut last_emit = Instant::now() - PROGRESS_INTERVAL;
    emit(InstallEvent::Progress {
        downloaded,
        total,
        speed: 0.0,
        resumed,
    });
    loop {
        check_cancel(cancel)?;
        let n = match reader.read(&mut buf) {
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => {
                let code = if is_timeout(&e) {
                    FailCode::Stalled
                } else {
                    FailCode::Network
                };
                let _ = file.flush();
                return Err(InstallFailure::new(code, e.to_string()).with_host(url));
            }
        };
        if n == 0 {
            break;
        }
        // A cancelled (possibly abandoned) attempt must never write again.
        check_cancel(cancel)?;
        file.write_all(&buf[..n]).map_err(|e| {
            InstallFailure::new(FailCode::Write, format!("{}: {e}", part.display()))
        })?;
        downloaded += n as u64;
        let now = Instant::now();
        let speed = meter.update(now, downloaded);
        if now.duration_since(last_emit) >= PROGRESS_INTERVAL {
            last_emit = now;
            emit(InstallEvent::Progress {
                downloaded,
                total,
                speed,
                resumed,
            });
        }
    }
    file.flush()
        .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", part.display())))?;
    emit(InstallEvent::Progress {
        downloaded,
        total,
        speed: 0.0,
        resumed,
    });
    if let Some(t) = total
        && downloaded < t
    {
        return Err(InstallFailure::new(
            FailCode::Network,
            format!("connection closed early ({downloaded} of {t} bytes)"),
        )
        .with_host(url));
    }
    Ok(())
}

pub(crate) fn sleep_cancellable(d: Duration, cancel: &AtomicBool) -> Result<(), InstallFailure> {
    let end = Instant::now() + d;
    while Instant::now() < end {
        check_cancel(cancel)?;
        std::thread::sleep(Duration::from_millis(100));
    }
    check_cancel(cancel)
}

pub(crate) fn download_with_retries(
    agent: &ureq::Agent,
    url: &str,
    part: &Path,
    emit: Emit,
    cancel: &AtomicBool,
) -> Result<(), InstallFailure> {
    let mut attempt = 1;
    loop {
        match download_once(agent, url, part, emit, cancel) {
            Ok(()) => return Ok(()),
            Err(e) if e.retryable() && attempt < MAX_ATTEMPTS => {
                emit(InstallEvent::Log {
                    line: format!("Download attempt {attempt} failed: {}", e.message),
                });
                attempt += 1;
                emit(InstallEvent::Retry {
                    attempt,
                    max: MAX_ATTEMPTS,
                    reason: e.message.clone(),
                });
                sleep_cancellable(Duration::from_secs(2 * u64::from(attempt - 1)), cancel)?;
            }
            Err(e) => return Err(e),
        }
    }
}

pub(crate) fn sha512_hex(path: &Path) -> io::Result<String> {
    let mut f = File::open(path)?;
    let mut hasher = Sha512::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// Extracts the `antigravity` binary from the release `.tar.gz` into `dest`.
pub(crate) fn extract_binary_from_tar_gz(
    archive: &Path,
    dest: &Path,
) -> Result<(), InstallFailure> {
    let f = File::open(archive).map_err(|e| {
        InstallFailure::new(FailCode::Extract, format!("{}: {e}", archive.display()))
    })?;
    let mut ar = tar::Archive::new(flate2::read::GzDecoder::new(BufReader::new(f)));
    let entries = ar
        .entries()
        .map_err(|e| InstallFailure::new(FailCode::Extract, e.to_string()))?;
    for entry in entries {
        let mut entry = entry.map_err(|e| InstallFailure::new(FailCode::Extract, e.to_string()))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let is_binary = entry
            .path()
            .ok()
            .and_then(|p| p.file_name().map(|n| n == "antigravity"))
            .unwrap_or(false);
        if !is_binary {
            continue;
        }
        let mut out = File::create(dest).map_err(|e| {
            InstallFailure::new(FailCode::Write, format!("{}: {e}", dest.display()))
        })?;
        io::copy(&mut entry, &mut out)
            .map_err(|e| InstallFailure::new(FailCode::Extract, e.to_string()))?;
        return Ok(());
    }
    Err(InstallFailure::new(
        FailCode::Extract,
        "the archive does not contain the `antigravity` binary",
    ))
}

/// Copies `src` next to `target` and renames it into place, so a failed copy never leaves a
/// half-written `agy` behind.
fn place_binary(src: &Path, target: &Path) -> Result<(), InstallFailure> {
    let dir = target.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)
        .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", dir.display())))?;
    let tmp = dir.join(format!(".{}.agyshell-new", binary_file_name()));
    let _ = fs::remove_file(&tmp);
    fs::copy(src, &tmp)
        .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", tmp.display())))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755));
    }
    if let Err(e) = fs::rename(&tmp, target) {
        let _ = fs::remove_file(&tmp);
        return Err(InstallFailure::new(
            FailCode::Write,
            format!("{}: {e}", target.display()),
        ));
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("xattr")
            .args(["-d", "com.apple.quarantine"])
            .arg(target)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    Ok(())
}

/// Returns `<target>.previous` (e.g. `~/.local/bin/agy.previous` or `agy.exe.previous`).
pub(crate) fn backup_path_for(target: &Path) -> PathBuf {
    let mut os = target.as_os_str().to_os_string();
    os.push(".previous");
    PathBuf::from(os)
}

/// Backs up the existing `target` to `<target>.previous` (if present), then atomically replaces
/// `target` with `src`. Returns the backup path when a backup was created.
fn replace_binary_with_backup(src: &Path, target: &Path) -> Result<Option<PathBuf>, InstallFailure> {
    let dir = target.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)
        .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", dir.display())))?;
    let target_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(binary_file_name());
    let tmp = dir.join(format!(".{target_name}.agyshell-new"));
    let _ = fs::remove_file(&tmp);
    fs::copy(src, &tmp)
        .map_err(|e| InstallFailure::new(FailCode::Write, format!("{}: {e}", tmp.display())))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755));
    }

    let backup = backup_path_for(target);
    let backup_path = if target.exists() {
        fs::copy(target, &backup).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            InstallFailure::new(
                FailCode::Write,
                format!("backup {}: {e}", backup.display()),
            )
        })?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(target) {
                let _ = fs::set_permissions(
                    &backup,
                    fs::Permissions::from_mode(meta.permissions().mode()),
                );
            }
        }
        Some(backup)
    } else {
        None
    };

    if let Err(first_err) = fs::rename(&tmp, target) {
        // On Windows, renaming over an existing/running executable can fail; move the old
        // binary to `.previous` first and then rename the new binary into place.
        #[cfg(windows)]
        {
            let fallback_backup = backup_path_for(target);
            let _ = fs::remove_file(&fallback_backup);
            if fs::rename(target, &fallback_backup).is_ok() {
                if let Err(e2) = fs::rename(&tmp, target) {
                    let _ = fs::rename(&fallback_backup, target);
                    let _ = fs::remove_file(&tmp);
                    return Err(InstallFailure::new(
                        FailCode::Write,
                        format!("{}: {e2}", target.display()),
                    ));
                }
                return Ok(Some(fallback_backup));
            }
        }
        let _ = fs::remove_file(&tmp);
        return Err(InstallFailure::new(
            FailCode::Write,
            format!("{}: {first_err}", target.display()),
        ));
    }

    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("xattr")
            .args(["-d", "com.apple.quarantine"])
            .arg(target)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    Ok(backup_path)
}

/// Restores `backup` over `target` atomically when post-update verification fails.
pub(crate) fn restore_backup(backup: &Path, target: &Path) -> Result<(), String> {
    let dir = target.parent().unwrap_or(Path::new("."));
    let target_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(binary_file_name());
    let tmp = dir.join(format!(".{target_name}.agyshell-restore"));
    let _ = fs::remove_file(&tmp);
    fs::copy(backup, &tmp).map_err(|e| format!("copy backup: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(backup) {
            let _ = fs::set_permissions(
                &tmp,
                fs::Permissions::from_mode(meta.permissions().mode()),
            );
        } else {
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755));
        }
    }
    if let Err(e) = fs::rename(&tmp, target) {
        #[cfg(windows)]
        {
            let _ = fs::remove_file(target);
            if let Err(e2) = fs::rename(&tmp, target) {
                let _ = fs::remove_file(&tmp);
                return Err(format!("restore rename: {e2} (initial: {e})"));
            }
            return Ok(());
        }
        #[cfg(not(windows))]
        {
            let _ = fs::remove_file(&tmp);
            return Err(format!("restore rename: {e}"));
        }
    }
    Ok(())
}

/// Runs `<bin> --version` with a timeout to verify the updated binary starts and reports a version.
pub(crate) fn verify_binary_version(bin: &Path, timeout: Duration) -> Result<String, String> {
    let mut cmd = Command::new(bin);
    cmd.arg("--version")
        .env("PATH", crate::agy::headless_path())
        .env("NO_COLOR", "1")
        .env("TERM", "dumb")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if !cfg!(windows) {
        cmd.env("BROWSER", "true");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to launch {}: {e}", bin.display()))?;

    let stdout_handle = child.stdout.take().map(|mut s| {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = s.read_to_string(&mut buf);
            buf
        })
    });
    let stderr_handle = child.stderr.take().map(|mut s| {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = s.read_to_string(&mut buf);
            buf
        })
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "`{} --version` timed out after {}s",
                        bin.display(),
                        timeout.as_secs()
                    ));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("wait failed: {e}"));
            }
        }
    };

    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if !status.success() {
        let detail = if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else if !stdout.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            format!("exit status {status}")
        };
        return Err(format!("`--version` failed ({status}): {detail}"));
    }

    let first_line = stdout.lines().next().unwrap_or("").trim().to_string();
    if first_line.is_empty() {
        return Err("`--version` produced empty output".to_string());
    }
    Ok(first_line)
}

/// Replaces `target` with `src` (after backing up the existing binary to `<target>.previous`),
/// verifies `<target> --version`, and automatically restores the backup if verification fails.
pub(crate) fn install_and_verify_update(
    src: &Path,
    target: &Path,
    emit: Emit,
) -> Result<String, InstallFailure> {
    let backup = replace_binary_with_backup(src, target)?;
    if let Some(ref b) = backup {
        emit(InstallEvent::Log {
            line: format!("Backed up previous binary to {}", b.display()),
        });
    }
    emit(InstallEvent::Log {
        line: format!("Updated {}", target.display()),
    });
    emit(InstallEvent::Stage {
        stage: InstallStage::Configure,
    });

    match verify_binary_version(target, VERIFY_TIMEOUT) {
        Ok(ver) => {
            emit(InstallEvent::Log {
                line: format!("Verified new binary: {ver}"),
            });
            Ok(ver)
        }
        Err(reason) => {
            emit(InstallEvent::Log {
                line: format!("Verification failed: {reason}"),
            });
            if let Some(ref b) = backup {
                match restore_backup(b, target) {
                    Ok(()) => emit(InstallEvent::Log {
                        line: format!("Restored previous binary from {}", b.display()),
                    }),
                    Err(restore_err) => emit(InstallEvent::Log {
                        line: format!("Failed to restore backup: {restore_err}"),
                    }),
                }
            }
            Err(InstallFailure::new(
                FailCode::Verify,
                format!("new binary failed self-check (rolled back): {reason}"),
            ))
        }
    }
}

fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for c2 in chars.by_ref() {
                    if ('@'..='~').contains(&c2) {
                        break;
                    }
                }
            }
            continue;
        }
        if c == '\r' {
            continue;
        }
        out.push(c);
    }
    out
}

/// Runs `agy install` (the CLI's own shell/PATH setup). Failures are logged, never fatal,
/// matching the official scripts (`agy install || true`).
fn run_setup(bin: &Path, emit: Emit, cancel: &AtomicBool) {
    let mut cmd = Command::new(bin);
    cmd.arg("install")
        .env("PATH", crate::agy::headless_path())
        .env("NO_COLOR", "1")
        .env("TERM", "dumb")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if !cfg!(windows) {
        cmd.env("BROWSER", "true");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            emit(InstallEvent::Log {
                line: format!("Could not run `agy install`: {e}"),
            });
            return;
        }
    };
    let lines: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let mut readers = Vec::new();
    for stream in [
        child
            .stdout
            .take()
            .map(|s| Box::new(s) as Box<dyn Read + Send>),
        child
            .stderr
            .take()
            .map(|s| Box::new(s) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    {
        let lines = lines.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                let clean = strip_ansi(&line);
                if !clean.trim().is_empty()
                    && let Ok(mut l) = lines.lock()
                {
                    l.push(clean);
                }
            }
        }));
    }
    let start = Instant::now();
    let flush = |lines: &Arc<Mutex<Vec<String>>>| {
        let pending: Vec<String> = lines
            .lock()
            .map(|mut l| std::mem::take(&mut *l))
            .unwrap_or_default();
        for line in pending {
            emit(InstallEvent::Log { line });
        }
    };
    loop {
        flush(&lines);
        match child.try_wait() {
            Ok(Some(status)) => {
                for r in readers {
                    let _ = r.join();
                }
                flush(&lines);
                if !status.success() {
                    emit(InstallEvent::Log {
                        line: format!("`agy install` exited with {status} (ignored)"),
                    });
                }
                return;
            }
            Ok(None) => {}
            Err(_) => return,
        }
        if cancel.load(Ordering::SeqCst) || start.elapsed() > SETUP_TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            emit(InstallEvent::Log {
                line: "`agy install` did not finish in time and was stopped (ignored)".to_string(),
            });
            return;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Removes leftover partial downloads of other versions.
fn clean_stale_parts(staging: &Path, keep: &Path) {
    let Ok(rd) = fs::read_dir(staging) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p != keep && p.extension().is_some_and(|e| e == "part") {
            let _ = fs::remove_file(p);
        }
    }
}

fn safe_file_component(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Runs the whole installation synchronously (call from a blocking thread).
pub(crate) fn run_install(
    plan: &Plan,
    emit: Emit,
    cancel: &AtomicBool,
) -> Result<InstallResult, InstallFailure> {
    let agent = agent();

    emit(InstallEvent::Stage {
        stage: InstallStage::Manifest,
    });
    emit(InstallEvent::Log {
        line: format!("Querying {}", plan.manifest_url),
    });
    let manifest = {
        let mut attempt = 1;
        loop {
            match fetch_manifest(&agent, &plan.manifest_url) {
                Ok(m) => break m,
                Err(e) if e.retryable() && attempt < 3 => {
                    emit(InstallEvent::Log {
                        line: format!("Manifest request failed: {}", e.message),
                    });
                    attempt += 1;
                    sleep_cancellable(Duration::from_secs(2), cancel)?;
                }
                Err(e) => return Err(e),
            }
        }
    };
    check_cancel(cancel)?;
    emit(InstallEvent::Manifest {
        version: manifest.version.clone(),
        url: manifest.url.clone(),
        host: host_of(&manifest.url),
    });
    emit(InstallEvent::Log {
        line: format!("Latest version {} — {}", manifest.version, manifest.url),
    });

    fs::create_dir_all(&plan.staging_dir).map_err(|e| {
        InstallFailure::new(
            FailCode::Write,
            format!("{}: {e}", plan.staging_dir.display()),
        )
    })?;
    let file_name = manifest
        .url
        .split(['?', '#'])
        .next()
        .and_then(|u| u.rsplit('/').next())
        .filter(|s| !s.is_empty())
        .unwrap_or("agy-release");
    let part = plan.staging_dir.join(format!(
        "{}-{}.part",
        safe_file_component(&manifest.version),
        safe_file_component(file_name)
    ));
    clean_stale_parts(&plan.staging_dir, &part);

    emit(InstallEvent::Stage {
        stage: InstallStage::Download,
    });
    download_with_retries(&agent, &manifest.url, &part, emit, cancel)?;

    emit(InstallEvent::Stage {
        stage: InstallStage::Verify,
    });
    let actual = sha512_hex(&part)
        .map_err(|e| InstallFailure::new(FailCode::Other, format!("hash: {e}")))?;
    if !actual.eq_ignore_ascii_case(manifest.sha512.trim()) {
        let _ = fs::remove_file(&part);
        return Err(InstallFailure::new(
            FailCode::Checksum,
            "SHA-512 of the downloaded package does not match the manifest",
        ));
    }
    emit(InstallEvent::Log {
        line: "Checksum verified".to_string(),
    });
    check_cancel(cancel)?;

    emit(InstallEvent::Stage {
        stage: InstallStage::Extract,
    });
    let target = &plan.target_path;
    let is_tar_gz = manifest.url.contains(".tar.gz");
    let extracted = plan.staging_dir.join("antigravity.extracted");
    let source = if is_tar_gz {
        extract_binary_from_tar_gz(&part, &extracted)?;
        extracted.clone()
    } else {
        part.clone()
    };

    if plan.is_update {
        let verify_res = install_and_verify_update(&source, target, emit);
        let _ = fs::remove_file(&extracted);
        let _ = fs::remove_file(&part);
        verify_res?;
    } else {
        place_binary(&source, target)?;
        let _ = fs::remove_file(&extracted);
        let _ = fs::remove_file(&part);
        emit(InstallEvent::Log {
            line: format!("Installed to {}", target.display()),
        });

        if plan.run_setup {
            emit(InstallEvent::Stage {
                stage: InstallStage::Configure,
            });
            run_setup(target, emit, cancel);
        }
    }

    Ok(InstallResult {
        path: target.display().to_string(),
        version: manifest.version,
    })
}

#[derive(Default)]
pub struct InstallState {
    cancel: Mutex<Option<Arc<AtomicBool>>>,
}

impl InstallState {
    /// Cancels the running installation, if any (also called on app exit).
    pub fn cancel(&self) {
        if let Ok(guard) = self.cancel.lock()
            && let Some(flag) = guard.as_ref()
        {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

async fn run_plan_command(
    state: State<'_, InstallState>,
    plan: Plan,
    on_event: Channel<InstallEvent>,
) -> Result<InstallResult, InstallFailure> {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = state.cancel.lock()
        && let Some(prev) = guard.replace(cancel.clone())
    {
        prev.store(true, Ordering::SeqCst);
    }

    let worker_cancel = cancel.clone();
    let mut task = tauri::async_runtime::spawn_blocking(move || {
        let emit = move |ev: InstallEvent| {
            let _ = on_event.send(ev);
        };
        run_install(&plan, &emit, &worker_cancel)
    });

    // A blocked socket read only returns after STALL_TIMEOUT, so answer a cancel right away
    // and let the worker finish on its own (it never writes after the flag is set).
    let result = loop {
        tokio::select! {
            joined = &mut task => {
                break joined.unwrap_or_else(|e| Err(InstallFailure::new(FailCode::Other, e.to_string())));
            }
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if cancel.load(Ordering::SeqCst) {
                    break Err(InstallFailure::new(FailCode::Cancelled, "cancelled"));
                }
            }
        }
    };

    if let Ok(mut guard) = state.cancel.lock()
        && guard.as_ref().is_some_and(|c| Arc::ptr_eq(c, &cancel))
    {
        *guard = None;
    }
    result
}

#[tauri::command]
pub async fn install_agy(
    state: State<'_, InstallState>,
    on_event: Channel<InstallEvent>,
) -> Result<InstallResult, InstallFailure> {
    let plan = Plan::for_this_machine()?;
    run_plan_command(state, plan, on_event).await
}

#[tauri::command]
pub async fn update_agy(
    state: State<'_, InstallState>,
    bin: Option<String>,
    on_event: Channel<InstallEvent>,
) -> Result<InstallResult, InstallFailure> {
    let plan = Plan::for_update(bin.as_deref())?;
    run_plan_command(state, plan, on_event).await
}

#[tauri::command]
pub fn install_agy_cancel(state: State<'_, InstallState>) {
    state.cancel();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::atomic::AtomicUsize;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!(
            "agyshell-install-test-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn host_parsing() {
        assert_eq!(
            host_of("https://storage.googleapis.com/a/b.tar.gz").as_deref(),
            Some("storage.googleapis.com")
        );
        assert_eq!(
            host_of("http://127.0.0.1:8080/x").as_deref(),
            Some("127.0.0.1")
        );
        assert_eq!(
            host_of("https://u:p@example.com?q").as_deref(),
            Some("example.com")
        );
        assert_eq!(host_of(""), None);
    }

    #[test]
    fn content_range_total() {
        assert_eq!(parse_content_range_total("bytes 100-199/2000"), Some(2000));
        assert_eq!(parse_content_range_total("bytes 0-0/*"), None);
        assert_eq!(parse_content_range_total("garbage"), None);
    }

    #[test]
    fn sha512_of_known_input() {
        let d = temp_dir("sha");
        let p = d.join("f");
        fs::write(&p, b"abc").unwrap();
        assert_eq!(
            sha512_hex(&p).unwrap(),
            "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a\
             2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f"
        );
        let _ = fs::remove_dir_all(d);
    }

    fn make_tar_gz(path: &Path, files: &[(&str, &[u8])]) {
        let f = File::create(path).unwrap();
        let gz = flate2::write::GzEncoder::new(f, flate2::Compression::fast());
        let mut b = tar::Builder::new(gz);
        for (name, data) in files {
            let mut h = tar::Header::new_gnu();
            h.set_size(data.len() as u64);
            h.set_mode(0o755);
            h.set_cksum();
            b.append_data(&mut h, name, *data).unwrap();
        }
        b.into_inner().unwrap().finish().unwrap();
    }

    #[test]
    fn extracts_antigravity_from_archive() {
        let d = temp_dir("tar");
        let ar = d.join("a.tar.gz");
        make_tar_gz(&ar, &[("README", b"hi"), ("antigravity", b"BINARY")]);
        let out = d.join("out");
        extract_binary_from_tar_gz(&ar, &out).unwrap();
        assert_eq!(fs::read(&out).unwrap(), b"BINARY");

        let ar2 = d.join("b.tar.gz");
        make_tar_gz(&ar2, &[("other", b"x")]);
        let err = extract_binary_from_tar_gz(&ar2, &d.join("out2")).unwrap_err();
        assert_eq!(err.code, FailCode::Extract);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn strips_ansi_sequences() {
        assert_eq!(strip_ansi("\u{1b}[32m✓ ok\u{1b}[0m\r"), "✓ ok");
    }

    /// Minimal HTTP/1.1 server: `/manifest.json`, and `/pkg.tar.gz` which honours `Range`.
    /// The first package request is cut off halfway to exercise the resume path.
    fn serve(payload: Vec<u8>, manifest: String) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let pkg_hits = Arc::new(AtomicUsize::new(0));
        let hits = pkg_hits.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut request_line = String::new();
                if reader.read_line(&mut request_line).is_err() {
                    continue;
                }
                let mut range_start: Option<u64> = None;
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    let lower = line.to_ascii_lowercase();
                    if let Some(v) = lower.strip_prefix("range: bytes=") {
                        range_start = v.trim().trim_end_matches('-').parse().ok();
                    }
                }
                if request_line.contains("/manifest.json") {
                    let body = manifest.as_bytes();
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(body);
                    continue;
                }
                let n = hits.fetch_add(1, Ordering::SeqCst);
                let total = payload.len() as u64;
                match range_start {
                    Some(start) if start < total => {
                        let rest = &payload[start as usize..];
                        let _ = write!(
                            stream,
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                            rest.len(),
                            start,
                            total - 1,
                            total
                        );
                        let _ = stream.write_all(rest);
                    }
                    _ => {
                        let _ = write!(
                            stream,
                            "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n"
                        );
                        let cut = if n == 0 {
                            payload.len() / 2
                        } else {
                            payload.len()
                        };
                        let _ = stream.write_all(&payload[..cut]);
                    }
                }
            }
        });
        (base, pkg_hits)
    }

    #[test]
    fn installs_with_resume_and_checksum() {
        let d = temp_dir("e2e");
        let pkg = d.join("src.tar.gz");
        let binary: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        make_tar_gz(&pkg, &[("antigravity", &binary)]);
        let payload = fs::read(&pkg).unwrap();
        let sha = sha512_hex(&pkg).unwrap();

        // One server for the package, a second one whose manifest points at it.
        let (pkg_base, pkg_hits) = serve(payload.clone(), String::new());
        let manifest =
            format!(r#"{{"version":"9.9.9","url":"{pkg_base}/pkg.tar.gz","sha512":"{sha}"}}"#);
        let (manifest_base, _) = serve(Vec::new(), manifest);

        let plan = Plan {
            manifest_url: format!("{manifest_base}/manifest.json"),
            target_path: d.join("bin").join(binary_file_name()),
            staging_dir: d.join("staging"),
            run_setup: false,
            is_update: false,
        };
        let events: Mutex<Vec<InstallEvent>> = Mutex::new(Vec::new());
        let emit = |ev: InstallEvent| events.lock().unwrap().push(ev);
        let cancel = AtomicBool::new(false);
        let res = run_install(&plan, &emit, &cancel).expect("install succeeds");
        assert_eq!(res.version, "9.9.9");
        let installed = d.join("bin").join(binary_file_name());
        assert_eq!(fs::read(&installed).unwrap(), binary);
        assert_eq!(
            pkg_hits.load(Ordering::SeqCst),
            2,
            "first attempt cut, second resumed"
        );
        let evs = events.lock().unwrap();
        assert!(evs.iter().any(|e| matches!(e, InstallEvent::Retry { .. })));
        assert!(
            evs.iter()
                .any(|e| matches!(e, InstallEvent::Progress { resumed: true, .. }))
        );
        // Partial download and extracted binary are cleaned up.
        assert_eq!(fs::read_dir(d.join("staging")).unwrap().count(), 0);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn checksum_mismatch_fails_and_discards_download() {
        let d = temp_dir("badsum");
        let (pkg_base, _) = serve(b"not the real thing".to_vec(), String::new());
        // First request is cut in half; it resumes, then the hash check fails.
        let manifest = format!(
            r#"{{"version":"1.0.0","url":"{pkg_base}/agy.exe","sha512":"{}"}}"#,
            "0".repeat(128)
        );
        let (manifest_base, _) = serve(Vec::new(), manifest);
        let plan = Plan {
            manifest_url: format!("{manifest_base}/manifest.json"),
            target_path: d.join("bin").join(binary_file_name()),
            staging_dir: d.join("staging"),
            run_setup: false,
            is_update: false,
        };
        let emit = |_: InstallEvent| {};
        let err = run_install(&plan, &emit, &AtomicBool::new(false)).unwrap_err();
        assert_eq!(err.code, FailCode::Checksum);
        assert!(!d.join("bin").join(binary_file_name()).exists());
        assert_eq!(fs::read_dir(d.join("staging")).unwrap().count(), 0);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn unreachable_host_is_a_network_error_with_host() {
        let d = temp_dir("unreach");
        // Bind then drop to get a port that refuses connections.
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let plan = Plan {
            manifest_url: format!("http://127.0.0.1:{port}/manifest.json"),
            target_path: d.join("bin").join(binary_file_name()),
            staging_dir: d.join("staging"),
            run_setup: false,
            is_update: false,
        };
        let emit = |_: InstallEvent| {};
        let err = run_install(&plan, &emit, &AtomicBool::new(false)).unwrap_err();
        assert_eq!(err.code, FailCode::Network);
        assert_eq!(err.host.as_deref(), Some("127.0.0.1"));
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn cancel_before_start_stops_immediately() {
        let d = temp_dir("cancel");
        let (manifest_base, _) = serve(Vec::new(), String::new());
        let plan = Plan {
            manifest_url: format!("{manifest_base}/manifest.json"),
            target_path: d.join("bin").join(binary_file_name()),
            staging_dir: d.join("staging"),
            run_setup: false,
            is_update: false,
        };
        let emit = |_: InstallEvent| {};
        let cancel = AtomicBool::new(true);
        // Manifest fetch fails to parse (empty body) or the cancel check trips; either way no
        // binary is written.
        let err = run_install(&plan, &emit, &cancel).unwrap_err();
        assert!(matches!(err.code, FailCode::Cancelled | FailCode::Manifest));
        assert!(!d.join("bin").exists());
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    #[cfg(unix)]
    fn update_backs_up_and_verifies_new_binary() {
        use std::os::unix::fs::PermissionsExt;

        let d = temp_dir("update-ok");
        let bin_dir = d.join("bin");
        fs::create_dir_all(&bin_dir).unwrap();
        let target = bin_dir.join("agy");
        let old_script = b"#!/bin/sh\necho \"agy 1.0.0\"\n";
        fs::write(&target, old_script).unwrap();
        fs::set_permissions(&target, fs::Permissions::from_mode(0o755)).unwrap();

        let src = d.join("new-agy");
        let new_script = b"#!/bin/sh\necho \"agy 2.0.0\"\n";
        fs::write(&src, new_script).unwrap();

        let emit = |_: InstallEvent| {};
        let ver = install_and_verify_update(&src, &target, &emit).expect("update succeeds");
        assert_eq!(ver, "agy 2.0.0");
        assert_eq!(fs::read(&target).unwrap(), new_script);
        let backup = backup_path_for(&target);
        assert_eq!(fs::read(&backup).unwrap(), old_script);

        let _ = fs::remove_dir_all(d);
    }

    #[test]
    #[cfg(unix)]
    fn update_rolls_back_when_new_binary_fails_verification() {
        use std::os::unix::fs::PermissionsExt;

        let d = temp_dir("update-rollback");
        let bin_dir = d.join("bin");
        fs::create_dir_all(&bin_dir).unwrap();
        let target = bin_dir.join("agy");
        let old_script = b"#!/bin/sh\necho \"agy 1.0.0\"\n";
        fs::write(&target, old_script).unwrap();
        fs::set_permissions(&target, fs::Permissions::from_mode(0o755)).unwrap();

        let src = d.join("broken-agy");
        let broken_script = b"#!/bin/sh\nexit 1\n";
        fs::write(&src, broken_script).unwrap();

        let emit = |_: InstallEvent| {};
        let err = install_and_verify_update(&src, &target, &emit).unwrap_err();
        assert_eq!(err.code, FailCode::Verify);
        assert_eq!(fs::read(&target).unwrap(), old_script);
        let restored_ver = verify_binary_version(&target, Duration::from_secs(5)).unwrap();
        assert_eq!(restored_ver, "agy 1.0.0");

        let _ = fs::remove_dir_all(d);
    }

    /// Real end-to-end install from the official release server into a temp dir
    /// (no `agy install` setup). Run with `cargo test -- --ignored real_install`.
    #[test]
    #[ignore]
    fn real_install_into_temp_dir() {
        let d = temp_dir("real");
        let mut plan = Plan::for_this_machine().unwrap();
        plan.target_path = d.join("bin").join(binary_file_name());
        plan.staging_dir = d.join("staging");
        plan.run_setup = false;
        let emit = |ev: InstallEvent| {
            if !matches!(ev, InstallEvent::Progress { .. }) {
                eprintln!("{ev:?}");
            } else if let InstallEvent::Progress {
                downloaded,
                total,
                speed,
                ..
            } = ev
            {
                eprintln!(
                    "progress {downloaded}/{total:?} @ {:.0} KB/s",
                    speed / 1024.0
                );
            }
        };
        let res = run_install(&plan, &emit, &AtomicBool::new(false)).expect("real install");
        eprintln!("{res:?}");
        let out = Command::new(&res.path).arg("--version").output().unwrap();
        eprintln!("{}", String::from_utf8_lossy(&out.stdout));
        assert!(out.status.success());
    }
}
