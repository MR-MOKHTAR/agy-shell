//! Old microphone recordings are let go after a while, so they do not pile up on the disk.
//!
//! A recording is 16 kHz, 16-bit mono WAV: about 1.9 MB a minute, 115 MB an hour. Only files the
//! app named itself (`Recording … .wav`) in the recordings folder are touched; anything else the
//! person keeps there stays. A file is old when it was last written more than the chosen number
//! of days ago, so a recording in progress is never old.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;

const DIR_NAME: &str = "Scribely Studio Recordings";
/// The folder's name up to 0.6.8, when the app was called AgyShell.
const LEGACY_DIR_NAME: &str = "AgyShell Recordings";

/// The default recordings folder in the person's music folder. Whoever already has the folder
/// from before the app's new name keeps it: saved chats point at the files in it, and one folder
/// is easier to find and to clean up than two.
pub fn default_dir_in(audio_dir: &Path) -> PathBuf {
    let legacy = audio_dir.join(LEGACY_DIR_NAME);
    if legacy.is_dir() { legacy } else { audio_dir.join(DIR_NAME) }
}

/// What the recordings folder holds after a clean-up.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    /// Recordings left and their size in bytes.
    pub count: u64,
    pub bytes: u64,
    /// Recordings deleted now and the bytes freed.
    pub deleted: u64,
    pub freed: u64,
}

/// A file the app recorded: `Recording 2026-12-11 21-40-05.wav`, maybe with ` (2)` added.
pub fn is_recording(name: &str) -> bool {
    name.starts_with("Recording ") && name.to_ascii_lowercase().ends_with(".wav")
}

/// Deletes the app's recordings in `dir` last written more than `keep_days` days before `now`
/// (0: none is deleted) and counts the rest. A folder that does not exist yet holds nothing.
pub fn clean(dir: &Path, keep_days: u32, now: SystemTime) -> Usage {
    let mut u = Usage::default();
    let Ok(entries) = fs::read_dir(dir) else { return u };
    let limit = Duration::from_secs(u64::from(keep_days) * 86_400);
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !is_recording(name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        let age = meta.modified().ok().and_then(|m| now.duration_since(m).ok()).unwrap_or_default();
        if keep_days > 0 && age > limit && fs::remove_file(entry.path()).is_ok() {
            u.deleted += 1;
            u.freed += meta.len();
            continue;
        }
        u.count += 1;
        u.bytes += meta.len();
    }
    u
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_apps_recordings_count() {
        assert!(is_recording("Recording 2026-12-11 21-40-05.wav"));
        assert!(is_recording("Recording 2026-12-11 21-40-05 (2).WAV"));
        assert!(!is_recording("lesson.wav"));
        assert!(!is_recording("Recording 2026-12-11.mp3"));
    }

    #[test]
    fn an_existing_recordings_folder_keeps_its_old_name() {
        let music = std::env::temp_dir().join(format!("agy-rec-dir-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&music);
        fs::create_dir_all(&music).unwrap();
        assert_eq!(default_dir_in(&music), music.join("Scribely Studio Recordings"));
        fs::create_dir_all(music.join("AgyShell Recordings")).unwrap();
        assert_eq!(default_dir_in(&music), music.join("AgyShell Recordings"));
        let _ = fs::remove_dir_all(&music);
    }

    #[test]
    fn old_recordings_are_deleted_and_others_kept() {
        let dir = std::env::temp_dir().join(format!("agy-rec-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for name in ["Recording a.wav", "Recording b.wav", "lesson.wav"] {
            fs::write(dir.join(name), vec![0u8; 100]).unwrap();
        }
        let now = SystemTime::now();
        // Nothing is old yet, and 0 days keeps everything.
        assert_eq!(clean(&dir, 7, now), Usage { count: 2, bytes: 200, deleted: 0, freed: 0 });
        let later = now + Duration::from_secs(8 * 86_400);
        assert_eq!(clean(&dir, 0, later), Usage { count: 2, bytes: 200, deleted: 0, freed: 0 });
        // Eight days on, a week's limit deletes both recordings and leaves the other file.
        assert_eq!(clean(&dir, 7, later), Usage { count: 0, bytes: 0, deleted: 2, freed: 200 });
        assert!(dir.join("lesson.wav").exists());
        assert_eq!(clean(&dir.join("missing"), 7, later), Usage::default());
        let _ = fs::remove_dir_all(&dir);
    }
}
