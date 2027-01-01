//! Speech-to-text outside `agy`: Groq Whisper and Google AI Studio over HTTPS with the user's
//! own keys, and local engines (CrispASR, TinyASR) with models that the user downloads and removes
//! from inside the app. Nothing here is bundled with the base build: the engine and models
//! live under `~/.agyshell/stt/` and only appear after the user asks for them.

pub mod audio;
pub mod files;
pub mod keys;
pub mod live;
pub mod live_core;
pub mod local;
pub mod record;
pub mod recordings;
pub mod remote;
pub mod tinyasr;

use std::path::PathBuf;
use std::sync::{Mutex, mpsc};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{Manager, State};

use keys::{KeyList, KeyMeta, KeyStore, Provider};

/// `~/.agyshell/stt`
pub(crate) fn stt_root() -> Option<PathBuf> {
    crate::agy::home_dir().map(|h| h.join(".agyshell").join("stt"))
}

/// Scratch files (converted audio, transcripts); emptied at startup.
pub(crate) fn tmp_dir() -> Option<PathBuf> {
    stt_root().map(|r| r.join("tmp"))
}

pub struct SttState {
    pub(crate) keys: KeyStore,
    /// Audio already uploaded to the Gemini Files API, by key (see `files.rs`).
    pub(crate) files: files::FileCache,
    /// Cancel flag of the running engine/model download.
    pub(crate) download: Mutex<Option<Arc<AtomicBool>>>,
    /// Cancel flags of running local transcriptions, by run id.
    pub(crate) runs: Mutex<Vec<(String, Arc<AtomicBool>)>>,
    /// The microphone recording, when one is running.
    pub(crate) recording: Mutex<Option<record::Recording>>,
    /// The blocks of a recording started for live transcription, until `stt_gemini_live`
    /// takes them.
    pub(crate) live_tap: Mutex<Option<mpsc::Receiver<live_core::Input>>>,
}

impl Default for SttState {
    fn default() -> Self {
        let path = KeyStore::default_path().unwrap_or_else(|| PathBuf::from("stt-keys.json"));
        Self {
            keys: KeyStore::new(path),
            files: files::FileCache::new(
                files::FileCache::default_path().unwrap_or_else(|| PathBuf::from("stt-gemini-files.json")),
            ),
            download: Mutex::new(None),
            runs: Mutex::new(Vec::new()),
            recording: Mutex::new(None),
            live_tap: Mutex::new(None),
        }
    }
}

impl SttState {
    /// Stops every download and local run (called on app exit).
    pub fn cancel_all(&self) {
        if let Ok(g) = self.download.lock()
            && let Some(f) = g.as_ref()
        {
            f.store(true, Ordering::SeqCst);
        }
        if let Ok(g) = self.runs.lock() {
            for (_, f) in g.iter() {
                f.store(true, Ordering::SeqCst);
            }
        }
        // Finish the file so a recording in progress stays playable.
        if let Some(rec) = self.recording.lock().ok().and_then(|mut g| g.take()) {
            let _ = rec.stop();
        }
    }
}

/// Removes leftovers of earlier runs (converted audio, transcripts, half downloads stay).
pub fn cleanup_tmp() {
    if let Some(dir) = tmp_dir() {
        let _ = std::fs::remove_dir_all(&dir);
    }
}

// ---- keys ------------------------------------------------------------------------------------

#[tauri::command]
pub fn stt_keys_list(state: State<'_, SttState>) -> KeyList {
    state.keys.list()
}

#[tauri::command]
pub fn stt_key_add(
    state: State<'_, SttState>,
    provider: Provider,
    label: String,
    key: String,
) -> Result<KeyMeta, String> {
    state.keys.add(provider, &label, &key)
}

#[tauri::command]
pub fn stt_key_remove(state: State<'_, SttState>, provider: Provider, id: String) -> Result<(), String> {
    // The key's uploads can only be deleted while its secret is still known.
    if provider == Provider::Gemini
        && let Ok(secret) = state.keys.secret(Provider::Gemini, &id)
    {
        let gone = state.files.take_key(&id, files::now_ms());
        files::delete_later(gone.into_iter().map(|e| (secret.clone(), e.name)).collect());
    }
    state.keys.remove(provider, &id)
}

#[tauri::command]
pub fn stt_key_rename(
    state: State<'_, SttState>,
    provider: Provider,
    id: String,
    label: String,
) -> Result<(), String> {
    state.keys.rename(provider, &id, &label)
}

#[tauri::command]
pub fn stt_key_reorder(
    state: State<'_, SttState>,
    provider: Provider,
    ids: Vec<String>,
) -> Result<(), String> {
    state.keys.reorder(provider, &ids)
}

// ---- audio -----------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Target {
    Gemini,
    Groq,
    Cohere,
    Local,
}

#[tauri::command]
pub async fn stt_prepare_audio(path: String, target: Target) -> Result<audio::Prepared, String> {
    tauri::async_runtime::spawn_blocking(move || audio::prepare(std::path::Path::new(&path), target))
        .await
        .map_err(|e| e.to_string())?
}

/// Deletes the temporary files a [`stt_prepare_audio`] call made (only inside the tmp folder).
#[tauri::command]
pub fn stt_release_audio(paths: Vec<String>) {
    let Some(tmp) = tmp_dir() else { return };
    let Ok(tmp) = tmp.canonicalize() else { return };
    for p in paths {
        if let Ok(c) = std::path::Path::new(&p).canonicalize()
            && c.starts_with(&tmp)
        {
            let _ = std::fs::remove_file(c);
        }
    }
}

// ---- remote ----------------------------------------------------------------------------------

/// Registers a cancel flag under `id`, so `local_stt_cancel(id)` can stop the work.
fn register_cancel(state: &SttState, id: &Option<String>) -> Arc<AtomicBool> {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(id) = id
        && let Ok(mut g) = state.runs.lock()
    {
        g.push((id.clone(), cancel.clone()));
    }
    cancel
}

fn unregister_cancel(state: &SttState, id: &Option<String>) {
    if let Some(id) = id
        && let Ok(mut g) = state.runs.lock()
    {
        g.retain(|(run, _)| run != id);
    }
}

#[tauri::command]
/// Uploads an audio file for Gemini. With `upload_id`, `local_stt_cancel(upload_id)` stops it,
/// also in the middle of sending the file. With `fingerprint` (from
/// [`stt_gemini_cached_file`]), the upload is kept so a later run with this key can use it
/// again instead of uploading once more. `on_progress` follows the sending.
#[allow(clippy::too_many_arguments)]
pub async fn stt_gemini_upload(
    state: State<'_, SttState>,
    key_id: String,
    path: String,
    mime: String,
    upload_id: Option<String>,
    fingerprint: Option<String>,
    on_progress: Channel<remote::UploadProgress>,
) -> Result<remote::UploadedFile, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Gemini, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    let cancel = register_cancel(&state, &upload_id);
    let flag = cancel.clone();
    let file_path = path.clone();
    let secret = key.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        remote::gemini_upload(&secret, &file_path, &mime, &flag, &|p| {
            let _ = on_progress.send(p);
        })
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()));
    unregister_cancel(&state, &upload_id);
    let file = result??;
    if let Some(fp) = fingerprint.filter(|f| files::valid_fingerprint(f)) {
        let now = files::now_ms();
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let out = state.files.remember(
            files::Entry {
                key_id,
                fingerprint: fp.to_ascii_lowercase(),
                name: file.name.clone(),
                uri: file.uri.clone(),
                mime_type: file.mime_type.clone(),
                size,
                uploaded_ms: now,
            },
            now,
        );
        files::delete_later(out.into_iter().map(|e| (key.clone(), e.name)).collect());
    }
    Ok(file)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedFile {
    /// SHA-256 of the audio: pass it to `stt_gemini_upload` and `stt_gemini_release_audio`.
    pub fingerprint: String,
    /// The file this key already uploaded for this audio, checked with the service; `None`
    /// when it has to be uploaded.
    pub file: Option<remote::UploadedFile>,
}

#[tauri::command]
/// Finds the file this key already uploaded for this audio, so a retry need not upload it
/// again. Without `fingerprint` the audio is read once to compute it. A file the service no
/// longer has is forgotten and `file` is `None`.
pub async fn stt_gemini_cached_file(
    state: State<'_, SttState>,
    key_id: String,
    path: String,
    fingerprint: Option<String>,
    upload_id: Option<String>,
) -> Result<CachedFile, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Gemini, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    let fp = match fingerprint.filter(|f| files::valid_fingerprint(f)) {
        Some(f) => f.to_ascii_lowercase(),
        None => tauri::async_runtime::spawn_blocking(move || files::fingerprint(&path))
            .await
            .map_err(|e| remote::RemoteError::invalid(e.to_string()))??,
    };
    let Some(entry) = state.files.find(&key_id, &fp, files::now_ms()) else {
        return Ok(CachedFile { fingerprint: fp, file: None });
    };
    let cancel = register_cancel(&state, &upload_id);
    let flag = cancel.clone();
    let kept = entry.clone();
    let checked = tauri::async_runtime::spawn_blocking(move || files::check(&key, &kept, &flag))
        .await
        .map_err(|e| remote::RemoteError::invalid(e.to_string()));
    unregister_cancel(&state, &upload_id);
    let file = checked??;
    if file.is_none() {
        state.files.forget(&key_id, &entry.name, files::now_ms());
    }
    Ok(CachedFile { fingerprint: fp, file })
}

#[tauri::command]
/// Deletes every uploaded copy of this audio (all keys), after it was transcribed. Runs in the
/// background; the service deletes what is left after 48 hours anyway.
pub fn stt_gemini_release_audio(state: State<'_, SttState>, fingerprint: String) {
    if !files::valid_fingerprint(&fingerprint) {
        return;
    }
    let gone = state.files.take_audio(&fingerprint.to_ascii_lowercase(), files::now_ms());
    let jobs = gone
        .into_iter()
        .filter_map(|e| {
            state
                .keys
                .secret(Provider::Gemini, &e.key_id)
                .ok()
                .map(|k| (k, e.name))
        })
        .collect();
    files::delete_later(jobs);
}

#[tauri::command]
pub async fn stt_gemini_request(
    state: State<'_, SttState>,
    key_id: String,
    method: String,
    path: String,
    body: Option<serde_json::Value>,
    timeout_secs: Option<u64>,
) -> Result<remote::HttpReply, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Gemini, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::gemini_request(&key, &method, &path, body.as_ref(), timeout_secs.unwrap_or(300))
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()))?
}

/// One Gemini answer streamed as it is written: each server-sent event goes to `on_chunk`.
/// `stream_id` can be stopped with `local_stt_cancel`, which sets any run's cancel flag by id.
#[tauri::command]
pub async fn stt_gemini_stream(
    state: State<'_, SttState>,
    key_id: String,
    stream_id: String,
    path: String,
    body: serde_json::Value,
    timeout_secs: Option<u64>,
    on_chunk: Channel<String>,
) -> Result<remote::HttpReply, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Gemini, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut g) = state.runs.lock() {
        g.push((stream_id.clone(), cancel.clone()));
    }
    let flag = cancel.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        remote::gemini_stream(&key, &path, &body, timeout_secs.unwrap_or(300), &flag, |ev| {
            let _ = on_chunk.send(ev.to_string());
        })
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()));
    if let Ok(mut g) = state.runs.lock() {
        g.retain(|(id, _)| id != &stream_id);
    }
    result?
}

/// Transcribes with Gemini Transcribe Live: the audio file at `path`, or, without a path, the
/// recording that `record_start` started with `live` (until it stops). The keys in `key_ids`
/// are tried in order, with retries and a new session before the 10-minute limit (see
/// [`live`] and [`live_core`]). Cancel with `local_stt_cancel(run_id)`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn stt_gemini_live(
    state: State<'_, SttState>,
    key_ids: Vec<String>,
    run_id: String,
    path: Option<String>,
    model: String,
    language_codes: Vec<String>,
    mode: Option<String>,
    pace: Option<f64>,
    // Words to recognise (`customVocabulary`); older callers send none.
    vocabulary: Option<Vec<String>>,
    on_event: Channel<live::LiveEvent>,
) -> Result<live::LiveResult, String> {
    // A recording's blocks are taken first, so that they are let go whatever happens next.
    let path = path.filter(|p| !p.trim().is_empty());
    let stream = match path {
        Some(_) => None,
        None => Some(state.live_tap.lock().map_err(|e| e.to_string())?.take().ok_or("not_recording")?),
    };
    let keys: Vec<live::LiveKey> = key_ids
        .iter()
        .filter_map(|id| {
            state.keys.secret(Provider::Gemini, id).ok().map(|secret| live::LiveKey { id: id.clone(), secret })
        })
        .collect();
    if keys.is_empty() {
        return Err("no_keys".into());
    }
    // Older callers send a style; the live model always writes word for word (`live::LIVE_MODE`).
    let _ = mode;
    let cfg = live::LiveConfig { keys, model, language_codes, vocabulary: vocabulary.unwrap_or_default() };
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut g) = state.runs.lock() {
        g.push((run_id.clone(), cancel.clone()));
    }
    let flag = cancel.clone();
    // The sink is shared with the file feeder's thread.
    let on_event = Mutex::new(on_event);
    let sink: live::Sink = Arc::new(move |ev| {
        if let Ok(ch) = on_event.lock() {
            let _ = ch.send(ev);
        }
    });
    let result = tauri::async_runtime::spawn_blocking(move || match (stream, path) {
        (Some(rx), _) => live::transcribe_stream(cfg, rx, flag, sink),
        (None, Some(path)) => live::transcribe_file(cfg, std::path::Path::new(&path), pace.unwrap_or(1.0), flag, sink),
        (None, None) => Err("not_recording".into()),
    })
    .await
    .map_err(|e| e.to_string());
    if let Ok(mut g) = state.runs.lock() {
        g.retain(|(id, _)| id != &run_id);
    }
    result?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn stt_groq_transcribe(
    state: State<'_, SttState>,
    key_id: String,
    path: String,
    model: String,
    language: Option<String>,
    prompt: Option<String>,
    on_progress: Channel<remote::UploadProgress>,
) -> Result<remote::HttpReply, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Groq, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::groq_transcribe(&key, &path, &model, language.as_deref(), prompt.as_deref(), &|p| {
            let _ = on_progress.send(p);
        })
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()))?
}

#[tauri::command]
pub async fn stt_cohere_transcribe(
    state: State<'_, SttState>,
    key_id: String,
    path: String,
    model: String,
    language: Option<String>,
    on_progress: Channel<remote::UploadProgress>,
) -> Result<remote::HttpReply, remote::RemoteError> {
    let key = state
        .keys
        .secret(Provider::Cohere, &key_id)
        .map_err(remote::RemoteError::invalid)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::cohere_transcribe(&key, &path, &model, language.as_deref(), &|p| {
            let _ = on_progress.send(p);
        })
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()))?
}

/// A small authenticated request to see whether a key works, without spending a transcription.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyCheck {
    pub ok: bool,
    pub status: u16,
    pub body: String,
}

#[tauri::command]
pub async fn stt_key_test(
    state: State<'_, SttState>,
    provider: Provider,
    id: String,
) -> Result<KeyCheck, remote::RemoteError> {
    let key = state
        .keys
        .secret(provider, &id)
        .map_err(remote::RemoteError::invalid)?;
    tauri::async_runtime::spawn_blocking(move || {
        let r = match provider {
            Provider::Gemini => remote::gemini_request(&key, "GET", "v1beta/models?pageSize=1", None, 30)?,
            Provider::Groq => remote::groq_models(&key)?,
            Provider::Cohere => remote::cohere_models(&key)?,
        };
        Ok(KeyCheck {
            ok: (200..300).contains(&r.status),
            status: r.status,
            body: r.body.chars().take(2000).collect(),
        })
    })
    .await
    .map_err(|e| remote::RemoteError::invalid(e.to_string()))?
}

// ---- microphone recording --------------------------------------------------------------------

#[tauri::command]
pub async fn record_devices() -> Result<Vec<record::InputDevice>, String> {
    tauri::async_runtime::spawn_blocking(record::devices)
        .await
        .map_err(|e| e.to_string())?
}

/// The folder recordings go to when the user has not picked one.
fn default_recordings_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .audio_dir()
        .ok()
        .map(|d| recordings::default_dir_in(&d))
        .or_else(|| crate::agy::home_dir().map(|h| h.join(".agyshell").join("recordings")))
}

#[tauri::command]
pub fn record_default_folder(app: tauri::AppHandle) -> Option<String> {
    default_recordings_dir(&app).map(|p| p.to_string_lossy().into_owned())
}

/// Deletes the app's recordings older than `keep_days` days (0: keeps them all) from the
/// recordings folder and says what is left there.
#[tauri::command]
pub async fn record_cleanup(
    app: tauri::AppHandle,
    folder: Option<String>,
    keep_days: u32,
) -> Result<recordings::Usage, String> {
    let dir = match folder.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
        Some(f) => PathBuf::from(f),
        None => default_recordings_dir(&app).ok_or("no folder for recordings")?,
    };
    tauri::async_runtime::spawn_blocking(move || recordings::clean(&dir, keep_days, std::time::SystemTime::now()))
        .await
        .map_err(|e| e.to_string())
}

/// Starts recording from the microphone; the level goes to `on_event` every 100 ms. With
/// `options.live`, the blocks are also kept for `stt_gemini_live` to transcribe as they come.
#[tauri::command]
pub async fn record_start(
    app: tauri::AppHandle,
    state: State<'_, SttState>,
    options: record::RecordOptions,
    on_event: Channel<record::RecEvent>,
) -> Result<record::Started, String> {
    if state.recording.lock().map_err(|e| e.to_string())?.is_some() {
        return Err("busy".into());
    }
    let dir = match options.folder.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
        Some(f) => PathBuf::from(f),
        None => default_recordings_dir(&app).ok_or("no folder for recordings")?,
    };
    let path = record::unique_path(&dir, &record::safe_file_name(&options.name));
    let (tap, tap_rx) = if options.live {
        let (tx, rx) = mpsc::channel::<live_core::Input>();
        (Some(tx), Some(rx))
    } else {
        (None, None)
    };
    let (rec, started) =
        tauri::async_runtime::spawn_blocking(move || record::start(path, &options, on_event, tap))
            .await
            .map_err(|e| e.to_string())??;
    let mut g = state.recording.lock().map_err(|e| e.to_string())?;
    if g.is_some() {
        let _ = rec.stop();
        return Err("busy".into());
    }
    *g = Some(rec);
    if let Ok(mut t) = state.live_tap.lock() {
        *t = tap_rx;
    }
    Ok(started)
}

#[tauri::command]
pub fn record_pause(state: State<'_, SttState>, paused: bool) -> Result<(), String> {
    match state.recording.lock().map_err(|e| e.to_string())?.as_ref() {
        Some(r) => {
            r.set_paused(paused);
            Ok(())
        }
        None => Err("not_recording".into()),
    }
}

/// Blocks of a live recording that no transcription took are let go.
fn drop_unclaimed_tap(state: &SttState) {
    if let Ok(mut t) = state.live_tap.lock() {
        t.take();
    }
}

/// Stops the recording and returns the finished file. A live transcription of it then writes
/// its last words and returns.
#[tauri::command]
pub async fn record_stop(state: State<'_, SttState>) -> Result<record::Summary, String> {
    drop_unclaimed_tap(&state);
    let rec = state
        .recording
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or("not_recording")?;
    tauri::async_runtime::spawn_blocking(move || rec.stop())
        .await
        .map_err(|e| e.to_string())?
}

/// Stops the recording and deletes its file.
#[tauri::command]
pub async fn record_discard(state: State<'_, SttState>) -> Result<(), String> {
    drop_unclaimed_tap(&state);
    let Some(rec) = state.recording.lock().map_err(|e| e.to_string())?.take() else {
        return Ok(());
    };
    let path = rec.path.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || rec.stop()).await;
    let _ = std::fs::remove_file(path);
    Ok(())
}
