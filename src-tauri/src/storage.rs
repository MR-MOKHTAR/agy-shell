//! Safe access to the application's private data directory (`app_data_dir`),
//! used for storing the output library and batch job state.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::Manager;

const MAX_REL_COMPONENTS: usize = 5;
const MAX_REL_LEN: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDataEntry {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<u64>,
}

/// Validate a `"/"`-separated relative path inside the app data root.
///
/// Rejects empty paths, absolute paths, backslashes, colons, empty or hidden
/// components (`.` / `..` / `.foo`), any character outside `[A-Za-z0-9._-]`,
/// paths deeper than 5 components, and paths longer than 200 characters.
pub fn safe_rel_path(rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() {
        return Err("مسیر نسبی نمی‌تواند خالی باشد".to_string());
    }
    if rel.chars().count() > MAX_REL_LEN {
        return Err("طول مسیر بیش از حد مجاز است (حداکثر ۲۰۰ نویسه)".to_string());
    }
    if rel.starts_with('/') {
        return Err("مسیر مطلق مجاز نیست".to_string());
    }
    if rel.contains('\\') || rel.contains(':') {
        return Err("مسیر شامل نویسه‌های غیرمجاز است".to_string());
    }

    let mut out = PathBuf::new();
    let mut count = 0usize;

    for part in rel.split('/') {
        count += 1;
        if count > MAX_REL_COMPONENTS {
            return Err("عمق مسیر بیش از حد مجاز است (حداکثر ۵ سطح)".to_string());
        }
        if part.is_empty() {
            return Err("مسیر شامل بخش خالی است".to_string());
        }
        if part == "." || part == ".." || part.starts_with('.') {
            return Err("استفاده از مسیرهای مخفی یا نسبی (.) مجاز نیست".to_string());
        }
        if !part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        {
            return Err("مسیر فقط می‌تواند شامل حروف انگلیسی، اعداد و . _ - باشد".to_string());
        }
        out.push(part);
    }

    Ok(out)
}

fn modified_ms(meta: &std::fs::Metadata) -> Option<u64> {
    meta.modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

fn ensure_root(root: &Path) -> Result<(), String> {
    std::fs::create_dir_all(root)
        .map_err(|e| format!("ساخت پوشه داده‌های برنامه ناموفق بود: {e}"))
}

pub(crate) fn write_in(root: &Path, rel: &str, contents: &str) -> Result<(), String> {
    let rel_path = safe_rel_path(rel)?;
    ensure_root(root)?;
    let target = root.join(rel_path);
    let Some(parent) = target.parent() else {
        return Err("مسیر فایل معتبر نیست".to_string());
    };
    std::fs::create_dir_all(parent)
        .map_err(|e| format!("ساخت پوشه مقصد ناموفق بود: {e}"))?;

    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "نام فایل معتبر نیست".to_string())?;
    let tmp = parent.join(format!("{file_name}.tmp"));

    if let Err(e) = std::fs::write(&tmp, contents.as_bytes()) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("نوشتن فایل موقت ناموفق بود: {e}"));
    }
    if let Err(e) = std::fs::rename(&tmp, &target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("ذخیره نهایی فایل ناموفق بود: {e}"));
    }
    Ok(())
}

pub(crate) fn read_in(root: &Path, rel: &str) -> Result<Option<String>, String> {
    let rel_path = safe_rel_path(rel)?;
    let target = root.join(rel_path);
    match std::fs::read_to_string(&target) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("خواندن فایل ناموفق بود: {e}")),
    }
}

pub(crate) fn remove_in(root: &Path, rel: &str) -> Result<(), String> {
    let rel_path = safe_rel_path(rel)?;
    let target = root.join(rel_path);
    let meta = match std::fs::symlink_metadata(&target) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("بررسی مسیر برای حذف ناموفق بود: {e}")),
    };

    let res = if meta.is_dir() {
        std::fs::remove_dir_all(&target)
    } else {
        std::fs::remove_file(&target)
    };
    match res {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("حذف فایل یا پوشه ناموفق بود: {e}")),
    }
}

pub(crate) fn list_in(root: &Path, rel: &str) -> Result<Vec<AppDataEntry>, String> {
    let rel_path = safe_rel_path(rel)?;
    let dir = root.join(rel_path);
    let entries = match std::fs::read_dir(&dir) {
        Ok(it) => it,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("خواندن فهرست پوشه ناموفق بود: {e}")),
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let is_dir = meta.is_dir();
        out.push(AppDataEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            is_dir,
            size: if is_dir { 0 } else { meta.len() },
            modified: modified_ms(&meta),
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

fn dir_size_recursive(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            total = total.saturating_add(dir_size_recursive(&entry.path()));
        } else if ft.is_file() {
            if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

pub(crate) fn size_in(root: &Path, rel: &str) -> Result<u64, String> {
    let rel_path = safe_rel_path(rel)?;
    let target = root.join(rel_path);
    let meta = match std::fs::symlink_metadata(&target) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(format!("محاسبه حجم مسیر ناموفق بود: {e}")),
    };

    if meta.is_dir() {
        Ok(dir_size_recursive(&target))
    } else if meta.is_file() {
        Ok(meta.len())
    } else {
        Ok(0)
    }
}

fn resolve_app_data_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("دسترسی به پوشه داده‌های برنامه ناموفق بود: {e}"))
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn appdata_root(app: tauri::AppHandle) -> Result<String, String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        ensure_root(&root)?;
        Ok(root.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("خطای داخلی هنگام آماده‌سازی پوشه داده: {e}"))?
}

#[tauri::command]
pub async fn appdata_write(
    app: tauri::AppHandle,
    rel: String,
    contents: String,
) -> Result<(), String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || write_in(&root, &rel, &contents))
        .await
        .map_err(|e| format!("خطای داخلی هنگام ذخیره فایل داده: {e}"))?
}

#[tauri::command]
pub async fn appdata_read(app: tauri::AppHandle, rel: String) -> Result<Option<String>, String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || read_in(&root, &rel))
        .await
        .map_err(|e| format!("خطای داخلی هنگام خواندن فایل داده: {e}"))?
}

#[tauri::command]
pub async fn appdata_remove(app: tauri::AppHandle, rel: String) -> Result<(), String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || remove_in(&root, &rel))
        .await
        .map_err(|e| format!("خطای داخلی هنگام حذف فایل داده: {e}"))?
}

#[tauri::command]
pub async fn appdata_list(
    app: tauri::AppHandle,
    rel: String,
) -> Result<Vec<AppDataEntry>, String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || list_in(&root, &rel))
        .await
        .map_err(|e| format!("خطای داخلی هنگام فهرست‌کردن پوشه داده: {e}"))?
}

#[tauri::command]
pub async fn appdata_size(app: tauri::AppHandle, rel: String) -> Result<u64, String> {
    let root = resolve_app_data_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || size_in(&root, &rel))
        .await
        .map_err(|e| format!("خطای داخلی هنگام محاسبه حجم داده: {e}"))?
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::SystemTime;

    fn unique_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!(
            "agyshell-storage-test-{label}-{}-{nanos}",
            std::process::id()
        ))
    }

    #[test]
    fn safe_rel_path_validates_nested_and_rejects_unsafe_paths() {
        // Valid paths
        let nested = safe_rel_path("library/job-01/item_2.json").unwrap();
        assert_eq!(nested, PathBuf::from("library").join("job-01").join("item_2.json"));
        assert!(safe_rel_path("a/b/c/d/e").is_ok());

        // Invalid paths
        assert!(safe_rel_path("").is_err());
        assert!(safe_rel_path("../secret.json").is_err());
        assert!(safe_rel_path("library/../secret.json").is_err());
        assert!(safe_rel_path("/etc/passwd").is_err());
        assert!(safe_rel_path(r"library\item.json").is_err());
        assert!(safe_rel_path("C:item.json").is_err());
        assert!(safe_rel_path("library/.hidden").is_err());
        assert!(safe_rel_path(".hidden/file.json").is_err());
        assert!(safe_rel_path("library/سلام.json").is_err());
        assert!(safe_rel_path("library/with space.json").is_err());
        assert!(safe_rel_path("library//double.json").is_err());
        assert!(safe_rel_path("library/").is_err());
        assert!(safe_rel_path("a/b/c/d/e/f").is_err());
        let too_long = "a".repeat(201);
        assert!(safe_rel_path(&too_long).is_err());
    }

    #[test]
    fn atomic_write_read_list_size_and_remove_work_on_temp_root() {
        let root = unique_test_dir("crud");

        // Missing reads/lists/sizes/removes behave gracefully
        assert_eq!(read_in(&root, "jobs/missing.json").unwrap(), None);
        assert!(list_in(&root, "jobs").unwrap().is_empty());
        assert_eq!(size_in(&root, "jobs").unwrap(), 0);
        remove_in(&root, "jobs/missing.json").unwrap();

        // Atomic write creates parent dirs and replaces cleanly
        write_in(&root, "jobs/b.json", "first").unwrap();
        assert_eq!(read_in(&root, "jobs/b.json").unwrap().as_deref(), Some("first"));
        write_in(&root, "jobs/b.json", "second value").unwrap();
        assert_eq!(
            read_in(&root, "jobs/b.json").unwrap().as_deref(),
            Some("second value")
        );
        // No leftover .tmp file
        assert!(!root.join("jobs/b.json.tmp").exists());

        write_in(&root, "jobs/a.json", "1234").unwrap();
        write_in(&root, "jobs/sub/c.txt", "hello").unwrap();

        // List returns direct children sorted by name
        let entries = list_in(&root, "jobs").unwrap();
        let names: Vec<(&str, bool)> = entries
            .iter()
            .map(|e| (e.name.as_str(), e.is_dir))
            .collect();
        assert_eq!(
            names,
            vec![("a.json", false), ("b.json", false), ("sub", true)]
        );

        // Size computes file and recursive dir sizes accurately
        assert_eq!(size_in(&root, "jobs/a.json").unwrap(), 4);
        assert_eq!(size_in(&root, "jobs").unwrap(), 4 + 12 + 5);

        // Remove single file, then whole folder recursively
        remove_in(&root, "jobs/a.json").unwrap();
        assert_eq!(read_in(&root, "jobs/a.json").unwrap(), None);
        assert_eq!(size_in(&root, "jobs").unwrap(), 12 + 5);

        remove_in(&root, "jobs").unwrap();
        assert!(list_in(&root, "jobs").unwrap().is_empty());
        assert_eq!(size_in(&root, "jobs").unwrap(), 0);

        let _ = std::fs::remove_dir_all(&root);
    }
}
