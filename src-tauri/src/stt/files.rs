//! Audio already uploaded to the Gemini Files API, kept so a retry does not send it again.
//!
//! A file belongs to the project of the key that uploaded it, so the cache is per key: another
//! key always uploads its own copy. The audio is known by the SHA-256 of what was uploaded, so
//! the same recording is found again even when it was converted to a new temporary file.
//! The service deletes files after 48 hours; entries older than [`MAX_AGE_MS`] are dropped so
//! a long request never starts on a file about to vanish. The list is kept in
//! `~/.agyshell/stt/gemini-files.json` (owner-only), with no key in it.

use std::fs::{self, File};
use std::io::Read;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::remote::{self, RemoteError, UploadedFile};

/// Files live 48 hours on the service; 44 leaves room for a long request.
pub const MAX_AGE_MS: u64 = 44 * 60 * 60 * 1000;
/// At most this many files a key; the oldest go first.
pub const MAX_PER_KEY: usize = 20;
/// At most this many bytes a key (the service allows 20 GB a project).
pub const MAX_BYTES_PER_KEY: u64 = 8 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub key_id: String,
    /// SHA-256 of the uploaded audio, hex.
    pub fingerprint: String,
    /// `files/abc123`
    pub name: String,
    pub uri: String,
    pub mime_type: String,
    pub size: u64,
    pub uploaded_ms: u64,
}

impl Entry {
    pub fn file(&self) -> UploadedFile {
        UploadedFile {
            name: self.name.clone(),
            uri: self.uri.clone(),
            mime_type: self.mime_type.clone(),
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
struct CacheFile {
    #[serde(default)]
    files: Vec<Entry>,
}

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// SHA-256 of a file's bytes, hex.
pub fn fingerprint(path: &str) -> Result<String, RemoteError> {
    let mut file = File::open(path).map_err(|e| RemoteError::io(format!("{path}: {e}")))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| RemoteError::io(format!("{path}: {e}")))?;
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

pub(crate) fn valid_fingerprint(fp: &str) -> bool {
    fp.len() == 64 && fp.chars().all(|c| c.is_ascii_hexdigit())
}

fn valid_name(name: &str) -> bool {
    name.strip_prefix("files/").is_some_and(|id| {
        !id.is_empty()
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    })
}

pub struct FileCache {
    path: PathBuf,
    lock: Mutex<()>,
}

impl FileCache {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn default_path() -> Option<PathBuf> {
        super::stt_root().map(|d| d.join("gemini-files.json"))
    }

    fn read(&self) -> CacheFile {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn write(&self, file: &CacheFile) {
        if let Some(dir) = self.path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let Ok(json) = serde_json::to_string_pretty(file) else {
            return;
        };
        let tmp = self.path.with_extension("json.tmp");
        if super::keys::write_private(&tmp, json.as_bytes()).is_ok() {
            let _ = fs::rename(&tmp, &self.path);
        }
    }

    /// Runs `f` on the list and saves it when `f` says it changed.
    fn update<T>(&self, now: u64, f: impl FnOnce(&mut Vec<Entry>) -> T) -> T {
        let _g = self.lock.lock();
        let mut file = self.read();
        let before = file.files.clone();
        // Files the service has already deleted are of no use.
        file.files.retain(|e| {
            now.saturating_sub(e.uploaded_ms) < MAX_AGE_MS && e.uploaded_ms <= now + 60_000
        });
        let out = f(&mut file.files);
        if file.files != before {
            self.write(&file);
        }
        out
    }

    /// The file this key uploaded for this audio, when it is young enough to use.
    pub fn find(&self, key_id: &str, fp: &str, now: u64) -> Option<Entry> {
        self.update(now, |files| {
            files
                .iter()
                .find(|e| e.key_id == key_id && e.fingerprint == fp)
                .cloned()
        })
    }

    /// Keeps a new upload. Returns the entries pushed out (same audio and key, or over the
    /// limits), whose files should be deleted.
    pub fn remember(&self, entry: Entry, now: u64) -> Vec<Entry> {
        self.update(now, |files| {
            let mut out: Vec<Entry> = Vec::new();
            files.retain(|e| {
                let same = e.key_id == entry.key_id && e.fingerprint == entry.fingerprint;
                if same && e.name != entry.name {
                    out.push(e.clone());
                }
                !same
            });
            let key = entry.key_id.clone();
            files.push(entry);
            // Oldest first, so the limits drop the oldest.
            files.sort_by_key(|e| e.uploaded_ms);
            loop {
                let mine: Vec<&Entry> = files.iter().filter(|e| e.key_id == key).collect();
                let bytes: u64 = mine.iter().map(|e| e.size).sum();
                if mine.len() <= 1 || (mine.len() <= MAX_PER_KEY && bytes <= MAX_BYTES_PER_KEY) {
                    break;
                }
                let oldest = mine[0].name.clone();
                if let Some(i) = files
                    .iter()
                    .position(|e| e.key_id == key && e.name == oldest)
                {
                    out.push(files.remove(i));
                }
            }
            out
        })
    }

    /// Drops one entry (the file is gone on the service).
    pub fn forget(&self, key_id: &str, name: &str, now: u64) {
        self.update(now, |files| {
            files.retain(|e| !(e.key_id == key_id && e.name == name))
        });
    }

    /// Takes every copy of this audio, of every key, out of the list.
    pub fn take_audio(&self, fp: &str, now: u64) -> Vec<Entry> {
        self.update(now, |files| {
            let (gone, keep) = files.drain(..).partition(|e| e.fingerprint == fp);
            *files = keep;
            gone
        })
    }

    /// Takes every file of a key out of the list (the key is being removed).
    pub fn take_key(&self, key_id: &str, now: u64) -> Vec<Entry> {
        self.update(now, |files| {
            let (gone, keep) = files.drain(..).partition(|e| e.key_id == key_id);
            *files = keep;
            gone
        })
    }
}

/// Whether a kept file can still be used: asks the service. `Ok(None)` when the file is gone
/// (deleted, expired, failed, or the key no longer reaches it).
pub fn check(
    key: &str,
    entry: &Entry,
    cancel: &AtomicBool,
) -> Result<Option<UploadedFile>, RemoteError> {
    if !valid_name(&entry.name) {
        return Ok(None);
    }
    let r = remote::gemini_request(key, "GET", &format!("v1beta/{}", entry.name), None, 30)?;
    if matches!(r.status, 400 | 403 | 404) {
        return Ok(None);
    }
    if !(200..300).contains(&r.status) {
        return Err(RemoteError::http(r));
    }
    let v: serde_json::Value = serde_json::from_str(&r.body).unwrap_or_default();
    let state = v["state"].as_str().unwrap_or("ACTIVE").to_string();
    if state == "FAILED" {
        return Ok(None);
    }
    let mut file = entry.file();
    if let Some(u) = v["uri"].as_str() {
        file.uri = u.to_string();
    }
    if let Some(m) = v["mimeType"].as_str() {
        file.mime_type = m.to_string();
    }
    match remote::wait_until_active(key, &mut file, state, cancel) {
        Ok(()) => Ok(Some(file)),
        Err(e) if e.kind == "invalid" => Ok(None),
        Err(e) => Err(e),
    }
}

/// Deletes files on the service in the background, each with its own key. Failures are
/// ignored: the service deletes every file after 48 hours anyway.
pub fn delete_later(jobs: Vec<(String, String)>) {
    let jobs: Vec<(String, String)> = jobs.into_iter().filter(|(_, n)| valid_name(n)).collect();
    if jobs.is_empty() {
        return;
    }
    std::thread::spawn(move || {
        for (key, name) in jobs {
            let _ = remote::gemini_request(&key, "DELETE", &format!("v1beta/{name}"), None, 30);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::AtomicUsize;

    static N: AtomicUsize = AtomicUsize::new(0);

    fn dir() -> PathBuf {
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let d = std::env::temp_dir().join(format!(
            "agyshell-files-{}-{}-{n}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn entry(key: &str, fp: &str, name: &str, size: u64, at: u64) -> Entry {
        Entry {
            key_id: key.into(),
            fingerprint: fp.into(),
            name: name.into(),
            uri: format!("https://generativelanguage.googleapis.com/v1beta/{name}"),
            mime_type: "audio/mpeg".into(),
            size,
            uploaded_ms: at,
        }
    }

    #[test]
    fn fingerprint_is_sha256_of_the_bytes() {
        let d = dir();
        let p = d.join("a.mp3");
        File::create(&p).unwrap().write_all(b"abc").unwrap();
        let fp = fingerprint(p.to_str().unwrap()).unwrap();
        assert_eq!(
            fp,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(valid_fingerprint(&fp));
        assert!(!valid_fingerprint("xyz"));
        assert_eq!(
            fingerprint(d.join("missing").to_str().unwrap())
                .unwrap_err()
                .kind,
            "io"
        );
    }

    #[test]
    fn found_per_key_and_kept_across_instances() {
        let d = dir();
        let path = d.join("gemini-files.json");
        let now = 1_000_000_000;
        let cache = FileCache::new(path.clone());
        assert!(
            cache
                .remember(entry("k1", "aa", "files/one", 10, now), now)
                .is_empty()
        );
        let again = FileCache::new(path);
        assert_eq!(
            again.find("k1", "aa", now + 1000).unwrap().name,
            "files/one"
        );
        // Another key never uses this key's file.
        assert!(again.find("k2", "aa", now).is_none());
        assert!(again.find("k1", "bb", now).is_none());
    }

    #[test]
    fn old_entries_are_dropped() {
        let cache = FileCache::new(dir().join("c.json"));
        let now = 1_000_000_000;
        cache.remember(entry("k1", "aa", "files/one", 10, now), now);
        assert!(cache.find("k1", "aa", now + MAX_AGE_MS - 1).is_some());
        assert!(cache.find("k1", "aa", now + MAX_AGE_MS).is_none());
        // Dropped for good, not just hidden.
        assert!(cache.find("k1", "aa", now).is_none());
    }

    #[test]
    fn a_new_upload_of_the_same_audio_replaces_the_old() {
        let cache = FileCache::new(dir().join("c.json"));
        let now = 1_000_000_000;
        cache.remember(entry("k1", "aa", "files/one", 10, now), now);
        let out = cache.remember(entry("k1", "aa", "files/two", 10, now + 5), now + 5);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].name, "files/one");
        assert_eq!(cache.find("k1", "aa", now + 6).unwrap().name, "files/two");
    }

    #[test]
    fn limits_push_out_the_oldest_of_that_key() {
        let cache = FileCache::new(dir().join("c.json"));
        let now = 1_000_000_000;
        cache.remember(entry("other", "zz", "files/other", 1, now), now);
        for i in 0..MAX_PER_KEY {
            let out = cache.remember(
                entry(
                    "k1",
                    &format!("f{i}"),
                    &format!("files/n{i}"),
                    1,
                    now + i as u64,
                ),
                now + i as u64,
            );
            assert!(out.is_empty());
        }
        let t = now + 100;
        let out = cache.remember(entry("k1", "new", "files/new", 1, t), t);
        assert_eq!(
            out.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(),
            vec!["files/n0"]
        );
        // A huge file pushes out older ones by size, but is kept itself.
        let out = cache.remember(
            entry("k1", "big", "files/big", MAX_BYTES_PER_KEY, t + 1),
            t + 1,
        );
        assert_eq!(out.len(), MAX_PER_KEY);
        assert!(cache.find("k1", "big", t + 2).is_some());
        assert!(cache.find("other", "zz", t + 2).is_some());
    }

    #[test]
    fn take_audio_and_take_key() {
        let cache = FileCache::new(dir().join("c.json"));
        let now = 1_000_000_000;
        cache.remember(entry("k1", "aa", "files/a1", 1, now), now);
        cache.remember(entry("k2", "aa", "files/a2", 1, now), now);
        cache.remember(entry("k1", "bb", "files/b1", 1, now), now);
        let gone = cache.take_audio("aa", now);
        assert_eq!(gone.len(), 2);
        assert!(cache.find("k2", "aa", now).is_none());
        let gone = cache.take_key("k1", now);
        assert_eq!(
            gone.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(),
            vec!["files/b1"]
        );
        cache.remember(entry("k3", "cc", "files/c", 1, now), now);
        cache.forget("k3", "files/c", now);
        assert!(cache.find("k3", "cc", now).is_none());
    }

    #[test]
    fn only_plain_file_names_are_used() {
        assert!(valid_name("files/abc-1_2"));
        assert!(!valid_name("files/"));
        assert!(!valid_name("files/../models"));
        assert!(!valid_name("models/x"));
    }
}
