//! TinyASR (https://github.com/dkaraush/tinyasr, GPL-3.0-or-later): small speech models that run
//! inside the app on the CPU, without the CrispASR engine. The library is a Rust dependency; its
//! model files are downloaded on request into `~/.agyshell/stt/models/tinyasr/`, like the other
//! local models. A language pack also needs two small shared files: Silero VAD (finds speech) and
//! tinypar (splits long text into paragraphs).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use sha2::{Digest, Sha256};

use crate::install::{self, FailCode, InstallEvent, InstallFailure, InstallStage};

pub const FAMILY: &str = "tinyasr";

/// The models are fetched at this commit, so the files always match the hashes below and the
/// library version in Cargo.toml. Moving to newer models means changing all three together.
const MODELS_BASE: &str =
    "https://raw.githubusercontent.com/dkaraush/tinyasr/39021c5372df3d311c9968583c60331e03ab097b/models";

/// One gzipped file of the TinyASR repository.
#[derive(Debug, Clone, Copy)]
struct ModelFile {
    /// Name once unpacked; the download is the same name with `.gz`.
    name: &'static str,
    /// Size and SHA-256 of the `.gz` file.
    size: u64,
    sha256: &'static str,
}

const VAD: ModelFile = ModelFile {
    name: "silero_vad.onnx",
    size: 1_936_861,
    sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
};
const PARAGRAPHS: ModelFile = ModelFile {
    name: "tinypar.tpar",
    size: 714_848,
    sha256: "e8b35212b43fd673de7fd86ced813fe44a2b126132a52b1c394d227e04917f4c",
};
const SHARED: [ModelFile; 2] = [VAD, PARAGRAPHS];

#[derive(Debug, Clone, Copy)]
pub struct Pack {
    pub id: &'static str,
    /// Codes the pack is asked for; with several, the recognizer picks one for each sentence.
    pub languages: &'static [&'static str],
    file: ModelFile,
}

pub const PACKS: &[Pack] = &[
    Pack {
        id: "tinyasr-fa",
        languages: &["fa"],
        file: ModelFile {
            name: "fa.tzf",
            size: 35_815_700,
            sha256: "aaec798b1752cac92070a21f76ade1eb5773d118990345006f92891978a81514",
        },
    },
    Pack {
        id: "tinyasr-ar",
        languages: &["ar"],
        file: ModelFile {
            name: "ar.tzf",
            size: 31_288_207,
            sha256: "5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4",
        },
    },
    Pack {
        id: "tinyasr-en-fa",
        languages: &["en", "fa"],
        file: ModelFile {
            name: "en-fa.tzf",
            size: 30_111_631,
            sha256: "026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411",
        },
    },
];

pub fn pack(id: &str) -> Option<&'static Pack> {
    PACKS.iter().find(|p| p.id == id)
}

fn dir(models: &Path) -> PathBuf {
    models.join("tinyasr")
}

impl Pack {
    pub fn file_name(&self) -> &'static str {
        self.file.name
    }

    /// What a first download fetches, shared files included.
    pub fn download_size(&self) -> u64 {
        self.file.size + SHARED.iter().map(|f| f.size).sum::<u64>()
    }

    /// Files are renamed into place only after their hash was checked, so being there is enough.
    pub fn installed(&self, models: &Path) -> bool {
        let dir = dir(models);
        dir.join(self.file.name).is_file() && SHARED.iter().all(|f| dir.join(f.name).is_file())
    }

    /// Downloads what is missing, checks it and unpacks it.
    pub fn download(
        &self,
        models: &Path,
        downloads: &Path,
        emit: install::Emit,
        cancel: &AtomicBool,
    ) -> Result<(), InstallFailure> {
        let dir = dir(models);
        fs::create_dir_all(&dir).map_err(|e| InstallFailure::new(FailCode::Write, e.to_string()))?;
        let missing: Vec<ModelFile> =
            SHARED.into_iter().chain([self.file]).filter(|f| !dir.join(f.name).is_file()).collect();
        let total: u64 = missing.iter().map(|f| f.size).sum();
        let agent = install::agent();
        emit(InstallEvent::Stage { stage: InstallStage::Download });
        let mut before = 0;
        for f in &missing {
            let url = format!("{MODELS_BASE}/{}.gz", f.name);
            let part = part_path(downloads, f);
            // One bar over all the files, not one that starts again for each.
            let whole = |ev: InstallEvent| {
                emit(match ev {
                    InstallEvent::Progress { downloaded, speed, resumed, .. } => InstallEvent::Progress {
                        downloaded: before + downloaded,
                        total: Some(total),
                        speed,
                        resumed,
                    },
                    other => other,
                })
            };
            install::download_with_retries(&agent, &url, &part, &whole, cancel)?;
            install::check_cancel(cancel)?;
            let unpacked = unpack_checked(&part, f.sha256, &dir.join(f.name));
            let _ = fs::remove_file(&part);
            unpacked.map_err(|e| e.with_host(&url))?;
            before += f.size;
        }
        Ok(())
    }

    /// Removes the pack, and the shared files once no pack is left to use them.
    pub fn remove(&self, models: &Path, downloads: &Path) -> io::Result<()> {
        let dir = dir(models);
        let target = dir.join(self.file.name);
        if target.exists() {
            fs::remove_file(&target)?;
        }
        let _ = fs::remove_file(part_path(downloads, &self.file));
        if !PACKS.iter().any(|p| dir.join(p.file.name).is_file()) {
            for f in &SHARED {
                let _ = fs::remove_file(dir.join(f.name));
                let _ = fs::remove_file(part_path(downloads, f));
            }
            let _ = fs::remove_dir(&dir);
        }
        Ok(())
    }

    /// The languages to recognize in: the chosen one if the pack has it, otherwise all of its own.
    fn run_languages(&self, chosen: Option<&str>) -> Vec<&'static str> {
        match self.languages.iter().find(|l| chosen.is_some_and(|c| c.trim().eq_ignore_ascii_case(l))) {
            Some(l) => vec![*l],
            None => self.languages.to_vec(),
        }
    }

    /// Transcribes a file on the calling thread. `progress` gets 0..=99. Stops between sentences
    /// when `cancel` is set.
    pub fn transcribe(
        &self,
        models: &Path,
        audio: &Path,
        language: Option<&str>,
        threads: Option<u32>,
        cancel: &AtomicBool,
        progress: &dyn Fn(u32),
    ) -> Result<String, String> {
        let samples: Vec<f32> = super::audio::decode_mono_16k(audio)
            .map_err(|e| format!("audio_unreadable: {e}"))?
            .into_iter()
            .map(|s| f32::from(s) / 32_768.0)
            .collect();
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }

        let dir = dir(models);
        let read = |name: &str| fs::read(dir.join(name)).map_err(|e| format!("model_missing: {name}: {e}"));
        let (asr, vad, para) = (read(self.file.name)?, read(VAD.name)?, read(PARAGRAPHS.name)?);
        let failed = |e: &str| format!("engine_failed: TinyASR: {e}");
        let mut loaded = tinyasr::Models::load(tinyasr::Files { asr: &asr, vad: &vad }).map_err(failed)?;
        drop(asr);
        loaded.set_para(Some(&para)).map_err(failed)?;
        loaded.set_threads(thread_count(threads));

        let languages = self.run_languages(language);
        let mut run = tinyasr::Transcription::new(&loaded, &samples, &languages, tinyasr::DEFAULT_BEAM);
        drop(samples); // it keeps its own copy, and an hour of audio is 230 MB
        let mut text = String::new();
        let mut last = 0;
        while let Some(words) = run.next() {
            if cancel.load(Ordering::SeqCst) {
                return Err("cancelled".into());
            }
            for w in &words {
                push_word(&mut text, &w.text, w.join);
            }
            let percent = ((run.position() / run.duration().max(0.001)) * 100.0).clamp(0.0, 99.0) as u32;
            if percent > last {
                last = percent;
                progress(percent);
            }
        }
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        Ok(text.trim().to_string())
    }
}

/// `join` words (paragraph breaks among them) are written without a space before them.
fn push_word(text: &mut String, word: &str, join: bool) {
    if !join && !text.is_empty() && !text.ends_with('\n') {
        text.push(' ');
    }
    text.push_str(word);
}

/// More than about four threads brings little, and hyperthreads slow each other down.
fn thread_count(chosen: Option<u32>) -> usize {
    match chosen.filter(|t| (1..=256).contains(t)) {
        Some(t) => t as usize,
        None => (std::thread::available_parallelism().map_or(1, |n| n.get()) / 2).clamp(1, 4),
    }
}

fn part_path(downloads: &Path, f: &ModelFile) -> PathBuf {
    downloads.join(format!("tinyasr-{}.gz.part", f.name))
}

/// Unpacks `gz` to `target` if its SHA-256 is the expected one.
fn unpack_checked(gz: &Path, sha256: &str, target: &Path) -> Result<(), InstallFailure> {
    let write = |e: io::Error| InstallFailure::new(FailCode::Write, e.to_string());
    let mut hasher = Sha256::new();
    io::copy(&mut fs::File::open(gz).map_err(write)?, &mut hasher).map_err(write)?;
    let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if got != sha256 {
        return Err(InstallFailure::new(FailCode::Checksum, format!("expected {sha256}, got {got}")));
    }
    let staging = target.with_extension("unpacking");
    let unpack = || -> io::Result<()> {
        let mut from = flate2::read::GzDecoder::new(io::BufReader::new(fs::File::open(gz)?));
        let mut to = fs::File::create(&staging)?;
        io::copy(&mut from, &mut to)?;
        to.sync_all()?;
        drop(to);
        fs::rename(&staging, target)
    };
    unpack().map_err(|e| {
        let _ = fs::remove_file(&staging);
        InstallFailure::new(FailCode::Extract, e.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("agyshell-tinyasr-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn languages_follow_the_choice_only_when_the_pack_has_it() {
        let both = pack("tinyasr-en-fa").unwrap();
        assert_eq!(both.run_languages(Some("FA")), ["fa"]);
        assert_eq!(both.run_languages(None), ["en", "fa"]);
        assert_eq!(both.run_languages(Some("tr")), ["en", "fa"]);
        assert_eq!(pack("tinyasr-ar").unwrap().run_languages(Some("fa")), ["ar"]);
    }

    #[test]
    fn words_and_paragraphs_are_joined() {
        let mut t = String::new();
        for (w, join) in [("سلام", false), ("بر", false), ("شما.", false), ("\n\n", true), ("بعد", false)] {
            push_word(&mut t, w, join);
        }
        assert_eq!(t, "سلام بر شما.\n\nبعد");
    }

    #[test]
    fn a_wrong_download_is_refused_and_a_right_one_unpacked() {
        let d = scratch("unpack");
        let gz = d.join("x.gz");
        let mut enc = flate2::write::GzEncoder::new(fs::File::create(&gz).unwrap(), flate2::Compression::fast());
        enc.write_all(b"model").unwrap();
        enc.finish().unwrap();
        let target = d.join("x.bin");

        let err = unpack_checked(&gz, &"0".repeat(64), &target).unwrap_err();
        assert_eq!(err.code, FailCode::Checksum);
        assert!(!target.exists());

        let sha: String = Sha256::digest(fs::read(&gz).unwrap()).iter().map(|b| format!("{b:02x}")).collect();
        unpack_checked(&gz, &sha, &target).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"model");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn shared_files_stay_until_the_last_pack_goes() {
        let d = scratch("remove");
        let files = dir(&d);
        fs::create_dir_all(&files).unwrap();
        for name in ["fa.tzf", "ar.tzf", VAD.name, PARAGRAPHS.name] {
            fs::write(files.join(name), b"x").unwrap();
        }
        let (fa, ar) = (pack("tinyasr-fa").unwrap(), pack("tinyasr-ar").unwrap());
        assert!(fa.installed(&d) && ar.installed(&d));
        fa.remove(&d, &d).unwrap();
        assert!(!fa.installed(&d) && ar.installed(&d));
        ar.remove(&d, &d).unwrap();
        assert!(!files.exists());
        let _ = fs::remove_dir_all(&d);
    }

    /// Downloads the Arabic pack and transcribes the WAV in `TINYASR_TEST_WAV`:
    /// `TINYASR_TEST_WAV=/path/ar.wav cargo test -- --ignored tinyasr`
    #[test]
    #[ignore = "downloads about 34 MB"]
    fn downloads_and_transcribes() {
        let Some(wav) = std::env::var_os("TINYASR_TEST_WAV") else { return };
        let d = scratch("real");
        let p = pack("tinyasr-ar").unwrap();
        let cancel = AtomicBool::new(false);
        p.download(&d, &d, &|_| {}, &cancel).unwrap();
        assert!(p.installed(&d));
        let text = p.transcribe(&d, Path::new(&wav), None, None, &cancel, &|_| {}).unwrap();
        println!("{text}");
        assert!(!text.is_empty());
        let _ = fs::remove_dir_all(&d);
    }
}
