pub mod docx;
pub mod pdf;
#[allow(dead_code)]
pub mod rtl;

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const TEMP_EXPORT_SUBDIR: &str = "AgyShell";
const TEMP_EXPORT_MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);

#[tauri::command]
pub async fn export_docx(
    path: String,
    blocks: Vec<docx::Block>,
    title: String,
    font: String,
    size: f32,
    justify: bool,
) -> Result<(), String> {
    let clean_font = font.trim();
    let opts = docx::DocxOptions {
        font: if clean_font.is_empty() {
            "B Nazanin".to_string()
        } else {
            clean_font.to_string()
        },
        size: if size.is_finite() {
            size.clamp(10.0, 24.0)
        } else {
            14.0
        },
        justify,
        title,
    };
    docx::write_docx(&blocks, &opts, Path::new(&path)).map_err(|e| e.to_string())
}

/// Format plain text for export: on Windows prepend UTF-8 BOM and use CRLF line endings
/// so Notepad and legacy tools display Persian/Arabic text cleanly.
fn format_export_text(text: &str, windows: bool) -> Vec<u8> {
    if windows {
        let clean = text.strip_prefix('\u{FEFF}').unwrap_or(text);
        let normalized = clean.replace("\r\n", "\n").replace('\r', "\n").replace('\n', "\r\n");
        let mut out = Vec::with_capacity(3 + normalized.len());
        out.extend_from_slice(b"\xEF\xBB\xBF");
        out.extend_from_slice(normalized.as_bytes());
        out
    } else {
        text.as_bytes().to_vec()
    }
}

#[tauri::command]
pub async fn export_text(path: String, text: String) -> Result<(), String> {
    let target = Path::new(&path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    let bytes = format_export_text(&text, cfg!(windows));
    tokio::fs::write(target, bytes)
        .await
        .map_err(|e| e.to_string())
}

fn is_windows_reserved_name(stem: &str) -> bool {
    let upper = stem.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

/// Sanitize a file name (strip path/invalid characters and reserved names) and split into `(stem, ext)`.
fn sanitize_temp_file_name(file_name: &str) -> (String, String) {
    let mut cleaned = String::with_capacity(file_name.len());
    let mut prev_space = false;
    for c in file_name.chars() {
        let mapped = if (c as u32) < 0x20 || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            '-'
        } else if c.is_whitespace() {
            ' '
        } else {
            c
        };
        if mapped == ' ' {
            if !prev_space {
                cleaned.push(' ');
            }
            prev_space = true;
        } else {
            cleaned.push(mapped);
            prev_space = false;
        }
    }

    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    let (raw_stem, raw_ext) = match trimmed.rfind('.') {
        Some(idx) if idx > 0 => (&trimmed[..idx], &trimmed[idx + 1..]),
        _ => (trimmed, ""),
    };

    let clean_ext: String = raw_ext.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    let stem_trimmed = raw_stem
        .trim_matches(|c: char| c == '.' || c.is_whitespace() || c == '-')
        .trim_end_matches(['.', ' ']);

    let clean_stem = if stem_trimmed.is_empty() || is_windows_reserved_name(stem_trimmed) {
        "document".to_string()
    } else {
        stem_trimmed.to_string()
    };

    (clean_stem, clean_ext)
}

fn format_candidate_name(stem: &str, ext: &str, suffix: Option<u32>) -> String {
    let mut name = match suffix {
        Some(n) => format!("{stem} ({n})"),
        None => stem.to_string(),
    };
    if !ext.is_empty() {
        name.push('.');
        name.push_str(ext);
    }
    name
}

/// Resolve a writable temporary export path under `base_dir`, creating the directory if needed.
/// If a file with the same name already exists (e.g. open/locked in Word or exported earlier in
/// the same minute), appends `" (2)"`, `" (3)"`, … until a free path is found.
fn resolve_temp_export_path(base_dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(base_dir)
        .map_err(|e| format!("Failed to create temp export directory: {e}"))?;

    let (stem, ext) = sanitize_temp_file_name(file_name);
    let first = base_dir.join(format_candidate_name(&stem, &ext, None));
    if !first.exists() {
        return Ok(first);
    }

    for n in 2..=999 {
        let candidate = base_dir.join(format_candidate_name(&stem, &ext, Some(n)));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let fallback_stem = format!("{stem} ({millis})");
    Ok(base_dir.join(format_candidate_name(&fallback_stem, &ext, None)))
}

fn temp_export_dir() -> PathBuf {
    std::env::temp_dir().join(TEMP_EXPORT_SUBDIR)
}

#[tauri::command]
pub fn temp_export_path(file_name: String) -> Result<String, String> {
    let path = resolve_temp_export_path(&temp_export_dir(), &file_name)?;
    Ok(path.to_string_lossy().into_owned())
}

fn cleanup_temp_exports_in(dir: &Path, max_age: Duration) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let now = SystemTime::now();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified) {
            if age > max_age {
                let _ = std::fs::remove_file(&path);
            }
        }
    }
}

/// Remove files older than 7 days from `<system temp>/AgyShell/`. Errors are ignored.
pub fn cleanup_temp_exports() {
    cleanup_temp_exports_in(&temp_export_dir(), TEMP_EXPORT_MAX_AGE);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("agyshell-export-test-{label}-{}-{nanos}", std::process::id()))
    }

    #[test]
    fn build_docx_produces_valid_ooxml_zip() {
        let blocks = vec![
            docx::Block::P(docx::Para {
                runs: vec![docx::Run {
                    text: "عنوان فارسی".to_string(),
                    b: true,
                    ..Default::default()
                }],
                rtl: true,
                heading: 1,
                ..Default::default()
            }),
            docx::Block::P(docx::Para {
                runs: vec![docx::Run {
                    text: "این یک متن فارسی با کلمه Python و تابع f(x) است.".to_string(),
                    ..Default::default()
                }],
                rtl: true,
                ..Default::default()
            }),
        ];
        let opts = docx::DocxOptions {
            font: "B Nazanin".to_string(),
            size: 14.0,
            justify: true,
            title: "تست خروجی".to_string(),
        };

        let bytes = docx::build_docx(&blocks, &opts).expect("docx build should succeed");
        assert!(bytes.starts_with(b"PK\x03\x04"), "docx must be a zip archive");
        assert!(bytes.len() > 200);
    }

    #[test]
    fn format_export_text_windows_adds_bom_and_crlf() {
        let out = format_export_text("خط اول\nخط دوم\r\nخط سوم", true);
        assert_eq!(&out[..3], b"\xEF\xBB\xBF");
        let body = std::str::from_utf8(&out[3..]).expect("valid utf-8");
        assert_eq!(body, "خط اول\r\nخط دوم\r\nخط سوم");
    }

    #[test]
    fn format_export_text_unix_preserves_utf8() {
        let out = format_export_text("خط اول\nخط دوم", false);
        assert_eq!(out, "خط اول\nخط دوم".as_bytes());
    }

    #[test]
    fn temp_export_path_sanitizes_names_and_appends_unique_suffix() {
        let dir = unique_test_dir("sanitize-unique");

        let p1 = resolve_temp_export_path(&dir, r"../تصحیح:متن*؟/درس.docx").expect("p1");
        assert_eq!(p1.parent(), Some(dir.as_path()));
        let name1 = p1.file_name().unwrap().to_string_lossy().into_owned();
        assert!(!name1.contains('/') && !name1.contains('\\') && !name1.contains(':'));
        assert!(name1.ends_with(".docx"));

        // Reserved Windows device name falls back to "document"
        let reserved = resolve_temp_export_path(&dir, "CON.docx").expect("reserved");
        assert_eq!(reserved.file_name().unwrap().to_string_lossy(), "document.docx");

        // Unique suffix when files already exist
        let first = resolve_temp_export_path(&dir, "گزارش 2026-12-02 11-15.docx").expect("first");
        assert_eq!(first.file_name().unwrap().to_string_lossy(), "گزارش 2026-12-02 11-15.docx");
        std::fs::write(&first, b"locked-sim").unwrap();

        let second = resolve_temp_export_path(&dir, "گزارش 2026-12-02 11-15.docx").expect("second");
        assert_eq!(second.file_name().unwrap().to_string_lossy(), "گزارش 2026-12-02 11-15 (2).docx");
        std::fs::write(&second, b"locked-sim-2").unwrap();

        let third = resolve_temp_export_path(&dir, "گزارش 2026-12-02 11-15.docx").expect("third");
        assert_eq!(third.file_name().unwrap().to_string_lossy(), "گزارش 2026-12-02 11-15 (3).docx");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cleanup_temp_exports_removes_old_files_and_keeps_fresh() {
        let dir = unique_test_dir("cleanup");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("sample.docx");
        std::fs::write(&file, b"hi").unwrap();

        // With a generous max_age, a brand-new file stays
        cleanup_temp_exports_in(&dir, Duration::from_secs(3600));
        assert!(file.exists());

        // With zero max_age, any file with elapsed age > 0 is removed
        std::thread::sleep(Duration::from_millis(15));
        cleanup_temp_exports_in(&dir, Duration::ZERO);
        assert!(!file.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
