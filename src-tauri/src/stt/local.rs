//! The local speech-to-text engine: CrispASR (C++/ggml, no Python) and its models, downloaded
//! into `~/.agyshell/stt/` when the user asks and removed the same way. The engine comes in a
//! CPU build and GPU builds (Vulkan for any vendor, CUDA for NVIDIA, Metal on Apple); every
//! GPU build can still run on the CPU.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::State;
use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::install::{self, FailCode, InstallEvent, InstallFailure};

use super::SttState;

pub const ENGINE_VERSION: &str = "0.8.59";
const ENGINE_BASE: &str = "https://github.com/CrispStrobe/crispasr/releases/download";

#[derive(Debug, Clone, Copy)]
struct EngineDef {
    id: &'static str,
    /// `cpu`, `vulkan`, `cuda` or `metal`.
    gpu: &'static str,
    asset: &'static str,
    size: u64,
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const ENGINES: &[EngineDef] = &[
    EngineDef { id: "cpu", gpu: "cpu", asset: "crispasr-linux-x86_64.tar.gz", size: 45_854_143 },
    EngineDef { id: "vulkan", gpu: "vulkan", asset: "crispasr-linux-x86_64-vulkan.tar.gz", size: 73_219_795 },
    EngineDef { id: "cuda", gpu: "cuda", asset: "crispasr-linux-x86_64-cuda.tar.gz", size: 277_400_791 },
];
#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const ENGINES: &[EngineDef] = &[
    EngineDef { id: "cpu", gpu: "cpu", asset: "crispasr-windows-x86_64-cpu.zip", size: 9_998_643 },
    EngineDef { id: "vulkan", gpu: "vulkan", asset: "crispasr-windows-x86_64-vulkan.zip", size: 38_182_166 },
    EngineDef { id: "cuda", gpu: "cuda", asset: "crispasr-windows-x86_64-cuda.zip", size: 839_084_353 },
];
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const ENGINES: &[EngineDef] = &[EngineDef {
    id: "metal",
    gpu: "metal",
    asset: "crispasr-macos-arm64.tar.gz",
    size: 19_361_740,
}];
#[cfg(not(any(
    all(target_os = "linux", target_arch = "x86_64"),
    all(target_os = "windows", target_arch = "x86_64"),
    all(target_os = "macos", target_arch = "aarch64")
)))]
const ENGINES: &[EngineDef] = &[];

/// The 14 languages Cohere Transcribe 2 knows (no Persian).
const COHERE_LANGS: &[&str] = &[
    "ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh",
];

#[derive(Debug, Clone, Copy)]
struct ModelDef {
    id: &'static str,
    /// `cohere` (backend `cohere_v2`) or `whisper`.
    family: &'static str,
    repo: &'static str,
    file: &'static str,
    size: u64,
    recommended: bool,
}

const MB: u64 = 1_000_000;
const MODELS: &[ModelDef] = &[
    ModelDef {
        id: "cohere2-nano-q8",
        family: "cohere",
        repo: "cstr/cohere-transcribe-2.0-nano-GGUF",
        file: "cohere-transcribe-2-nano-q8_0.gguf",
        size: 504 * MB,
        recommended: true,
    },
    ModelDef {
        id: "cohere2-nano-q4",
        family: "cohere",
        repo: "cstr/cohere-transcribe-2.0-nano-GGUF",
        file: "cohere-transcribe-2-nano-q4_k.gguf",
        size: 284 * MB,
        recommended: false,
    },
    ModelDef {
        id: "cohere2-q4",
        family: "cohere",
        repo: "cstr/cohere-transcribe-2.0-GGUF",
        file: "cohere-transcribe-2-q4_k.gguf",
        size: 1_250 * MB,
        recommended: false,
    },
    ModelDef {
        id: "cohere2-q8",
        family: "cohere",
        repo: "cstr/cohere-transcribe-2.0-GGUF",
        file: "cohere-transcribe-2-q8_0.gguf",
        size: 2_300 * MB,
        recommended: false,
    },
    ModelDef {
        id: "whisper-turbo-q5",
        family: "whisper",
        repo: "ggerganov/whisper.cpp",
        file: "ggml-large-v3-turbo-q5_0.bin",
        size: 574 * MB,
        recommended: false,
    },
    ModelDef {
        id: "whisper-large-v3-q5",
        family: "whisper",
        repo: "ggerganov/whisper.cpp",
        file: "ggml-large-v3-q5_0.bin",
        size: 1_080 * MB,
        recommended: false,
    },
];

fn engine_def(id: &str) -> Option<EngineDef> {
    ENGINES.iter().copied().find(|e| e.id == id)
}

fn model_def(id: &str) -> Option<ModelDef> {
    MODELS.iter().copied().find(|m| m.id == id)
}

fn engines_dir() -> Option<PathBuf> {
    super::stt_root().map(|r| r.join("engines"))
}
fn models_dir() -> Option<PathBuf> {
    super::stt_root().map(|r| r.join("models"))
}
fn downloads_dir() -> Option<PathBuf> {
    super::stt_root().map(|r| r.join("downloads"))
}

fn binary_name() -> &'static str {
    if cfg!(windows) { "crispasr.exe" } else { "crispasr" }
}

/// Finds the engine binary anywhere under `dir` (the archives keep a top folder).
fn find_binary(dir: &Path, depth: u32) -> Option<PathBuf> {
    let direct = dir.join(binary_name());
    if direct.is_file() {
        return Some(direct);
    }
    if depth == 0 {
        return None;
    }
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let p = entry.path();
        if p.is_dir()
            && let Some(found) = find_binary(&p, depth - 1)
        {
            return Some(found);
        }
    }
    None
}

fn engine_binary(id: &str) -> Option<PathBuf> {
    find_binary(&engines_dir()?.join(id), 3)
}

fn model_path(m: &ModelDef) -> Option<PathBuf> {
    models_dir().map(|d| d.join(m.file))
}

fn dir_size(p: &Path) -> u64 {
    match fs::symlink_metadata(p) {
        Ok(m) if m.is_dir() => fs::read_dir(p)
            .map(|rd| rd.flatten().map(|e| dir_size(&e.path())).sum())
            .unwrap_or(0),
        Ok(m) => m.len(),
        Err(_) => 0,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub id: String,
    pub gpu: String,
    pub size_bytes: u64,
    pub installed: bool,
    pub disk_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub family: String,
    pub file: String,
    pub size_bytes: u64,
    pub installed: bool,
    pub recommended: bool,
    /// Language codes, or empty for "about 100 languages" (Whisper).
    pub languages: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub supported: bool,
    pub version: String,
    pub engines: Vec<EngineInfo>,
    pub models: Vec<ModelInfo>,
    /// An NVIDIA driver tool is on PATH, so the CUDA build is likely to work.
    pub has_nvidia: bool,
    pub folder: String,
}

#[tauri::command]
pub fn local_stt_catalog() -> Catalog {
    let engines = ENGINES
        .iter()
        .map(|e| {
            let dir = engines_dir().map(|d| d.join(e.id));
            EngineInfo {
                id: e.id.into(),
                gpu: e.gpu.into(),
                size_bytes: e.size,
                installed: engine_binary(e.id).is_some(),
                disk_bytes: dir.as_deref().map(dir_size).unwrap_or(0),
            }
        })
        .collect();
    let models = MODELS
        .iter()
        .map(|m| ModelInfo {
            id: m.id.into(),
            family: m.family.into(),
            file: m.file.into(),
            size_bytes: m.size,
            installed: model_path(m).is_some_and(|p| p.is_file()),
            recommended: m.recommended,
            languages: if m.family == "cohere" {
                COHERE_LANGS.iter().map(|s| s.to_string()).collect()
            } else {
                Vec::new()
            },
        })
        .collect();
    Catalog {
        supported: !ENGINES.is_empty(),
        version: ENGINE_VERSION.into(),
        engines,
        models,
        has_nvidia: which::which("nvidia-smi").is_ok(),
        folder: super::stt_root()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}

fn extract(archive: &Path, into: &Path) -> Result<(), InstallFailure> {
    let fail = |e: String| InstallFailure::new(FailCode::Extract, e);
    let name = archive.to_string_lossy().to_ascii_lowercase();
    if name.ends_with(".zip") {
        let f = fs::File::open(archive).map_err(|e| fail(e.to_string()))?;
        let mut z = zip::ZipArchive::new(f).map_err(|e| fail(e.to_string()))?;
        z.extract(into).map_err(|e| fail(e.to_string()))?;
    } else {
        let f = fs::File::open(archive).map_err(|e| fail(e.to_string()))?;
        let mut a = tar::Archive::new(flate2::read::GzDecoder::new(f));
        a.set_overwrite(true);
        a.unpack(into).map_err(|e| fail(e.to_string()))?;
    }
    Ok(())
}

/// Downloads one engine build or model and puts it in place.
fn download_item(kind: &str, id: &str, emit: install::Emit, cancel: &AtomicBool) -> Result<(), InstallFailure> {
    let downloads = downloads_dir().ok_or_else(|| InstallFailure::new(FailCode::Write, "no home folder"))?;
    fs::create_dir_all(&downloads).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
    let agent = install::agent();
    match kind {
        "engine" => {
            let def = engine_def(id).ok_or_else(|| InstallFailure::new(FailCode::Unsupported, format!("unknown engine {id}")))?;
            let url = format!("{ENGINE_BASE}/v{ENGINE_VERSION}/{}", def.asset);
            let part = downloads.join(format!("{}.part", def.asset));
            emit(InstallEvent::Stage { stage: install::InstallStage::Download });
            install::download_with_retries(&agent, &url, &part, emit, cancel)?;
            install::check_cancel(cancel)?;
            emit(InstallEvent::Stage { stage: install::InstallStage::Extract });
            let root = engines_dir().ok_or_else(|| InstallFailure::new(FailCode::Write, "no home folder"))?;
            let staging = root.join(format!(".staging-{id}"));
            let _ = fs::remove_dir_all(&staging);
            fs::create_dir_all(&staging).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
            let archive = downloads.join(def.asset);
            fs::rename(&part, &archive).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
            let res = extract(&archive, &staging);
            let _ = fs::remove_file(&archive);
            res?;
            let bin = find_binary(&staging, 3)
                .ok_or_else(|| InstallFailure::new(FailCode::Extract, "the archive has no crispasr binary"))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&bin, fs::Permissions::from_mode(0o755));
            }
            let _ = bin;
            let target = root.join(id);
            let _ = fs::remove_dir_all(&target);
            fs::rename(&staging, &target).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
        }
        "model" => {
            let def = model_def(id).ok_or_else(|| InstallFailure::new(FailCode::Unsupported, format!("unknown model {id}")))?;
            let url = format!("https://huggingface.co/{}/resolve/main/{}", def.repo, def.file);
            let part = downloads.join(format!("{}.part", def.file));
            emit(InstallEvent::Stage { stage: install::InstallStage::Download });
            install::download_with_retries(&agent, &url, &part, emit, cancel)?;
            install::check_cancel(cancel)?;
            let size = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
            // A login or error page is a few KB; a real model is hundreds of MB.
            if size < 10 * MB {
                let _ = fs::remove_file(&part);
                return Err(InstallFailure::new(FailCode::Http, format!("download too small ({size} bytes)")).with_host(&url));
            }
            let dir = models_dir().ok_or_else(|| InstallFailure::new(FailCode::Write, "no home folder"))?;
            fs::create_dir_all(&dir).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
            fs::rename(&part, dir.join(def.file)).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
        }
        _ => return Err(InstallFailure::new(FailCode::Other, format!("unknown kind {kind}"))),
    }
    Ok(())
}

#[tauri::command]
pub async fn local_stt_download(
    state: State<'_, SttState>,
    kind: String,
    id: String,
    on_event: Channel<InstallEvent>,
) -> Result<(), InstallFailure> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut g = state.download.lock().map_err(|e| InstallFailure::new(FailCode::Other, e.to_string()))?;
        if g.as_ref().is_some_and(|f| !f.load(Ordering::SeqCst)) {
            return Err(InstallFailure::new(FailCode::Other, "busy"));
        }
        *g = Some(cancel.clone());
    }
    let worker_cancel = cancel.clone();
    let mut task = tauri::async_runtime::spawn_blocking(move || {
        let emit = move |ev: InstallEvent| {
            let _ = on_event.send(ev);
        };
        download_item(&kind, &id, &emit, &worker_cancel)
    });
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
    if let Ok(mut g) = state.download.lock()
        && g.as_ref().is_some_and(|c| Arc::ptr_eq(c, &cancel))
    {
        *g = None;
    }
    result
}

#[tauri::command]
pub fn local_stt_download_cancel(state: State<'_, SttState>) {
    if let Ok(g) = state.download.lock()
        && let Some(f) = g.as_ref()
    {
        f.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn local_stt_remove(kind: String, id: String) -> Result<(), String> {
    match kind.as_str() {
        "engine" => {
            engine_def(&id).ok_or("unknown engine")?;
            let dir = engines_dir().ok_or("no home folder")?.join(&id);
            if dir.exists() {
                fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
            }
        }
        "model" => {
            let def = model_def(&id).ok_or("unknown model")?;
            if let Some(p) = model_path(&def)
                && p.exists()
            {
                fs::remove_file(&p).map_err(|e| e.to_string())?;
            }
            if let Some(d) = downloads_dir() {
                let _ = fs::remove_file(d.join(format!("{}.part", def.file)));
            }
        }
        _ => return Err("unknown kind".into()),
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum LocalEvent {
    Progress { percent: u32 },
    Log { line: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalResult {
    pub text: String,
    pub elapsed_ms: u64,
}

/// `crispasr: progress =  42% (3/7 slices)` → 42
pub(crate) fn parse_progress(line: &str) -> Option<u32> {
    let rest = line.split("progress =").nth(1)?;
    let num: String = rest.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
    num.parse().ok().filter(|p| *p <= 100)
}

pub(crate) fn language_arg(family: &str, language: Option<&str>) -> String {
    let lang = language.unwrap_or("auto").trim().to_ascii_lowercase();
    if lang.is_empty() || lang == "auto" || !lang.chars().all(|c| c.is_ascii_alphabetic()) || lang.len() > 3 {
        return "auto".into();
    }
    if family == "cohere" && !COHERE_LANGS.contains(&lang.as_str()) {
        return "auto".into();
    }
    lang
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn build_args(
    family: &str,
    model: &Path,
    audio: &Path,
    out_base: &Path,
    language: Option<&str>,
    device: &str,
    gpu: &str,
    threads: Option<u32>,
) -> Vec<String> {
    let mut a: Vec<String> = vec![
        "--backend".into(),
        if family == "cohere" { "cohere_v2" } else { "whisper" }.into(),
        "-m".into(),
        model.to_string_lossy().into(),
        "-f".into(),
        audio.to_string_lossy().into(),
        "-l".into(),
        language_arg(family, language),
        "-otxt".into(),
        "-of".into(),
        out_base.to_string_lossy().into(),
        "-nt".into(),
        "-pp".into(),
    ];
    match device {
        "cpu" => a.push("--no-gpu".into()),
        "gpu" if gpu != "cpu" => {
            a.push("--gpu-backend".into());
            a.push(gpu.into());
        }
        _ => {}
    }
    if let Some(t) = threads.filter(|t| *t > 0 && *t <= 256) {
        a.push("-t".into());
        a.push(t.to_string());
    }
    a
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn local_stt_run(
    state: State<'_, SttState>,
    run_id: String,
    engine: String,
    model: String,
    path: String,
    language: Option<String>,
    device: String,
    threads: Option<u32>,
    on_event: Channel<LocalEvent>,
) -> Result<LocalResult, String> {
    let def = engine_def(&engine).ok_or("engine_unknown")?;
    let bin = engine_binary(&engine).ok_or("engine_missing")?;
    let mdef = model_def(&model).ok_or("model_unknown")?;
    let mpath = model_path(&mdef).filter(|p| p.is_file()).ok_or("model_missing")?;
    let audio = PathBuf::from(&path);
    if !audio.is_file() {
        return Err(format!("audio_missing: {path}"));
    }
    let tmp = super::tmp_dir().ok_or("no home folder")?;
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let safe_id: String = run_id.chars().filter(|c| c.is_ascii_alphanumeric()).take(40).collect();
    let out_base = tmp.join(format!("local-{safe_id}"));
    let out_txt = out_base.with_extension("txt");
    let _ = fs::remove_file(&out_txt);

    let args = build_args(mdef.family, &mpath, &audio, &out_base, language.as_deref(), &device, def.gpu, threads);
    let dir = bin.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut cmd = tokio::process::Command::new(&bin);
    cmd.args(&args)
        .current_dir(&dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "linux")]
    {
        let mut lp = dir.as_os_str().to_owned();
        if let Some(old) = std::env::var_os("LD_LIBRARY_PATH").filter(|v| !v.is_empty()) {
            lp.push(":");
            lp.push(old);
        }
        cmd.env("LD_LIBRARY_PATH", lp);
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000);
    }
    let started = std::time::Instant::now();
    let mut child = cmd.spawn().map_err(|e| format!("engine_start_failed: {e}"))?;

    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut g) = state.runs.lock() {
        g.push((run_id.clone(), cancel.clone()));
    }

    let stderr = child.stderr.take();
    let stdout = child.stdout.take();
    let ev = on_event.clone();
    let err_task = tokio::spawn(async move {
        let mut tail: Vec<String> = Vec::new();
        if let Some(s) = stderr {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(p) = parse_progress(&line) {
                    let _ = ev.send(LocalEvent::Progress { percent: p });
                    continue;
                }
                let line = line.trim().to_string();
                if line.is_empty() {
                    continue;
                }
                let _ = ev.send(LocalEvent::Log { line: line.clone() });
                tail.push(line);
                if tail.len() > 30 {
                    tail.remove(0);
                }
            }
        }
        tail
    });
    let out_task = tokio::spawn(async move {
        let mut buf = String::new();
        if let Some(s) = stdout {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                buf.push_str(&line);
                buf.push('\n');
            }
        }
        buf
    });

    let status = loop {
        tokio::select! {
            st = child.wait() => break Some(st),
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if cancel.load(Ordering::SeqCst) {
                    let _ = child.kill().await;
                    break None;
                }
            }
        }
    };
    if let Ok(mut g) = state.runs.lock() {
        g.retain(|(id, _)| id != &run_id);
    }
    let tail = err_task.await.unwrap_or_default();
    let stdout_text = out_task.await.unwrap_or_default();
    let Some(status) = status else {
        let _ = fs::remove_file(&out_txt);
        return Err("cancelled".into());
    };
    let status = status.map_err(|e| e.to_string())?;
    let text = fs::read_to_string(&out_txt).ok();
    let _ = fs::remove_file(&out_txt);
    if !status.success() {
        return Err(format!("engine_failed: {}\n{}", status, tail.join("\n")));
    }
    let text = text.unwrap_or(stdout_text);
    Ok(LocalResult {
        text: text.trim().to_string(),
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub fn local_stt_cancel(state: State<'_, SttState>, run_id: String) {
    if let Ok(g) = state.runs.lock() {
        for (id, f) in g.iter() {
            if id == &run_id {
                f.store(true, Ordering::SeqCst);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_lines() {
        assert_eq!(parse_progress("crispasr: progress =  42% (3/7 slices)"), Some(42));
        assert_eq!(parse_progress("whisper_print_progress_callback: progress = 100%"), Some(100));
        assert_eq!(parse_progress("loading model"), None);
    }

    #[test]
    fn cohere_falls_back_to_auto_for_persian() {
        assert_eq!(language_arg("cohere", Some("fa")), "auto");
        assert_eq!(language_arg("cohere", Some("ar")), "ar");
        assert_eq!(language_arg("whisper", Some("fa")), "fa");
        assert_eq!(language_arg("whisper", None), "auto");
        assert_eq!(language_arg("whisper", Some("x; rm")), "auto");
    }

    #[test]
    fn args_for_devices() {
        let a = build_args("cohere", Path::new("/m.gguf"), Path::new("/a.wav"), Path::new("/o"), Some("ar"), "cpu", "vulkan", Some(4));
        assert!(a.windows(2).any(|w| w == ["--backend", "cohere_v2"]));
        assert!(a.contains(&"--no-gpu".to_string()));
        assert!(a.windows(2).any(|w| w == ["-t", "4"]));
        let g = build_args("whisper", Path::new("/m.bin"), Path::new("/a.wav"), Path::new("/o"), Some("fa"), "gpu", "cuda", None);
        assert!(g.windows(2).any(|w| w == ["--gpu-backend", "cuda"]));
        assert!(g.windows(2).any(|w| w == ["-l", "fa"]));
        let c = build_args("whisper", Path::new("/m.bin"), Path::new("/a.wav"), Path::new("/o"), None, "gpu", "cpu", None);
        assert!(!c.iter().any(|s| s == "--gpu-backend" || s == "--no-gpu"));
    }

    #[test]
    fn catalog_has_unique_ids() {
        let mut ids: Vec<&str> = MODELS.iter().map(|m| m.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), MODELS.len());
        assert!(MODELS.iter().filter(|m| m.recommended).count() == 1);
    }
}
