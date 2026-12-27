//! The local speech-to-text engine: CrispASR (C++/ggml, no Python) and its models, downloaded
//! into `~/.agyshell/stt/` when the user asks and removed the same way. The engine comes in a
//! CPU build and GPU builds (Vulkan for any vendor, CUDA for NVIDIA, Metal on Apple); every
//! GPU build can still run on the CPU. TinyASR models are listed, downloaded and run from here
//! too, but need no engine download (see `tinyasr.rs`).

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

use super::{SttState, tinyasr};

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
    // Whisper Large v3 Turbo fine-tuned for Persian (CC BY 4.0), the whisper.cpp ggml build (fp16).
    ModelDef {
        id: "whisper-turbo-fa",
        family: "whisper",
        repo: "givia/whisper-large-v3-turbo-persian",
        file: "ggml-persian-v3-turbo.bin",
        size: 1_620 * MB,
        recommended: false,
    },
];

/// Models trained for one language only; the catalog lists just that language for them.
fn single_language(id: &str) -> Option<&'static str> {
    match id {
        "whisper-turbo-fa" => Some("fa"),
        _ => None,
    }
}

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
    /// What the CUDA build needs from this computer, checked before it is downloaded.
    pub cuda: CudaCheck,
    pub folder: String,
}

/// Oldest NVIDIA architecture the CUDA build has kernels for: compute capability 6.0 (Pascal,
/// GTX 10 series). Its `libggml-cuda.so` carries code for sm_60 to sm_120 only, so an older card
/// cannot run it at all.
const CUDA_MIN_COMPUTE_CAP: f32 = 6.0;

/// Libraries the Linux CUDA build loads from the system; they are not in its archive.
#[cfg(target_os = "linux")]
const CUDA_LIBS: &[&str] = &["libcudart.so.12", "libcublas.so.12", "libcublasLt.so.12"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NvidiaGpu {
    pub name: String,
    /// e.g. 6.1; `None` when the driver is too old to report it.
    pub compute_cap: Option<f32>,
    pub memory_mb: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CudaCheck {
    /// Cards that `nvidia-smi` lists.
    pub gpus: Vec<NvidiaGpu>,
    pub min_compute_cap: f32,
    /// CUDA 12 libraries that could not be found; `None` where none are needed from the system
    /// (the Windows build ships its own).
    pub missing_libs: Option<Vec<String>>,
}

fn hidden_command(program: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    cmd.stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Parses `nvidia-smi --format=csv,noheader,nounits` lines of `name, compute_cap, memory.total`
/// (or `name, memory.total` when the driver cannot report the compute capability).
pub(crate) fn parse_nvidia_smi(out: &str, with_cap: bool) -> Vec<NvidiaGpu> {
    out.lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split(',').map(str::trim).collect();
            let name = cols.first().filter(|n| !n.is_empty())?.to_string();
            let (cap, mem) = if with_cap {
                (cols.get(1).and_then(|c| c.parse::<f32>().ok()), cols.get(2))
            } else {
                (None, cols.get(1))
            };
            Some(NvidiaGpu {
                name,
                compute_cap: cap,
                memory_mb: mem.and_then(|m| m.parse::<f32>().ok()).map(|m| m as u32),
            })
        })
        .collect()
}

fn query_nvidia_gpus() -> Vec<NvidiaGpu> {
    let run = |fields: &str| {
        hidden_command("nvidia-smi")
            .arg(format!("--query-gpu={fields}"))
            .arg("--format=csv,noheader,nounits")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
    };
    if let Some(out) = run("name,compute_cap,memory.total") {
        return parse_nvidia_smi(&out, true);
    }
    run("name,memory.total").map(|out| parse_nvidia_smi(&out, false)).unwrap_or_default()
}

/// The card list does not change while the app runs, and `nvidia-smi` can take a moment.
fn nvidia_gpus() -> Vec<NvidiaGpu> {
    static GPUS: std::sync::OnceLock<Vec<NvidiaGpu>> = std::sync::OnceLock::new();
    GPUS.get_or_init(|| if which::which("nvidia-smi").is_ok() { query_nvidia_gpus() } else { Vec::new() })
        .clone()
}

/// Which of [`CUDA_LIBS`] the dynamic loader could not find. Checked on every catalog refresh,
/// so installing the CUDA toolkit shows up without restarting the app.
#[cfg(target_os = "linux")]
fn missing_cuda_libs() -> Vec<String> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(lp) = std::env::var_os("LD_LIBRARY_PATH") {
        dirs.extend(std::env::split_paths(&lp));
    }
    for d in [
        "/usr/local/cuda/lib64",
        "/usr/local/cuda/targets/x86_64-linux/lib",
        "/opt/cuda/lib64",
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib64",
        "/usr/lib",
    ] {
        dirs.push(PathBuf::from(d));
    }
    if let Ok(rd) = fs::read_dir("/usr/local") {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with("cuda-12") {
                dirs.push(e.path().join("lib64"));
            }
        }
    }
    if let Some(dir) = engine_binary("cuda").and_then(|b| b.parent().map(Path::to_path_buf)) {
        dirs.push(dir);
    }
    let ldconfig = ["/sbin/ldconfig", "/usr/sbin/ldconfig", "ldconfig"]
        .iter()
        .find_map(|p| hidden_command(p).arg("-p").output().ok().filter(|o| o.status.success()))
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    CUDA_LIBS
        .iter()
        .filter(|lib| {
            let in_cache = ldconfig.lines().any(|l| l.trim_start().starts_with(&format!("{lib} ")));
            !in_cache && !dirs.iter().any(|d| d.join(lib).exists())
        })
        .map(|s| s.to_string())
        .collect()
}

fn cuda_check() -> CudaCheck {
    let has_cuda_engine = ENGINES.iter().any(|e| e.gpu == "cuda");
    #[cfg(target_os = "linux")]
    let missing_libs = has_cuda_engine.then(missing_cuda_libs);
    #[cfg(not(target_os = "linux"))]
    let missing_libs: Option<Vec<String>> = None;
    CudaCheck {
        gpus: if has_cuda_engine { nvidia_gpus() } else { Vec::new() },
        min_compute_cap: CUDA_MIN_COMPUTE_CAP,
        missing_libs,
    }
}

/// Runs off the main thread: the CUDA check starts `nvidia-smi` and `ldconfig`.
#[tauri::command]
pub async fn local_stt_catalog() -> Result<Catalog, String> {
    tauri::async_runtime::spawn_blocking(build_catalog).await.map_err(|e| e.to_string())
}

fn build_catalog() -> Catalog {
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
            languages: if let Some(lang) = single_language(m.id) {
                vec![lang.to_string()]
            } else if m.family == "cohere" {
                COHERE_LANGS.iter().map(|s| s.to_string()).collect()
            } else {
                Vec::new()
            },
        })
        .chain(tinyasr::PACKS.iter().map(|p| ModelInfo {
            id: p.id.into(),
            family: tinyasr::FAMILY.into(),
            file: p.file_name().into(),
            size_bytes: p.download_size(),
            installed: models_dir().is_some_and(|d| p.installed(&d)),
            recommended: false,
            languages: p.languages.iter().map(|s| s.to_string()).collect(),
        }))
        .collect();
    Catalog {
        supported: !ENGINES.is_empty(),
        version: ENGINE_VERSION.into(),
        engines,
        models,
        has_nvidia: which::which("nvidia-smi").is_ok(),
        cuda: cuda_check(),
        folder: super::stt_root()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}

/// Reports how much of the archive has been read while it is unpacked, and stops on cancel.
struct ExtractProgress<'a> {
    emit: install::Emit<'a>,
    cancel: &'a AtomicBool,
    total: u64,
    done: u64,
    last: std::time::Instant,
}

impl ExtractProgress<'_> {
    fn add(&mut self, n: u64) -> std::io::Result<()> {
        if self.cancel.load(Ordering::SeqCst) {
            return Err(std::io::Error::other("cancelled"));
        }
        self.done = (self.done + n).min(self.total);
        if self.last.elapsed() >= Duration::from_millis(150) || self.done == self.total {
            self.last = std::time::Instant::now();
            (self.emit)(InstallEvent::Progress {
                downloaded: self.done,
                total: Some(self.total),
                speed: 0.0,
                resumed: false,
            });
        }
        Ok(())
    }
}

struct CountingReader<'a, 'b, R> {
    inner: R,
    progress: &'b mut ExtractProgress<'a>,
}

impl<R: std::io::Read> std::io::Read for CountingReader<'_, '_, R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.progress.add(n as u64)?;
        Ok(n)
    }
}

fn extract(archive: &Path, into: &Path, emit: install::Emit, cancel: &AtomicBool) -> Result<(), InstallFailure> {
    let fail = |e: String| {
        if cancel.load(Ordering::SeqCst) {
            InstallFailure::new(FailCode::Cancelled, "cancelled")
        } else {
            InstallFailure::new(FailCode::Extract, e)
        }
    };
    let total = fs::metadata(archive).map(|m| m.len()).unwrap_or(0).max(1);
    let mut progress = ExtractProgress { emit, cancel, total, done: 0, last: std::time::Instant::now() };
    let name = archive.to_string_lossy().to_ascii_lowercase();
    if name.ends_with(".zip") {
        let f = fs::File::open(archive).map_err(|e| fail(e.to_string()))?;
        let mut z = zip::ZipArchive::new(f).map_err(|e| fail(e.to_string()))?;
        for i in 0..z.len() {
            let mut entry = z.by_index(i).map_err(|e| fail(e.to_string()))?;
            let Some(rel) = entry.enclosed_name() else {
                continue;
            };
            let out = into.join(rel);
            if entry.is_dir() {
                fs::create_dir_all(&out).map_err(|e| fail(e.to_string()))?;
            } else {
                if let Some(parent) = out.parent() {
                    fs::create_dir_all(parent).map_err(|e| fail(e.to_string()))?;
                }
                let mut w = fs::File::create(&out).map_err(|e| fail(e.to_string()))?;
                std::io::copy(&mut entry, &mut w).map_err(|e| fail(e.to_string()))?;
            }
            let packed = entry.compressed_size();
            progress.add(packed).map_err(|e| fail(e.to_string()))?;
        }
    } else {
        let f = fs::File::open(archive).map_err(|e| fail(e.to_string()))?;
        let reader = CountingReader { inner: std::io::BufReader::new(f), progress: &mut progress };
        let mut a = tar::Archive::new(flate2::read::GzDecoder::new(reader));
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
            let res = extract(&archive, &staging, emit, cancel);
            let _ = fs::remove_file(&archive);
            if res.is_err() {
                let _ = fs::remove_dir_all(&staging);
            }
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
        "model" if tinyasr::pack(id).is_some() => {
            let models = models_dir().ok_or_else(|| InstallFailure::new(FailCode::Write, "no home folder"))?;
            if let Some(pack) = tinyasr::pack(id) {
                pack.download(&models, &downloads, emit, cancel)?;
            }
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
        "model" if tinyasr::pack(&id).is_some() => {
            let (models, downloads) = (models_dir().ok_or("no home folder")?, downloads_dir().ok_or("no home folder")?);
            if let Some(pack) = tinyasr::pack(&id) {
                pack.remove(&models, &downloads).map_err(|e| e.to_string())?;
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
    if let Some(pack) = tinyasr::pack(&model) {
        return run_tinyasr(state, run_id, pack, PathBuf::from(path), language, threads, on_event).await;
    }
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

/// Runs a TinyASR model on a worker thread of the app itself.
async fn run_tinyasr(
    state: State<'_, SttState>,
    run_id: String,
    pack: &'static tinyasr::Pack,
    audio: PathBuf,
    language: Option<String>,
    threads: Option<u32>,
    on_event: Channel<LocalEvent>,
) -> Result<LocalResult, String> {
    let models = models_dir().ok_or("no home folder")?;
    if !pack.installed(&models) {
        return Err("model_missing".into());
    }
    if !audio.is_file() {
        return Err(format!("audio_missing: {}", audio.display()));
    }
    let id = Some(run_id);
    let cancel = super::register_cancel(&state, &id);
    let started = std::time::Instant::now();
    let done = tauri::async_runtime::spawn_blocking(move || {
        let progress = |percent| {
            let _ = on_event.send(LocalEvent::Progress { percent });
        };
        pack.transcribe(&models, &audio, language.as_deref(), threads, &cancel, &progress)
    })
    .await;
    super::unregister_cancel(&state, &id);
    let text = done.map_err(|e| format!("engine_failed: {e}"))??;
    Ok(LocalResult { text, elapsed_ms: started.elapsed().as_millis() as u64 })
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
    fn nvidia_smi_lines() {
        let g = parse_nvidia_smi("NVIDIA GeForce GT 1030, 6.1, 2048\nQuadro K620, 5.0, 2001\n", true);
        assert_eq!(g.len(), 2);
        assert_eq!(g[0].name, "NVIDIA GeForce GT 1030");
        assert_eq!(g[0].compute_cap, Some(6.1));
        assert_eq!(g[0].memory_mb, Some(2048));
        assert!(g[1].compute_cap.unwrap() < CUDA_MIN_COMPUTE_CAP);
        let old = parse_nvidia_smi("GeForce GTX 750, 1999\n", false);
        assert_eq!(old[0].compute_cap, None);
        assert_eq!(old[0].memory_mb, Some(1999));
    }

    #[test]
    fn catalog_has_unique_ids() {
        let mut ids: Vec<&str> = MODELS.iter().map(|m| m.id).chain(tinyasr::PACKS.iter().map(|p| p.id)).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), MODELS.len() + tinyasr::PACKS.len());
        assert!(MODELS.iter().filter(|m| m.recommended).count() == 1);
    }

    #[test]
    fn persian_whisper_lists_only_persian() {
        let m = model_def("whisper-turbo-fa").expect("Persian Whisper model in the catalog");
        assert_eq!(m.family, "whisper");
        assert_eq!(single_language(m.id), Some("fa"));
        assert_eq!(single_language("whisper-turbo-q5"), None);
    }
}
