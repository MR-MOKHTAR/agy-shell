//! Microphone recording for the speech-to-text tasks.
//!
//! The microphone is read with cpal on a thread of its own (a cpal stream may not move between
//! threads). Its callback mixes each buffer down to mono and hands it to a worker thread, which
//! cleans the sound up and writes it to a 16 kHz, 16-bit mono WAV file:
//!
//! 1. resampled to 48 kHz (a no-op for most microphones) and passed through an 80 Hz high-pass,
//! 2. optionally denoised with RNNoise (nnnoiseless), which works on 10 ms frames at 48 kHz,
//! 3. optionally levelled by a slow automatic gain with a limiter,
//! 4. low-passed at 7 kHz and decimated by three to 16 kHz.
//!
//! Every 100 ms the worker reports the level to the webview and, when live transcription is on,
//! passes the block to the live thread (see [`super::live`]). The WAV header is rewritten every
//! few seconds, so a crash still leaves a playable file.

use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SizedSample};
use nnnoiseless::DenoiseState;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;

use super::live::{self, LiveConfig, LiveMsg};

/// Sample rate of the saved file and of the audio sent to Gemini Live.
pub const OUT_RATE: u32 = 16_000;
const WORK_RATE: u32 = 48_000;
/// One processing frame: 10 ms at 48 kHz (RNNoise's frame size).
const FRAME: usize = 480;
/// One reporting block: 100 ms at 16 kHz.
const BLOCK: usize = 1_600;

/// What the webview hears about a recording, in order.
#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RecEvent {
    /// Every 100 ms: the block's RMS and peak (0..1) and whether it sounds like speech.
    Level { rms: f32, peak: f32, speech: bool },
    /// Live: the turn being spoken, replacing the previous interim text.
    Interim { text: String },
    /// Live: a finished turn.
    Final { text: String },
    /// Live: the connection's state (`connecting`, `open`, `rotating`, `rotated`, `idle`,
    /// `retrying`, `failed`).
    Live {
        state: String,
        key_id: Option<String>,
        attempt: Option<u32>,
        detail: Option<String>,
    },
    /// Live: Google refused a key (`invalid` or `quota`); the next key takes over.
    KeyProblem { key_id: String, kind: String, detail: String },
    /// The microphone failed.
    Error { message: String },
    /// Live: nothing more will come.
    LiveEnded,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputDevice {
    pub name: String,
    pub is_default: bool,
}

/// The microphones the system offers, the default first.
pub fn devices() -> Result<Vec<InputDevice>, String> {
    let host = cpal::default_host();
    let default = host.default_input_device().and_then(|d| d.name().ok());
    let mut out: Vec<InputDevice> = Vec::new();
    for d in host.input_devices().map_err(|e| e.to_string())? {
        let Ok(name) = d.name() else { continue };
        if out.iter().any(|x| x.name == name) {
            continue;
        }
        let is_default = default.as_deref() == Some(name.as_str());
        out.push(InputDevice { name, is_default });
    }
    out.sort_by_key(|d| !d.is_default);
    Ok(out)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveRequest {
    /// Gemini key ids in the order to try them.
    pub key_ids: Vec<String>,
    pub model: String,
    #[serde(default)]
    pub language_codes: Vec<String>,
    /// `VERBATIM` or `SMART`.
    #[serde(default)]
    pub mode: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordOptions {
    /// Microphone name; empty or missing means the system default.
    #[serde(default)]
    pub device: Option<String>,
    /// Folder for the file; empty or missing means the default recordings folder.
    #[serde(default)]
    pub folder: Option<String>,
    /// File name, e.g. `Recording 2026-12-11 21-40.wav`.
    pub name: String,
    #[serde(default)]
    pub denoise: bool,
    #[serde(default)]
    pub auto_gain: bool,
    #[serde(default)]
    pub live: Option<LiveRequest>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    pub path: String,
    pub device: String,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub path: String,
    pub duration_secs: f64,
    pub size: u64,
}

/// A running recording.
pub struct Recording {
    pub path: PathBuf,
    paused: Arc<AtomicBool>,
    stop_capture: mpsc::Sender<()>,
    worker: Option<JoinHandle<Result<Summary, String>>>,
    live_cancel: Option<Arc<AtomicBool>>,
}

impl Recording {
    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::SeqCst);
    }

    /// Stops the live transcription at once, without waiting for its last words.
    pub fn cancel_live(&self) {
        if let Some(c) = &self.live_cancel {
            c.store(true, Ordering::SeqCst);
        }
    }

    /// Stops the microphone and finishes the file. The live thread, if any, sends what is
    /// left and then reports `LiveEnded` on its own.
    pub fn stop(mut self) -> Result<Summary, String> {
        let _ = self.stop_capture.send(());
        match self.worker.take() {
            Some(h) => h.join().map_err(|_| "the recorder stopped unexpectedly".to_string())?,
            None => Err("the recorder is not running".into()),
        }
    }
}

/// Starts recording to `path`. Returns once the microphone is open, or with its error.
pub fn start(
    path: PathBuf,
    opts: &RecordOptions,
    live: Option<LiveConfig>,
    events: Channel<RecEvent>,
) -> Result<(Recording, Started), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let file = File::create(&path).map_err(|e| format!("{}: {e}", path.display()))?;

    let (audio_tx, audio_rx) = mpsc::channel::<Vec<f32>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(String, u32), String>>();
    let device_name = opts.device.clone().filter(|d| !d.trim().is_empty());
    let capture_events = events.clone();
    let spawned = std::thread::Builder::new()
        .name("agyshell-rec-capture".into())
        .spawn(move || match open_stream(device_name.as_deref(), audio_tx, capture_events) {
            Ok((stream, name, rate)) => {
                if let Err(e) = stream.play() {
                    let _ = ready_tx.send(Err(e.to_string()));
                    return;
                }
                let _ = ready_tx.send(Ok((name, rate)));
                // Runs until record_stop (or the recorder is dropped).
                let _ = stop_rx.recv();
                drop(stream);
            }
            Err(e) => {
                let _ = ready_tx.send(Err(e));
            }
        });
    let fail = |msg: String| {
        let _ = std::fs::remove_file(&path);
        msg
    };
    if let Err(e) = spawned {
        return Err(fail(e.to_string()));
    }
    let (device, rate) = match ready_rx.recv_timeout(Duration::from_secs(15)) {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => return Err(fail(e)),
        Err(_) => {
            let _ = stop_tx.send(());
            return Err(fail("the microphone did not start".into()));
        }
    };

    let (live_tx, live_cancel) = match live {
        Some(cfg) => {
            let cancel = Arc::new(AtomicBool::new(false));
            let (tx, rx) = mpsc::channel::<LiveMsg>();
            live::spawn(cfg, rx, cancel.clone(), events.clone());
            (Some(tx), Some(cancel))
        }
        None => (None, None),
    };

    let paused = Arc::new(AtomicBool::new(false));
    let worker_paused = paused.clone();
    let worker_path = path.clone();
    let dsp = DspOptions { denoise: opts.denoise, auto_gain: opts.auto_gain };
    let worker = std::thread::Builder::new()
        .name("agyshell-rec-worker".into())
        .spawn(move || run_worker(file, worker_path, audio_rx, rate, worker_paused, dsp, live_tx, events))
        .map_err(|e| {
            let _ = stop_tx.send(());
            e.to_string()
        })?;

    let started = Started { path: path.to_string_lossy().into_owned(), device, sample_rate: rate };
    Ok((
        Recording { path, paused, stop_capture: stop_tx, worker: Some(worker), live_cancel },
        started,
    ))
}

// ---- microphone ------------------------------------------------------------------------------

type CaptureStream = (cpal::Stream, String, u32);

fn open_stream(
    name: Option<&str>,
    tx: mpsc::Sender<Vec<f32>>,
    events: Channel<RecEvent>,
) -> Result<CaptureStream, String> {
    let host = cpal::default_host();
    let device = match name {
        Some(n) => host
            .input_devices()
            .map_err(|e| e.to_string())?
            .find(|d| d.name().map(|x| x == n).unwrap_or(false))
            .ok_or_else(|| "device_missing".to_string())?,
        None => host.default_input_device().ok_or_else(|| "no_device".to_string())?,
    };
    let device_name = device.name().unwrap_or_default();
    let supported = device.default_input_config().map_err(|e| e.to_string())?;
    let channels = supported.channels() as usize;
    let rate = supported.sample_rate().0;
    let format = supported.sample_format();
    let config: cpal::StreamConfig = supported.into();
    let on_err = move |e: cpal::StreamError| {
        let _ = events.send(RecEvent::Error { message: e.to_string() });
    };
    let stream = match format {
        cpal::SampleFormat::F32 => build::<f32>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::I16 => build::<i16>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::U16 => build::<u16>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::I32 => build::<i32>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::U32 => build::<u32>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::I8 => build::<i8>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::U8 => build::<u8>(&device, &config, channels, tx, on_err),
        cpal::SampleFormat::F64 => build::<f64>(&device, &config, channels, tx, on_err),
        other => return Err(format!("unsupported sample format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    Ok((stream, device_name, rate))
}

fn build<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    channels: usize,
    tx: mpsc::Sender<Vec<f32>>,
    on_err: impl FnMut(cpal::StreamError) + Send + 'static,
) -> Result<cpal::Stream, cpal::BuildStreamError>
where
    T: SizedSample + Send + 'static,
    f32: FromSample<T>,
{
    let ch = channels.max(1);
    device.build_input_stream(
        config,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            let mut mono = Vec::with_capacity(data.len() / ch + 1);
            for frame in data.chunks(ch) {
                let sum: f32 = frame.iter().map(|&s| s.to_sample::<f32>()).sum();
                mono.push(sum / frame.len() as f32);
            }
            let _ = tx.send(mono);
        },
        on_err,
        None,
    )
}

// ---- processing ------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy)]
struct DspOptions {
    denoise: bool,
    auto_gain: bool,
}

/// A biquad in transposed direct form II (RBJ cookbook, Q = 1/√2).
#[derive(Clone, Copy)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Biquad {
    fn new(fs: f32, f: f32, high: bool) -> Self {
        let w = 2.0 * std::f32::consts::PI * f / fs;
        let (s, c) = w.sin_cos();
        let alpha = s / (2.0 * std::f32::consts::FRAC_1_SQRT_2);
        let a0 = 1.0 + alpha;
        let (b0, b1) = if high { ((1.0 + c) / 2.0, -(1.0 + c)) } else { ((1.0 - c) / 2.0, 1.0 - c) };
        Self { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: -2.0 * c / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }

    #[inline]
    fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// Linear-interpolation resampler for a stream of blocks.
struct Linear {
    step: f64,
    pos: f64,
    buf: Vec<f32>,
}

impl Linear {
    fn new(from: u32, to: u32) -> Self {
        Self { step: from as f64 / to as f64, pos: 0.0, buf: Vec::new() }
    }

    fn push(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if (self.step - 1.0).abs() < 1e-9 {
            out.extend_from_slice(input);
            return;
        }
        self.buf.extend_from_slice(input);
        while self.pos + 1.0 < self.buf.len() as f64 {
            let i = self.pos as usize;
            let f = (self.pos - i as f64) as f32;
            out.push(self.buf[i] + (self.buf[i + 1] - self.buf[i]) * f);
            self.pos += self.step;
        }
        let used = (self.pos as usize).min(self.buf.len());
        self.buf.drain(..used);
        self.pos -= used as f64;
    }
}

/// Slow automatic gain: aims speech at about −20 dBFS, between −6 and +18 dB, and leaves
/// silence alone so background noise is not pumped up.
struct AutoGain {
    gain: f32,
    env: f32,
}

impl AutoGain {
    const TARGET: f32 = 0.1;
    const MIN: f32 = 0.5;
    const MAX: f32 = 8.0;

    fn new() -> Self {
        Self { gain: 1.0, env: Self::TARGET }
    }

    fn frame(&mut self, frame: &mut [f32], speech: bool) {
        let rms = (frame.iter().map(|x| x * x).sum::<f32>() / frame.len() as f32).sqrt();
        if speech && rms > 1e-4 {
            self.env = self.env * 0.9 + rms * 0.1;
            let want = (Self::TARGET / self.env).clamp(Self::MIN, Self::MAX);
            // Down fast (no clipping), up slowly (about half a second).
            let k = if want < self.gain { 0.3 } else { 0.02 };
            self.gain += (want - self.gain) * k;
        }
        for x in frame.iter_mut() {
            let y = *x * self.gain;
            // Soft knee above 0.9, hard ceiling at 0.99.
            *x = if y.abs() > 0.9 { y.signum() * (0.9 + (y.abs() - 0.9) * 0.2).min(0.99) } else { y };
        }
    }
}

struct Chain {
    resample: Linear,
    highpass: Biquad,
    lowpass: [Biquad; 2],
    denoise: Option<Box<DenoiseState<'static>>>,
    agc: Option<AutoGain>,
    work: Vec<f32>,
    frame: Vec<f32>,
    denoised: Vec<f32>,
    decimate_phase: usize,
    /// Slow-moving estimate of the background level, for the speech flag.
    floor: f32,
}

impl Chain {
    fn new(in_rate: u32, opts: DspOptions) -> Self {
        let fs = WORK_RATE as f32;
        Self {
            resample: Linear::new(in_rate.max(1), WORK_RATE),
            highpass: Biquad::new(fs, 80.0, true),
            lowpass: [Biquad::new(fs, 7_000.0, false), Biquad::new(fs, 7_000.0, false)],
            denoise: opts.denoise.then(DenoiseState::new),
            agc: opts.auto_gain.then(AutoGain::new),
            work: Vec::new(),
            frame: Vec::with_capacity(FRAME),
            denoised: vec![0.0; FRAME],
            decimate_phase: 0,
            floor: 0.0,
        }
    }

    fn process(&mut self, input: &[f32], out: &mut Vec<i16>) {
        self.work.clear();
        self.resample.push(input, &mut self.work);
        let work = std::mem::take(&mut self.work);
        for &x in &work {
            self.frame.push(self.highpass.run(x));
            if self.frame.len() == FRAME {
                self.finish_frame(out);
                self.frame.clear();
            }
        }
        self.work = work;
    }

    fn finish_frame(&mut self, out: &mut Vec<i16>) {
        let mut speech_prob: Option<f32> = None;
        if let Some(dn) = self.denoise.as_mut() {
            let scaled: Vec<f32> = self.frame.iter().map(|x| x * 32767.0).collect();
            speech_prob = Some(dn.process_frame(&mut self.denoised, &scaled));
            for (dst, src) in self.frame.iter_mut().zip(self.denoised.iter()) {
                *dst = src / 32767.0;
            }
        }
        if let Some(agc) = self.agc.as_mut() {
            let rms = (self.frame.iter().map(|x| x * x).sum::<f32>() / FRAME as f32).sqrt();
            let speech = match speech_prob {
                Some(p) => p > 0.5,
                None => rms > (self.floor * 3.0).max(0.004),
            };
            agc.frame(&mut self.frame, speech);
            self.track_floor(rms);
        }
        for &x in &self.frame {
            let first = self.lowpass[0].run(x);
            let y = self.lowpass[1].run(first);
            if self.decimate_phase == 0 {
                out.push((y.clamp(-1.0, 1.0) * 32767.0) as i16);
            }
            self.decimate_phase = (self.decimate_phase + 1) % 3;
        }
    }

    fn track_floor(&mut self, rms: f32) {
        if self.floor == 0.0 || rms < self.floor {
            self.floor = rms;
        } else {
            self.floor += (rms - self.floor) * 0.002;
        }
    }
}

// ---- file ------------------------------------------------------------------------------------

struct Wav {
    w: BufWriter<File>,
    samples: u64,
    since_patch: u64,
}

impl Wav {
    fn header(samples: u64) -> [u8; 44] {
        let data = (samples * 2).min(u32::MAX as u64 - 36) as u32;
        let mut h = [0u8; 44];
        h[0..4].copy_from_slice(b"RIFF");
        h[4..8].copy_from_slice(&(36 + data).to_le_bytes());
        h[8..12].copy_from_slice(b"WAVE");
        h[12..16].copy_from_slice(b"fmt ");
        h[16..20].copy_from_slice(&16u32.to_le_bytes());
        h[20..22].copy_from_slice(&1u16.to_le_bytes());
        h[22..24].copy_from_slice(&1u16.to_le_bytes());
        h[24..28].copy_from_slice(&OUT_RATE.to_le_bytes());
        h[28..32].copy_from_slice(&(OUT_RATE * 2).to_le_bytes());
        h[32..34].copy_from_slice(&2u16.to_le_bytes());
        h[34..36].copy_from_slice(&16u16.to_le_bytes());
        h[36..40].copy_from_slice(b"data");
        h[40..44].copy_from_slice(&data.to_le_bytes());
        h
    }

    fn new(file: File) -> std::io::Result<Self> {
        let mut w = BufWriter::new(file);
        w.write_all(&Self::header(0))?;
        Ok(Self { w, samples: 0, since_patch: 0 })
    }

    fn write(&mut self, s: &[i16]) -> std::io::Result<()> {
        for x in s {
            self.w.write_all(&x.to_le_bytes())?;
        }
        self.samples += s.len() as u64;
        self.since_patch += s.len() as u64;
        if self.since_patch >= OUT_RATE as u64 * 5 {
            self.patch()?;
        }
        Ok(())
    }

    fn patch(&mut self) -> std::io::Result<()> {
        self.since_patch = 0;
        self.w.seek(SeekFrom::Start(0))?;
        self.w.write_all(&Self::header(self.samples))?;
        self.w.seek(SeekFrom::End(0))?;
        Ok(())
    }

    fn finish(mut self) -> std::io::Result<u64> {
        self.patch()?;
        self.w.flush()?;
        Ok(self.samples)
    }
}

#[allow(clippy::too_many_arguments)]
fn run_worker(
    file: File,
    path: PathBuf,
    rx: mpsc::Receiver<Vec<f32>>,
    in_rate: u32,
    paused: Arc<AtomicBool>,
    dsp: DspOptions,
    live: Option<mpsc::Sender<LiveMsg>>,
    events: Channel<RecEvent>,
) -> Result<Summary, String> {
    let mut wav = Wav::new(file).map_err(|e| e.to_string())?;
    let mut chain = Chain::new(in_rate, dsp);
    let mut out: Vec<i16> = Vec::new();
    let mut block: Vec<i16> = Vec::with_capacity(BLOCK);
    let mut was_paused = false;
    let mut floor = 0.0f32;
    let mut write_err: Option<String> = None;

    loop {
        let chunk = match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(c) => Some(c),
            Err(mpsc::RecvTimeoutError::Timeout) => None,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        let p = paused.load(Ordering::SeqCst);
        if p != was_paused {
            was_paused = p;
            if p {
                block.clear();
            }
            if let Some(tx) = &live {
                let _ = tx.send(if p { LiveMsg::Pause } else { LiveMsg::Resume });
            }
        }
        let Some(chunk) = chunk else { continue };
        if p {
            continue;
        }
        out.clear();
        chain.process(&chunk, &mut out);
        if write_err.is_none()
            && let Err(e) = wav.write(&out)
        {
            let msg = format!("{}: {e}", path.display());
            let _ = events.send(RecEvent::Error { message: msg.clone() });
            write_err = Some(msg);
        }
        for &s in &out {
            block.push(s);
            if block.len() == BLOCK {
                let (rms, peak) = levels(&block);
                if floor == 0.0 || rms < floor {
                    floor = rms;
                } else {
                    floor += (rms - floor) * 0.01;
                }
                let speech = rms > (floor * 2.5).max(0.006);
                let _ = events.send(RecEvent::Level { rms, peak, speech });
                if let Some(tx) = &live {
                    let _ = tx.send(LiveMsg::Audio { pcm: std::mem::take(&mut block), quiet: !speech });
                    block.reserve(BLOCK);
                } else {
                    block.clear();
                }
            }
        }
    }
    if let Some(tx) = &live
        && !block.is_empty()
    {
        let _ = tx.send(LiveMsg::Audio { pcm: std::mem::take(&mut block), quiet: false });
    }
    // Closing the channel tells the live thread that the recording is over.
    drop(live);
    let samples = wav.finish().map_err(|e| e.to_string())?;
    if let Some(e) = write_err {
        return Err(e);
    }
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    Ok(Summary {
        path: path.to_string_lossy().into_owned(),
        duration_secs: samples as f64 / OUT_RATE as f64,
        size,
    })
}

fn levels(block: &[i16]) -> (f32, f32) {
    let mut sum = 0.0f64;
    let mut peak = 0i32;
    for &s in block {
        sum += (s as f64) * (s as f64);
        peak = peak.max((s as i32).abs());
    }
    let rms = (sum / block.len().max(1) as f64).sqrt() / 32768.0;
    (rms as f32, peak as f32 / 32768.0)
}

/// Keeps a file name to plain characters and a `.wav` ending.
pub fn safe_file_name(name: &str) -> String {
    let mut s: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || " -_.()".contains(c) { c } else { '-' })
        .collect();
    s = s.trim().trim_matches('.').to_string();
    if s.is_empty() {
        s = "Recording".into();
    }
    if !s.to_lowercase().ends_with(".wav") {
        s.push_str(".wav");
    }
    s
}

/// `dir/name`, or `dir/name (2)` and so on when that file exists.
pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let stem = name.strip_suffix(".wav").unwrap_or(name);
    for n in 2..10_000 {
        let p = dir.join(format!("{stem} ({n}).wav"));
        if !p.exists() {
            return p;
        }
    }
    first
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resampler_keeps_length_ratio() {
        let mut r = Linear::new(44_100, 48_000);
        let mut out = Vec::new();
        for _ in 0..100 {
            r.push(&[0.5; 441], &mut out);
        }
        let expected = 44_100.0 * 48_000.0 / 44_100.0;
        assert!((out.len() as f64 - expected).abs() < 5.0, "{}", out.len());
    }

    #[test]
    fn chain_outputs_16k() {
        let mut c = Chain::new(48_000, DspOptions { denoise: false, auto_gain: true });
        let mut out = Vec::new();
        c.process(&vec![0.1; 48_000], &mut out);
        assert_eq!(out.len(), 16_000);
    }

    #[test]
    fn wav_header_sizes() {
        let h = Wav::header(16_000);
        assert_eq!(&h[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(h[40..44].try_into().unwrap()), 32_000);
    }

    #[test]
    fn file_names_are_safe() {
        assert_eq!(safe_file_name("../a/b"), "-a-b.wav");
        assert_eq!(safe_file_name("Recording 1.wav"), "Recording 1.wav");
    }
}
