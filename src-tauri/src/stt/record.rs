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
//! Every 100 ms the worker reports the level to the webview. The WAV header is rewritten every
//! few seconds, so a crash still leaves a playable file. A finished recording is an ordinary
//! audio file: the webview attaches it like an upload and any model can transcribe it.
//!
//! When Gemini Transcribe Live writes the words while recording, the worker also hands each
//! 100 ms block to it (the `tap`) as it writes it, so the live run hears exactly what is saved.
//! A pause hands over the part block and a pause mark; stopping hands over the part block and
//! closes the tap.

use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SizedSample};
use nnnoiseless::DenoiseState;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;

use super::live_core::{Block as LiveBlock, Input};

/// Sample rate of the saved file.
pub const OUT_RATE: u32 = 16_000;
const WORK_RATE: u32 = 48_000;
/// One processing frame: 10 ms at 48 kHz (RNNoise's frame size).
const FRAME: usize = 480;
/// One reporting block: 100 ms at 16 kHz.
const BLOCK: usize = 1_600;
/// A microphone that delivers nothing for this long while not paused is reported as silent: a
/// USB device unplugged under PipeWire or a Bluetooth headset switching profile often stops
/// sending without any error.
const NO_AUDIO_AFTER: Duration = Duration::from_secs(3);

/// What the webview hears about a recording, in order.
#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RecEvent {
    /// Every 100 ms: the block's RMS and peak (0..1) and whether it sounds like speech.
    Level { rms: f32, peak: f32, speech: bool },
    /// The microphone or the file failed: `device_lost` (the system reported an error),
    /// `no_audio` (nothing arrived for a few seconds) or `write_failed`. `detail` is the raw
    /// text, in English.
    Error { code: String, detail: String },
}

/// Where a recording's events go.
type Emit = Arc<dyn Fn(RecEvent) + Send + Sync>;

fn rec_error(code: &str, detail: impl Into<String>) -> RecEvent {
    RecEvent::Error { code: code.into(), detail: detail.into() }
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
    /// Hand the blocks to a live transcription as they are recorded.
    #[serde(default)]
    pub live: bool,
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
}

impl Recording {
    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::SeqCst);
    }

    /// Stops the microphone and finishes the file.
    pub fn stop(mut self) -> Result<Summary, String> {
        let _ = self.stop_capture.send(());
        match self.worker.take() {
            Some(h) => h.join().map_err(|_| "the recorder stopped unexpectedly".to_string())?,
            None => Err("the recorder is not running".into()),
        }
    }
}

/// Starts recording to `path`. Returns once the microphone is open, or with its error. With
/// `tap`, every block written is also sent there.
pub fn start(
    path: PathBuf,
    opts: &RecordOptions,
    events: Channel<RecEvent>,
    tap: Option<mpsc::Sender<Input>>,
) -> Result<(Recording, Started), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let file = File::create(&path).map_err(|e| format!("{}: {e}", path.display()))?;

    let (audio_tx, audio_rx) = mpsc::channel::<Vec<f32>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(String, u32), String>>();
    let device_name = opts.device.clone().filter(|d| !d.trim().is_empty());
    let emit: Emit = Arc::new(move |ev| {
        let _ = events.send(ev);
    });
    let capture_events = emit.clone();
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

    let paused = Arc::new(AtomicBool::new(false));
    let worker_paused = paused.clone();
    let worker_path = path.clone();
    let dsp = DspOptions { denoise: opts.denoise, auto_gain: opts.auto_gain };
    let worker = std::thread::Builder::new()
        .name("agyshell-rec-worker".into())
        .spawn(move || run_worker(file, worker_path, audio_rx, rate, worker_paused, dsp, emit, tap, NO_AUDIO_AFTER))
        .map_err(|e| {
            let _ = stop_tx.send(());
            e.to_string()
        })?;

    let started = Started { path: path.to_string_lossy().into_owned(), device, sample_rate: rate };
    Ok((
        Recording { path, paused, stop_capture: stop_tx, worker: Some(worker) },
        started,
    ))
}

// ---- microphone ------------------------------------------------------------------------------

type CaptureStream = (cpal::Stream, String, u32);

fn open_stream(
    name: Option<&str>,
    tx: mpsc::Sender<Vec<f32>>,
    events: Emit,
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
    let on_err = move |e: cpal::StreamError| events(rec_error("device_lost", e.to_string()));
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
    /// With noise reduction on: the highest RNNoise speech probability since the last
    /// [`Chain::take_voice`].
    voice: Option<f32>,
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
            voice: None,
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
            let p = dn.process_frame(&mut self.denoised, &scaled);
            speech_prob = Some(p);
            self.voice = Some(self.voice.map_or(p, |v| v.max(p)));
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

    /// RNNoise's verdict on the audio since the last call: the highest speech probability of its
    /// frames, or `None` without noise reduction.
    fn take_voice(&mut self) -> Option<f32> {
        self.voice.take()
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

/// Whether a block sounds like speech, against a slowly rising noise floor (the live file
/// feeder uses the same rule).
fn is_speech(rms: f32, floor: &mut f32) -> bool {
    if *floor == 0.0 || rms < *floor {
        *floor = rms;
    } else {
        *floor += (rms - *floor) * 0.01;
    }
    rms > (*floor * 2.5).max(0.006)
}

/// The speech flag of a block: RNNoise's probability when noise reduction ran, else loudness.
fn speech_flag(voice: Option<f32>, loud: bool) -> bool {
    voice.map_or(loud, |p| p > 0.5)
}

/// Hands a block to the live transcription, if there is one. A run that has ended no longer
/// listens; that is fine.
fn to_tap(tap: &Option<mpsc::Sender<Input>>, block: &[i16], speech: bool, rms: f32) {
    if let Some(t) = tap
        && !block.is_empty()
    {
        let _ = t.send(Input::Block(LiveBlock { pcm: block.to_vec(), quiet: !speech, level: rms }));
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
    events: Emit,
    tap: Option<mpsc::Sender<Input>>,
    no_audio_after: Duration,
) -> Result<Summary, String> {
    let mut wav = Wav::new(file).map_err(|e| e.to_string())?;
    let mut chain = Chain::new(in_rate, dsp);
    let mut out: Vec<i16> = Vec::new();
    let mut block: Vec<i16> = Vec::with_capacity(BLOCK);
    let mut was_paused = false;
    let mut floor = 0.0f32;
    let mut write_err: Option<String> = None;
    // The watchdog: when the last audio came, and whether its silence was reported.
    let mut last_audio = Instant::now();
    let mut silence_reported = false;
    // With noise reduction on, RNNoise's speech probability for the block being filled.
    let mut block_voice: Option<f32> = None;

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
                // The part block is in the file; the live run gets it too, then the pause.
                if !block.is_empty() {
                    let (rms, _) = levels(&block);
                    to_tap(&tap, &block, is_speech(rms, &mut floor), rms);
                }
                if let Some(t) = &tap {
                    let _ = t.send(Input::Pause);
                }
                block.clear();
            }
        }
        if p {
            // A paused microphone owes nothing; the wait starts again on resume.
            last_audio = Instant::now();
            continue;
        }
        let Some(chunk) = chunk else {
            if !silence_reported && last_audio.elapsed() >= no_audio_after {
                silence_reported = true;
                let secs = last_audio.elapsed().as_secs_f32();
                events(rec_error("no_audio", format!("no audio from the microphone for {secs:.1} s")));
            }
            continue;
        };
        last_audio = Instant::now();
        silence_reported = false;
        out.clear();
        chain.process(&chunk, &mut out);
        if let Some(p) = chain.take_voice() {
            block_voice = Some(block_voice.map_or(p, |v| v.max(p)));
        }
        if write_err.is_none()
            && let Err(e) = wav.write(&out)
        {
            let msg = format!("{}: {e}", path.display());
            events(rec_error("write_failed", msg.clone()));
            write_err = Some(msg);
        }
        for &s in &out {
            block.push(s);
            if block.len() == BLOCK {
                let (rms, peak) = levels(&block);
                let loud = is_speech(rms, &mut floor);
                // RNNoise tells a voice from a fan or traffic better than loudness does, so with
                // noise reduction on it decides the speech flag (and with it the silence stop).
                // The live run keeps the loudness rule, which its sessions were tuned on.
                let speech = speech_flag(block_voice.take(), loud);
                events(RecEvent::Level { rms, peak, speech });
                to_tap(&tap, &block, loud, rms);
                block.clear();
            }
        }
    }
    // The last part block; dropping the tap then tells the live run the audio has ended.
    if !block.is_empty() {
        let (rms, _) = levels(&block);
        to_tap(&tap, &block, is_speech(rms, &mut floor), rms);
    }
    drop(tap);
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

    /// Runs a worker on a fake microphone and returns the error codes it reported.
    fn watch(feed: impl FnOnce(&mpsc::Sender<Vec<f32>>, &AtomicBool)) -> Vec<String> {
        let path = std::env::temp_dir().join(format!(
            "agyshell-watchdog-{}-{}.wav",
            std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        let file = File::create(&path).unwrap();
        let (tx, rx) = mpsc::channel::<Vec<f32>>();
        let codes = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let seen = codes.clone();
        let emit: Emit = Arc::new(move |ev| {
            if let RecEvent::Error { code, .. } = ev {
                seen.lock().unwrap().push(code);
            }
        });
        let paused = Arc::new(AtomicBool::new(false));
        let dsp = DspOptions { denoise: false, auto_gain: false };
        let (worker_path, worker_paused) = (path.clone(), paused.clone());
        let h = std::thread::spawn(move || {
            run_worker(file, worker_path, rx, 48_000, worker_paused, dsp, emit, None, Duration::from_millis(300))
        });
        feed(&tx, &paused);
        drop(tx);
        let summary = h.join().unwrap().unwrap();
        let _ = std::fs::remove_file(&path);
        assert!(summary.duration_secs >= 0.0);
        let out = codes.lock().unwrap().clone();
        out
    }

    #[test]
    fn watchdog_reports_a_microphone_that_stops_sending() {
        let codes = watch(|tx, _| {
            tx.send(vec![0.0; 4_800]).unwrap();
            std::thread::sleep(Duration::from_millis(900));
        });
        // Once, not every 250 ms.
        assert_eq!(codes, ["no_audio"]);
    }

    #[test]
    fn speech_flag_follows_rnnoise_when_noise_reduction_runs() {
        // Loud noise that RNNoise calls not-speech is not speech; a quiet voice it hears is.
        assert!(!speech_flag(Some(0.1), true));
        assert!(speech_flag(Some(0.9), false));
        // Without noise reduction the loudness rule decides.
        assert!(speech_flag(None, true));
        assert!(!speech_flag(None, false));
    }

    #[test]
    fn chain_reports_voice_only_with_noise_reduction() {
        let silence = vec![0.0f32; 4_800];
        let mut out = Vec::new();
        let mut plain = Chain::new(48_000, DspOptions { denoise: false, auto_gain: false });
        plain.process(&silence, &mut out);
        assert_eq!(plain.take_voice(), None);
        let mut dn = Chain::new(48_000, DspOptions { denoise: true, auto_gain: false });
        dn.process(&silence, &mut out);
        let p = dn.take_voice().expect("RNNoise ran");
        assert!(p < 0.5, "silence is not speech: {p}");
        assert_eq!(dn.take_voice(), None, "taking resets it");
    }

    #[test]
    fn watchdog_is_quiet_while_audio_flows_or_paused() {
        let codes = watch(|tx, paused| {
            for _ in 0..8 {
                tx.send(vec![0.0; 4_800]).unwrap();
                std::thread::sleep(Duration::from_millis(100));
            }
            paused.store(true, Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(900));
            paused.store(false, Ordering::SeqCst);
            tx.send(vec![0.0; 4_800]).unwrap();
            std::thread::sleep(Duration::from_millis(100));
        });
        assert!(codes.is_empty(), "{codes:?}");
    }

    #[test]
    fn file_names_are_safe() {
        assert_eq!(safe_file_name("../a/b"), "-a-b.wav");
        assert_eq!(safe_file_name("Recording 1.wav"), "Recording 1.wav");
    }
}
