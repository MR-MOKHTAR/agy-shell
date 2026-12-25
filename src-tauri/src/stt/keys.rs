//! API keys for the speech-to-text services (Groq, Google AI Studio, Cohere).
//!
//! Keys never reach the webview: they are kept in `~/.agyshell/stt/keys.json` (owner-only on
//! Unix), the frontend only sees an id, a label and the last four characters, and every request
//! that needs a key names it by id so the key is read here and put on the request in Rust.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Groq,
    Gemini,
    Cohere,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredKey {
    id: String,
    label: String,
    key: String,
    added_at: u64,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
struct KeyFile {
    #[serde(default)]
    groq: Vec<StoredKey>,
    #[serde(default)]
    gemini: Vec<StoredKey>,
    #[serde(default)]
    cohere: Vec<StoredKey>,
}

impl KeyFile {
    fn list(&self, p: Provider) -> &Vec<StoredKey> {
        match p {
            Provider::Groq => &self.groq,
            Provider::Gemini => &self.gemini,
            Provider::Cohere => &self.cohere,
        }
    }
    fn list_mut(&mut self, p: Provider) -> &mut Vec<StoredKey> {
        match p {
            Provider::Groq => &mut self.groq,
            Provider::Gemini => &mut self.gemini,
            Provider::Cohere => &mut self.cohere,
        }
    }
}

/// What the frontend may know about a key.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeyMeta {
    pub id: String,
    pub label: String,
    /// The last four characters, e.g. `…a1B2`.
    pub hint: String,
    pub added_at: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct KeyList {
    pub groq: Vec<KeyMeta>,
    pub gemini: Vec<KeyMeta>,
    pub cohere: Vec<KeyMeta>,
}

fn meta(k: &StoredKey) -> KeyMeta {
    let chars: Vec<char> = k.key.chars().collect();
    let tail: String = chars[chars.len().saturating_sub(4)..].iter().collect();
    KeyMeta {
        id: k.id.clone(),
        label: k.label.clone(),
        hint: format!("…{tail}"),
        added_at: k.added_at,
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Accepts only what an API key can look like, so a pasted sentence or a line break never
/// ends up in an HTTP header.
pub(crate) fn validate_key(key: &str) -> Result<String, String> {
    let key = key.trim();
    if key.len() < 16 || key.len() > 512 {
        return Err("invalid_key".into());
    }
    if !key
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err("invalid_key".into());
    }
    Ok(key.to_string())
}

/// Google AI Studio keys start with `AQ.` (since May 2026) or `AIza` (before). Anything else,
/// such as the project id shown beside the key, is refused before it is saved. If Google adds
/// another kind of key, its prefix belongs here.
fn looks_like_gemini_key(key: &str) -> bool {
    key.starts_with("AQ.") || key.starts_with("AIza")
}

pub struct KeyStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl KeyStore {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn default_path() -> Option<PathBuf> {
        super::stt_root().map(|d| d.join("keys.json"))
    }

    fn read(&self) -> KeyFile {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn write(&self, file: &KeyFile) -> Result<(), String> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("json.tmp");
        write_private(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &self.path).map_err(|e| e.to_string())
    }

    pub fn list(&self) -> KeyList {
        let _g = self.lock.lock();
        let f = self.read();
        KeyList {
            groq: f.groq.iter().map(meta).collect(),
            gemini: f.gemini.iter().map(meta).collect(),
            cohere: f.cohere.iter().map(meta).collect(),
        }
    }

    pub fn add(&self, provider: Provider, label: &str, key: &str) -> Result<KeyMeta, String> {
        let key = validate_key(key)?;
        if provider == Provider::Gemini && !looks_like_gemini_key(&key) {
            return Err("not_gemini_key".into());
        }
        let _g = self.lock.lock();
        let mut f = self.read();
        let list = f.list_mut(provider);
        if let Some(existing) = list.iter().find(|k| k.key == key) {
            return Err(format!("duplicate:{}", existing.id));
        }
        // One past the highest number in use: counting the keys would give a new key the name of
        // one that is still listed once an earlier key was removed.
        let n = list
            .iter()
            .filter_map(|k| k.label.strip_prefix('#')?.parse::<usize>().ok())
            .fold(list.len(), usize::max)
            .saturating_add(1);
        let label = label.trim();
        let entry = StoredKey {
            id: format!("{}-{:x}", match provider {
                Provider::Groq => "groq",
                Provider::Gemini => "gem",
                Provider::Cohere => "coh",
            }, now_ms()),
            label: if label.is_empty() {
                format!("#{n}")
            } else {
                label.chars().take(60).collect()
            },
            key,
            added_at: now_ms(),
        };
        let m = meta(&entry);
        list.push(entry);
        self.write(&f)?;
        Ok(m)
    }

    pub fn remove(&self, provider: Provider, id: &str) -> Result<(), String> {
        let _g = self.lock.lock();
        let mut f = self.read();
        f.list_mut(provider).retain(|k| k.id != id);
        self.write(&f)
    }

    pub fn rename(&self, provider: Provider, id: &str, label: &str) -> Result<(), String> {
        let _g = self.lock.lock();
        let mut f = self.read();
        if let Some(k) = f.list_mut(provider).iter_mut().find(|k| k.id == id) {
            k.label = label.trim().chars().take(60).collect();
        }
        self.write(&f)
    }

    /// Moves a key to a new position (its order is the order keys are tried in).
    pub fn reorder(&self, provider: Provider, ids: &[String]) -> Result<(), String> {
        let _g = self.lock.lock();
        let mut f = self.read();
        let list = f.list_mut(provider);
        list.sort_by_key(|k| ids.iter().position(|i| i == &k.id).unwrap_or(usize::MAX));
        self.write(&f)
    }

    /// The secret for one key, for use inside this crate only.
    pub(crate) fn secret(&self, provider: Provider, id: &str) -> Result<String, String> {
        let _g = self.lock.lock();
        self.read()
            .list(provider)
            .iter()
            .find(|k| k.id == id)
            .map(|k| k.key.clone())
            .ok_or_else(|| "unknown_key".to_string())
    }
}

/// Writes a file readable by its owner only (Unix); on Windows the profile folder is private.
pub(crate) fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(path)?;
    file.write_all(bytes)?;
    file.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (KeyStore, PathBuf) {
        // Tests run in parallel, often in the same millisecond: each gets its own folder.
        static NEXT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("agyshell-keys-{}-{}-{n}", std::process::id(), now_ms()));
        fs::create_dir_all(&dir).unwrap();
        (KeyStore::new(dir.join("keys.json")), dir)
    }

    #[test]
    fn add_list_remove_keeps_secret_out_of_meta() {
        let (s, dir) = store();
        let m = s
            .add(Provider::Gemini, "", "AIzaSyTESTKEY_abcdefghijklmn1234")
            .unwrap();
        assert_eq!(m.hint, "…1234");
        assert_eq!(m.label, "#1");
        let listed = s.list();
        assert_eq!(listed.gemini.len(), 1);
        assert!(listed.groq.is_empty());
        assert!(listed.cohere.is_empty());
        let c = s.add(Provider::Cohere, "", "co_TESTKEYabcdefghijklmnop").unwrap();
        assert!(c.id.starts_with("coh-"));
        assert_eq!(s.list().cohere.len(), 1);
        assert_eq!(
            s.secret(Provider::Gemini, &m.id).unwrap(),
            "AIzaSyTESTKEY_abcdefghijklmn1234"
        );
        let json = serde_json::to_string(&listed.gemini).unwrap();
        assert!(!json.contains("AIzaSy"));
        s.remove(Provider::Gemini, &m.id).unwrap();
        assert!(s.list().gemini.is_empty());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_bad_and_duplicate_keys() {
        let (s, dir) = store();
        assert!(s.add(Provider::Groq, "x", "short").is_err());
        assert!(s.add(Provider::Groq, "x", "gsk_has a space in it 1234567").is_err());
        assert!(s.add(Provider::Groq, "x", "gsk_line\nbreak_1234567890").is_err());
        s.add(Provider::Groq, "a", "gsk_abcdefghijklmnopqrstuvwxyz").unwrap();
        let dup = s.add(Provider::Groq, "b", " gsk_abcdefghijklmnopqrstuvwxyz ");
        assert!(dup.unwrap_err().starts_with("duplicate:"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_new_key_never_takes_a_listed_name() {
        let (s, dir) = store();
        let a = s.add(Provider::Gemini, "", "AIzaSyAAAAAAAAAAAAAAAAAAAAAAAA").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(3));
        let b = s.add(Provider::Gemini, "", "AIzaSyBBBBBBBBBBBBBBBBBBBBBBBB").unwrap();
        s.remove(Provider::Gemini, &a.id).unwrap();
        let c = s.add(Provider::Gemini, "", "AIzaSyCCCCCCCCCCCCCCCCCCCCCCCC").unwrap();
        assert_eq!((b.label.as_str(), c.label.as_str()), ("#2", "#3"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn refuses_a_project_id_as_a_gemini_key() {
        let (s, dir) = store();
        for text in ["gen-lang-client-0123456789", "projects-123456789012", "gsk_abcdefghijklmnopqrstuvwxyz"] {
            assert_eq!(s.add(Provider::Gemini, "", text).unwrap_err(), "not_gemini_key");
        }
        assert!(s.list().gemini.is_empty());
        s.add(Provider::Groq, "", "gsk_abcdefghijklmnopqrstuvwxyz").unwrap();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn auth_keys_are_kept_exactly() {
        let (s, dir) = store();
        let key = "AQ.Ab8RN6TEST-KEY_abcdefghijklmnopqrstuvwxyz0123456789";
        let m = s.add(Provider::Gemini, "", &format!(" {key}\r\n")).unwrap();
        assert_eq!(s.secret(Provider::Gemini, &m.id).unwrap(), key);
        // An invisible direction mark is refused, never stored or silently dropped.
        assert!(s.add(Provider::Gemini, "", &format!("\u{200f}{key}")).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn reorder_changes_try_order() {
        let (s, dir) = store();
        let a = s.add(Provider::Gemini, "a", "AIzaSyAAAAAAAAAAAAAAAAAAAAAAAA").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(3));
        let b = s.add(Provider::Gemini, "b", "AIzaSyBBBBBBBBBBBBBBBBBBBBBBBB").unwrap();
        s.reorder(Provider::Gemini, &[b.id.clone(), a.id.clone()]).unwrap();
        let ids: Vec<String> = s.list().gemini.into_iter().map(|k| k.id).collect();
        assert_eq!(ids, vec![b.id, a.id]);
        let _ = fs::remove_dir_all(dir);
    }
}
