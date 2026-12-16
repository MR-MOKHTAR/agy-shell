//! Gets an audio file ready for a speech-to-text service: passes it through when the service
//! takes it as it is, and otherwise decodes it (symphonia, pure Rust) to 16 kHz mono WAV,
//! split into parts when the service has a size limit (Groq: 25 MB).

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{CODEC_TYPE_NULL, DecoderOptions};
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use super::Target;

pub const RATE: u32 = 16_000;
/// About 10 minutes of 16 kHz 16-bit mono (≈19 MB), under Groq's 25 MB limit.
const GROQ_PART_SECS: u32 = 600;
/// A split point is moved to the quietest spot within this many seconds of the target.
const SPLIT_SEARCH_SECS: u32 = 8;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedPart {
    pub path: String,
    pub mime: String,
    /// Where this part starts in the original, in seconds.
    pub offset_secs: f64,
    /// True for files made here, which the caller releases when done.
    pub temp: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    pub parts: Vec<PreparedPart>,
    pub duration_secs: Option<f64>,
    pub size_bytes: u64,
}

fn ext_of(path: &Path) -> String {
    path.extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

pub fn mime_for(ext: &str) -> &'static str {
    match ext {
        "wav" => "audio/wav",
        "mp3" | "mpga" | "mpeg" => "audio/mp3",
        "flac" => "audio/flac",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "aac" => "audio/aac",
        "aif" | "aiff" => "audio/aiff",
        "m4a" => "audio/mp4",
        "mp4" => "video/mp4",
        "webm" => "audio/webm",
        _ => "application/octet-stream",
    }
}

/// Formats each target reads as they are.
fn passes(target: Target, ext: &str) -> bool {
    match target {
        // Gemini's documented audio types.
        Target::Gemini => matches!(ext, "wav" | "mp3" | "aif" | "aiff" | "aac" | "ogg" | "oga" | "opus" | "flac"),
        Target::Groq => matches!(
            ext,
            "flac" | "mp3" | "mp4" | "mpeg" | "mpga" | "m4a" | "ogg" | "oga" | "opus" | "wav" | "webm"
        ),
        // Cohere's documented types; others are turned into WAV.
        Target::Cohere => matches!(ext, "flac" | "mp3" | "mpeg" | "mpga" | "ogg" | "oga" | "opus" | "wav"),
        // CrispASR decodes these itself; m4a/mp4 need a decoder its release builds leave out.
        Target::Local => matches!(ext, "wav" | "flac" | "mp3" | "ogg" | "oga" | "opus" | "webm"),
    }
}

pub fn prepare(path: &Path, target: Target) -> Result<Prepared, String> {
    let meta = fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("{}: not a file", path.display()));
    }
    let size = meta.len();
    let ext = ext_of(path);
    // Groq and Cohere both take at most 25 MB a request.
    let limited = matches!(target, Target::Groq | Target::Cohere);
    let fits = !limited || size <= super::remote::GROQ_MAX_BYTES - 512 * 1024;
    let duration = probe_duration(path);

    if passes(target, &ext) && fits {
        return Ok(Prepared {
            parts: vec![PreparedPart {
                path: path.to_string_lossy().to_string(),
                mime: mime_for(&ext).to_string(),
                offset_secs: 0.0,
                temp: false,
            }],
            duration_secs: duration,
            size_bytes: size,
        });
    }

    let samples = decode_mono_16k(path).map_err(|e| format!("decode_failed: {e}"))?;
    if samples.is_empty() {
        return Err("decode_failed: no audio".into());
    }
    let tmp = super::tmp_dir().ok_or("no home folder")?;
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let stem = format!(
        "a{:x}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    let ranges = if limited {
        split_points(&samples, GROQ_PART_SECS * RATE, SPLIT_SEARCH_SECS * RATE)
    } else {
        vec![(0, samples.len())]
    };
    let mut parts = Vec::new();
    for (i, (a, b)) in ranges.iter().enumerate() {
        let out = tmp.join(format!("{stem}-{i}.wav"));
        write_wav(&out, &samples[*a..*b]).map_err(|e| format!("{}: {e}", out.display()))?;
        parts.push(PreparedPart {
            path: out.to_string_lossy().to_string(),
            mime: "audio/wav".into(),
            offset_secs: *a as f64 / RATE as f64,
            temp: true,
        });
    }
    Ok(Prepared {
        parts,
        duration_secs: Some(samples.len() as f64 / RATE as f64),
        size_bytes: size,
    })
}

/// Duration from the container header, without decoding.
pub fn probe_duration(path: &Path) -> Option<f64> {
    let file = File::open(path).ok()?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    let ext = ext_of(path);
    if !ext.is_empty() {
        hint.with_extension(&ext);
    }
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .ok()?;
    let track = probed.format.default_track()?;
    let p = &track.codec_params;
    let frames = p.n_frames?;
    if let Some(tb) = p.time_base {
        let t = tb.calc_time(frames);
        return Some(t.seconds as f64 + t.frac);
    }
    p.sample_rate.map(|r| frames as f64 / r as f64)
}

/// Linear resampler with a box filter in front, enough for speech recognition.
struct Resampler {
    step: f64,
    width: usize,
    pos: f64,
    pending: Vec<f32>,
}

impl Resampler {
    fn new(from: u32) -> Self {
        let step = from as f64 / RATE as f64;
        Self {
            step,
            width: (step.floor() as usize).max(1),
            pos: 0.0,
            pending: Vec::new(),
        }
    }

    fn push(&mut self, input: &[f32], out: &mut Vec<i16>) {
        self.pending.extend_from_slice(input);
        let need = self.width.max(2);
        while (self.pos as usize) + need <= self.pending.len() {
            let i = self.pos as usize;
            let v = if self.width > 1 {
                self.pending[i..i + self.width].iter().sum::<f32>() / self.width as f32
            } else {
                let f = (self.pos - i as f64) as f32;
                self.pending[i] * (1.0 - f) + self.pending[i + 1] * f
            };
            out.push((v.clamp(-1.0, 1.0) * 32767.0) as i16);
            self.pos += self.step;
        }
        let used = (self.pos as usize).min(self.pending.len());
        self.pending.drain(..used);
        self.pos -= used as f64;
    }
}

pub fn decode_mono_16k(path: &Path) -> Result<Vec<i16>, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    let ext = ext_of(path);
    if !ext.is_empty() {
        hint.with_extension(&ext);
    }
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("unsupported format: {e}"))?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL && t.codec_params.sample_rate.is_some())
        .ok_or("no audio track")?;
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("unsupported codec: {e}"))?;

    let mut out: Vec<i16> = Vec::new();
    let mut resampler: Option<Resampler> = None;
    let mut sample_buf: Option<SampleBuffer<f32>> = None;
    let mut mono: Vec<f32> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymError::ResetRequired) => break,
            Err(e) => {
                if out.is_empty() {
                    return Err(e.to_string());
                }
                break;
            }
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            // A damaged packet is skipped, as players do.
            Err(SymError::DecodeError(_)) | Err(SymError::IoError(_)) => continue,
            Err(e) => return Err(e.to_string()),
        };
        let spec = *decoded.spec();
        let channels = spec.channels.count().max(1);
        let buf = sample_buf.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
        if buf.capacity() < decoded.capacity() * channels {
            *buf = SampleBuffer::new(decoded.capacity() as u64, spec);
        }
        buf.copy_interleaved_ref(decoded);
        mono.clear();
        mono.extend(
            buf.samples()
                .chunks(channels)
                .map(|f| f.iter().sum::<f32>() / channels as f32),
        );
        let r = resampler.get_or_insert_with(|| Resampler::new(spec.rate));
        r.push(&mono, &mut out);
    }
    Ok(out)
}

/// Cuts `samples` into ranges of about `part` samples, each cut moved to the quietest 50 ms
/// within `search` samples of the target so words are not split.
pub fn split_points(samples: &[i16], part: u32, search: u32) -> Vec<(usize, usize)> {
    let part = part as usize;
    let search = search as usize;
    let win = (RATE as usize) / 20;
    let mut out = Vec::new();
    let mut start = 0usize;
    while samples.len() - start > part + part / 10 {
        let target = start + part;
        let lo = target.saturating_sub(search).max(start + win);
        let hi = (target + search).min(samples.len() - win);
        let mut best = target;
        let mut best_energy = u64::MAX;
        let mut i = lo;
        while i + win <= hi {
            let e: u64 = samples[i..i + win].iter().map(|s| (*s as i64).unsigned_abs()).sum();
            if e < best_energy {
                best_energy = e;
                best = i + win / 2;
            }
            i += win / 2;
        }
        out.push((start, best));
        start = best;
    }
    out.push((start, samples.len()));
    out
}

pub fn write_wav(path: &PathBuf, samples: &[i16]) -> std::io::Result<()> {
    let mut w = BufWriter::new(File::create(path)?);
    let data_len = (samples.len() * 2) as u32;
    w.write_all(b"RIFF")?;
    w.write_all(&(36 + data_len).to_le_bytes())?;
    w.write_all(b"WAVEfmt ")?;
    w.write_all(&16u32.to_le_bytes())?;
    w.write_all(&1u16.to_le_bytes())?; // PCM
    w.write_all(&1u16.to_le_bytes())?; // mono
    w.write_all(&RATE.to_le_bytes())?;
    w.write_all(&(RATE * 2).to_le_bytes())?;
    w.write_all(&2u16.to_le_bytes())?;
    w.write_all(&16u16.to_le_bytes())?;
    w.write_all(b"data")?;
    w.write_all(&data_len.to_le_bytes())?;
    for s in samples {
        w.write_all(&s.to_le_bytes())?;
    }
    w.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(rate: u32, secs: f32) -> Vec<f32> {
        (0..(rate as f32 * secs) as usize)
            .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5)
            .collect()
    }

    #[test]
    fn resampler_keeps_duration() {
        for rate in [8_000u32, 16_000, 22_050, 44_100, 48_000] {
            let input = tone(rate, 3.0);
            let mut r = Resampler::new(rate);
            let mut out = Vec::new();
            for chunk in input.chunks(1152) {
                r.push(chunk, &mut out);
            }
            let secs = out.len() as f64 / RATE as f64;
            assert!((secs - 3.0).abs() < 0.01, "{rate}: {secs}");
            assert!(out.iter().any(|s| s.abs() > 10_000), "{rate}: signal lost");
        }
    }

    #[test]
    fn wav_roundtrip_and_decode() {
        let dir = std::env::temp_dir().join(format!("agyshell-audio-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("t.wav");
        let samples: Vec<i16> = tone(RATE, 2.0).iter().map(|v| (v * 32767.0) as i16).collect();
        write_wav(&p, &samples).unwrap();
        let back = decode_mono_16k(&p).unwrap();
        assert!((back.len() as i64 - samples.len() as i64).abs() < 32);
        let d = probe_duration(&p).unwrap();
        assert!((d - 2.0).abs() < 0.01);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn splits_at_quiet_points() {
        // 25 s of tone with a silent gap at 10.5 s; parts of 10 s, search ±2 s.
        let mut s: Vec<i16> = tone(RATE, 25.0).iter().map(|v| (v * 20000.0) as i16).collect();
        let gap = (10.5 * RATE as f32) as usize;
        for v in &mut s[gap..gap + 1600] {
            *v = 0;
        }
        let r = split_points(&s, 10 * RATE, 2 * RATE);
        assert_eq!(r.len(), 3);
        assert_eq!(r[0].0, 0);
        let cut = r[0].1 as f64 / RATE as f64;
        assert!((cut - 10.55).abs() < 0.06, "cut at {cut}");
        assert_eq!(r[2].1, s.len());
        // A short file is one part.
        assert_eq!(split_points(&s[..RATE as usize * 5], 10 * RATE, 2 * RATE).len(), 1);
    }
}
