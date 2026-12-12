//! Opening a file the app wrote, or showing it in its folder.
//!
//! The webview may not open any path it likes: on Windows, opening a program runs it. So it asks
//! here, and only an existing regular file whose name ends in one of the kinds the app makes
//! (`.docx .pdf .txt .md .wav`), or one of the app's own recordings, is opened or revealed. A
//! link is followed first, so a `report.pdf` that points at a program is refused too.

use std::path::{Path, PathBuf};

use crate::stt::recordings::is_recording;

/// The kinds of file the app exports or records.
const ALLOWED_EXTENSIONS: &[&str] = &["docx", "pdf", "txt", "md", "wav"];

fn allowed_name(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if is_recording(name) {
        return true;
    }
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| ALLOWED_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Checks that `path` names an existing regular file of an allowed kind, through any link, and
/// returns it as given.
pub fn checked_path(path: &str) -> Result<PathBuf, String> {
    let given = PathBuf::from(path.trim());
    if given.as_os_str().is_empty() {
        return Err("open_not_allowed: no file given".to_string());
    }
    if !allowed_name(&given) {
        return Err("open_not_allowed: this kind of file is not opened by the app".to_string());
    }
    let real = std::fs::canonicalize(&given).map_err(|e| format!("open_missing: {e}"))?;
    if !real.is_file() {
        return Err("open_not_allowed: not a file".to_string());
    }
    if !allowed_name(&real) {
        return Err("open_not_allowed: this kind of file is not opened by the app".to_string());
    }
    Ok(given)
}

/// Opens an exported file or a recording with the program the system uses for it.
#[tauri::command]
pub async fn open_file(path: String) -> Result<(), String> {
    let path = checked_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Shows an exported file or a recording in its folder.
#[tauri::command]
pub async fn reveal_file(path: String) -> Result<(), String> {
    let path = checked_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("agyshell-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn exported_files_and_recordings_are_allowed() {
        let dir = temp_dir("allowed");
        for name in ["a.docx", "b.PDF", "c.txt", "d.md", "e.wav", "Recording 2026-12-11 21-40-05.wav"] {
            let p = dir.join(name);
            fs::write(&p, b"x").unwrap();
            assert_eq!(checked_path(&s(&p)).unwrap(), p, "{name}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn other_kinds_are_refused() {
        let dir = temp_dir("refused");
        for name in ["run.exe", "script.sh", "x.bat", "page.html", "noext", "a.pdf.exe"] {
            let p = dir.join(name);
            fs::write(&p, b"x").unwrap();
            let err = checked_path(&s(&p)).unwrap_err();
            assert!(err.starts_with("open_not_allowed"), "{name}: {err}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_files_folders_and_empty_paths_are_refused() {
        let dir = temp_dir("missing");
        assert!(checked_path(&s(&dir.join("gone.pdf"))).unwrap_err().starts_with("open_missing"));
        let folder = dir.join("folder.pdf");
        fs::create_dir_all(&folder).unwrap();
        assert!(checked_path(&s(&folder)).unwrap_err().starts_with("open_not_allowed"));
        assert!(checked_path("  ").unwrap_err().starts_with("open_not_allowed"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_another_kind_of_file_is_refused() {
        let dir = temp_dir("link");
        let target = dir.join("tool.sh");
        fs::write(&target, b"#!/bin/sh\n").unwrap();
        let link = dir.join("report.pdf");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(checked_path(&s(&link)).unwrap_err().starts_with("open_not_allowed"));
        let _ = fs::remove_dir_all(&dir);
    }
}
