//! PDF export via a local Chromium-family browser in headless mode, with embedded Vazirmatn fonts
//! so Persian / Arabic text shapes identically on machines without those fonts installed.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tokio::process::Command;

use crate::agy::augmented_path;

const VAZIRMATN_REGULAR: &[u8] = include_bytes!("../../resources/fonts/Vazirmatn-Regular.ttf");
const VAZIRMATN_BOLD: &[u8] = include_bytes!("../../resources/fonts/Vazirmatn-Bold.ttf");

const FONT_PLACEHOLDER_AGY: &str = "/*AGY_FONTS*/";
const FONT_PLACEHOLDER_PAIK: &str = "/*PAIK_FONTS*/";
const PRINT_TIMEOUT: Duration = Duration::from_secs(90);
const MIN_PDF_BYTES: u64 = 1024;
const NO_BROWSER_PREFIX: &str = "NO_BROWSER";

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(1);
static EMBEDDED_FONT_CSS: OnceLock<String> = OnceLock::new();

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OsKind {
    Windows,
    MacOs,
    Linux,
}

impl OsKind {
    fn current() -> Self {
        if cfg!(target_os = "windows") {
            Self::Windows
        } else if cfg!(target_os = "macos") {
            Self::MacOs
        } else {
            Self::Linux
        }
    }
}

const LINUX_BROWSER_NAMES: &[&str] = &[
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
    "microsoft-edge-stable",
    "brave-browser",
];

fn embedded_font_css() -> &'static str {
    EMBEDDED_FONT_CSS.get_or_init(|| {
        let regular_b64 = STANDARD.encode(VAZIRMATN_REGULAR);
        let bold_b64 = STANDARD.encode(VAZIRMATN_BOLD);
        format!(
            "@page {{ size: A4; margin: 18mm 19mm 19mm 19mm; }}\n\
             @font-face {{ font-family: 'Vazirmatn'; font-style: normal; font-weight: 400; src: url('data:font/ttf;base64,{regular_b64}') format('truetype'); }}\n\
             @font-face {{ font-family: 'Vazirmatn'; font-style: normal; font-weight: 700; src: url('data:font/ttf;base64,{bold_b64}') format('truetype'); }}"
        )
    })
}

/// Replace the font placeholder emitted by `toPrintHtml` with the embedded Vazirmatn `@font-face`
/// and `@page` rules. If neither placeholder is present, injects a `<style>` block before `</head>`.
pub(crate) fn inject_fonts_css(html: &str, font_css: &str) -> String {
    if html.contains(FONT_PLACEHOLDER_AGY) {
        html.replace(FONT_PLACEHOLDER_AGY, font_css)
    } else if html.contains(FONT_PLACEHOLDER_PAIK) {
        html.replace(FONT_PLACEHOLDER_PAIK, font_css)
    } else if let Some(idx) = html.find("</head>") {
        let mut out = String::with_capacity(html.len() + font_css.len() + 24);
        out.push_str(&html[..idx]);
        out.push_str("<style>");
        out.push_str(font_css);
        out.push_str("</style>");
        out.push_str(&html[idx..]);
        out
    } else {
        format!("<style>{font_css}</style>{html}")
    }
}

/// Ordered candidate browser executables for the given OS.
/// Windows and macOS return full paths; Linux returns command names (for PATH lookup)
/// followed by well-known absolute fallback paths.
fn browser_candidates(
    os: OsKind,
    program_files: Option<&str>,
    program_files_x86: Option<&str>,
    local_app_data: Option<&str>,
) -> Vec<PathBuf> {
    let mut out = Vec::new();
    match os {
        OsKind::Windows => {
            let join_win = |base: &str, parts: &[&str]| -> PathBuf {
                let mut p = PathBuf::from(base);
                for part in parts {
                    p.push(part);
                }
                p
            };
            if let Some(pf86) = program_files_x86.filter(|s| !s.is_empty()) {
                out.push(join_win(pf86, &["Microsoft", "Edge", "Application", "msedge.exe"]));
            }
            if let Some(pf) = program_files.filter(|s| !s.is_empty()) {
                out.push(join_win(pf, &["Microsoft", "Edge", "Application", "msedge.exe"]));
                out.push(join_win(pf, &["Google", "Chrome", "Application", "chrome.exe"]));
            }
            if let Some(pf86) = program_files_x86.filter(|s| !s.is_empty()) {
                out.push(join_win(pf86, &["Google", "Chrome", "Application", "chrome.exe"]));
            }
            if let Some(local) = local_app_data.filter(|s| !s.is_empty()) {
                out.push(join_win(local, &["Google", "Chrome", "Application", "chrome.exe"]));
            }
        }
        OsKind::MacOs => {
            out.push(PathBuf::from(
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            ));
            out.push(PathBuf::from(
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            ));
            out.push(PathBuf::from(
                "/Applications/Chromium.app/Contents/MacOS/Chromium",
            ));
        }
        OsKind::Linux => {
            for name in LINUX_BROWSER_NAMES {
                out.push(PathBuf::from(name));
            }
            for dir in ["/usr/bin", "/snap/bin"] {
                for name in LINUX_BROWSER_NAMES {
                    out.push(PathBuf::from(dir).join(name));
                }
            }
            out.push(PathBuf::from("/opt/google/chrome/chrome"));
        }
    }
    out
}

fn find_browser() -> Option<PathBuf> {
    let pf = std::env::var("ProgramFiles").ok();
    let pf86 = std::env::var("ProgramFiles(x86)").ok();
    let local = std::env::var("LOCALAPPDATA").ok();
    let candidates = browser_candidates(
        OsKind::current(),
        pf.as_deref(),
        pf86.as_deref(),
        local.as_deref(),
    );
    let path_env = augmented_path();
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));

    for cand in candidates {
        if cand.is_absolute() {
            if cand.is_file() {
                return Some(cand);
            }
        } else if let Ok(found) = which::which_in(&cand, Some(&path_env), &cwd) {
            return Some(found);
        }
    }
    None
}

fn percent_encode_file_path(s: &str, keep_drive_colon: bool) -> String {
    let bytes = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    for (idx, &b) in bytes.iter().enumerate() {
        let is_drive_colon = keep_drive_colon && idx == 1 && b == b':' && bytes[0].is_ascii_alphabetic();
        let keep = b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'~' | b'/')
            || is_drive_colon;
        if keep {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Convert a filesystem path (Unix or Windows) into a properly encoded `file:///` URL.
pub(crate) fn path_to_file_url(path: &Path) -> String {
    let replaced = path.to_string_lossy().replace('\\', "/");
    let raw = replaced.strip_prefix("//?/").unwrap_or(&replaced);
    if let Some(unc) = raw.strip_prefix("//") {
        format!("file://{}", percent_encode_file_path(unc, false))
    } else if raw.starts_with('/') {
        format!("file://{}", percent_encode_file_path(raw, false))
    } else {
        format!("file:///{}", percent_encode_file_path(raw, true))
    }
}

struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn create_temp_work_dir() -> Result<TempDirGuard, String> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "agyshell-pdf-{}-{}-{}",
        std::process::id(),
        millis,
        seq
    ));
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create temp directory: {e}"))?;
    Ok(TempDirGuard(dir))
}

fn stderr_tail(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let lines: Vec<&str> = trimmed.lines().collect();
    let start = lines.len().saturating_sub(8);
    let joined = lines[start..].join("\n");
    if joined.len() > 600 {
        let mut idx = joined.len() - 600;
        while idx < joined.len() && !joined.is_char_boundary(idx) {
            idx += 1;
        }
        joined[idx..].to_string()
    } else {
        joined
    }
}

#[tauri::command]
pub fn pdf_browser_available() -> bool {
    find_browser().is_some()
}

#[tauri::command]
pub async fn export_pdf(path: String, html: String) -> Result<(), String> {
    let browser = find_browser().ok_or_else(|| {
        format!("{NO_BROWSER_PREFIX}: No Chromium-family browser (Edge, Chrome, Chromium) was found.")
    })?;

    let guard = create_temp_work_dir()?;
    let html_path = guard.0.join("document.html");
    let profile_dir = guard.0.join("profile");
    std::fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("Failed to create browser profile dir: {e}"))?;

    let final_html = inject_fonts_css(&html, embedded_font_css());
    tokio::fs::write(&html_path, final_html.as_bytes())
        .await
        .map_err(|e| format!("Failed to write temporary HTML file: {e}"))?;

    let out_path = PathBuf::from(&path);
    let file_url = path_to_file_url(&html_path);

    let mut user_data_arg = std::ffi::OsString::from("--user-data-dir=");
    user_data_arg.push(profile_dir.as_os_str());
    let mut print_arg = std::ffi::OsString::from("--print-to-pdf=");
    print_arg.push(out_path.as_os_str());

    let mut cmd = Command::new(&browser);
    cmd.env("PATH", augmented_path())
        .arg("--headless=new")
        .arg("--disable-gpu")
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--disable-extensions")
        .arg("--no-pdf-header-footer")
        .arg(&user_data_arg)
        .arg(&print_arg)
        .arg(&file_url)
        .kill_on_drop(true);

    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW: don't flash a console window on Windows.
        cmd.creation_flags(0x0800_0000);
    }

    let output = tokio::time::timeout(PRINT_TIMEOUT, cmd.output())
        .await
        .map_err(|_| "Timed out after 90s while generating PDF.".to_string())?
        .map_err(|e| format!("Failed to launch {}: {e}", browser.display()))?;

    let tail = stderr_tail(&output.stderr);
    let meta = tokio::fs::metadata(&out_path).await.ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);

    if !output.status.success() {
        let detail = if tail.is_empty() {
            format!("exit status {}", output.status)
        } else {
            tail
        };
        return Err(format!("Browser PDF export failed: {detail}"));
    }

    if size <= MIN_PDF_BYTES {
        let detail = if tail.is_empty() {
            format!("output file missing or too small ({size} bytes)")
        } else {
            format!("output file missing or too small ({size} bytes)\n{tail}")
        };
        return Err(format!("PDF was not written properly: {detail}"));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn font_placeholder_is_replaced_with_embedded_vazirmatn_and_page_rule() {
        let src = "<!doctype html><html><head><style>\n/*AGY_FONTS*/\nbody{margin:0}\n</style></head><body>hi</body></html>";
        let out = inject_fonts_css(src, embedded_font_css());
        assert!(!out.contains("/*AGY_FONTS*/"));
        assert!(out.contains("@page { size: A4; margin: 18mm 19mm 19mm 19mm; }"));
        assert!(out.contains("font-family: 'Vazirmatn'"));
        assert!(out.contains("font-weight: 400"));
        assert!(out.contains("font-weight: 700"));
        assert!(out.contains("data:font/ttf;base64,"));

        // Legacy placeholder also supported
        let legacy = "<style>/*PAIK_FONTS*/</style>";
        let out_legacy = inject_fonts_css(legacy, "/*TEST*/");
        assert_eq!(out_legacy, "<style>/*TEST*/</style>");
    }

    #[test]
    fn browser_candidates_match_expected_order_per_os() {
        let win = browser_candidates(
            OsKind::Windows,
            Some(r"C:\Program Files"),
            Some(r"C:\Program Files (x86)"),
            Some(r"C:\Users\me\AppData\Local"),
        );
        let win_strs: Vec<String> = win.iter().map(|p| p.to_string_lossy().replace('\\', "/")).collect();
        assert_eq!(win_strs.len(), 5);
        assert!(win_strs[0].ends_with("Program Files (x86)/Microsoft/Edge/Application/msedge.exe"));
        assert!(win_strs[1].ends_with("Program Files/Microsoft/Edge/Application/msedge.exe"));
        assert!(win_strs[2].ends_with("Program Files/Google/Chrome/Application/chrome.exe"));
        assert!(win_strs[3].ends_with("Program Files (x86)/Google/Chrome/Application/chrome.exe"));
        assert!(win_strs[4].ends_with("AppData/Local/Google/Chrome/Application/chrome.exe"));

        let mac = browser_candidates(OsKind::MacOs, None, None, None);
        assert_eq!(mac.len(), 3);
        assert_eq!(
            mac[0],
            PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        );
        assert_eq!(
            mac[1],
            PathBuf::from("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")
        );
        assert_eq!(
            mac[2],
            PathBuf::from("/Applications/Chromium.app/Contents/MacOS/Chromium")
        );

        let linux = browser_candidates(OsKind::Linux, None, None, None);
        assert_eq!(linux[0], PathBuf::from("google-chrome"));
        assert_eq!(linux[1], PathBuf::from("google-chrome-stable"));
        assert_eq!(linux[2], PathBuf::from("chromium"));
        assert_eq!(linux[3], PathBuf::from("chromium-browser"));
        assert_eq!(linux[4], PathBuf::from("microsoft-edge"));
        assert_eq!(linux[5], PathBuf::from("microsoft-edge-stable"));
        assert_eq!(linux[6], PathBuf::from("brave-browser"));
        assert!(linux.contains(&PathBuf::from("/usr/bin/google-chrome")));
        assert!(linux.contains(&PathBuf::from("/snap/bin/chromium")));
        assert_eq!(linux.last(), Some(&PathBuf::from("/opt/google/chrome/chrome")));
    }

    #[test]
    fn file_url_handles_unix_windows_and_special_chars() {
        assert_eq!(
            path_to_file_url(Path::new("/tmp/agyshell/document.html")),
            "file:///tmp/agyshell/document.html"
        );
        assert_eq!(
            path_to_file_url(Path::new("/tmp/my folder #1/doc.html")),
            "file:///tmp/my%20folder%20%231/doc.html"
        );
        assert_eq!(
            path_to_file_url(Path::new(r"C:\Users\Ali Reza\AppData\Local\Temp\doc.html")),
            "file:///C:/Users/Ali%20Reza/AppData/Local/Temp/doc.html"
        );
        assert_eq!(
            path_to_file_url(Path::new(r"\\?\C:\Temp\doc.html")),
            "file:///C:/Temp/doc.html"
        );
    }
}
