//! Embedded Agent Skills installer for `agy`.
//!
//! Ships the `bookish-correction` skill (SKILL.md + 9 reference modules)
//! compiled into the binary and installs/updates it into
//! `~/.agents/skills/bookish-correction/` when managed by AgyShell.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

const SKILL_NAME: &str = "bookish-correction";
const MARKER_FILE: &str = ".agyshell-managed";

const BOOKISH_CORRECTION_FILES: &[(&str, &str)] = &[
    (
        "SKILL.md",
        include_str!("../resources/skills/bookish-correction/SKILL.md"),
    ),
    (
        "references/eloquence.md",
        include_str!("../resources/skills/bookish-correction/references/eloquence.md"),
    ),
    (
        "references/failure-modes.md",
        include_str!("../resources/skills/bookish-correction/references/failure-modes.md"),
    ),
    (
        "references/formatting-contract.md",
        include_str!("../resources/skills/bookish-correction/references/formatting-contract.md"),
    ),
    (
        "references/hawza-structure.md",
        include_str!("../resources/skills/bookish-correction/references/hawza-structure.md"),
    ),
    (
        "references/oral-to-written.md",
        include_str!("../resources/skills/bookish-correction/references/oral-to-written.md"),
    ),
    (
        "references/orthography.md",
        include_str!("../resources/skills/bookish-correction/references/orthography.md"),
    ),
    (
        "references/quran-hadith.md",
        include_str!("../resources/skills/bookish-correction/references/quran-hadith.md"),
    ),
    (
        "references/recomposition.md",
        include_str!("../resources/skills/bookish-correction/references/recomposition.md"),
    ),
    (
        "references/stt-repair.md",
        include_str!("../resources/skills/bookish-correction/references/stt-repair.md"),
    ),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillsInfo {
    pub dir: String,
    pub installed: bool,
    pub updated: bool,
    pub managed: bool,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Deterministic 128-bit FNV-1a hash over all embedded skill paths and contents.
fn content_hash(files: &[(&str, &str)]) -> String {
    const OFFSET: u128 = 0x6c62_272e_07bb_0142_62b8_2175_6295_c58d;
    const PRIME: u128 = 0x0000_0000_0100_0000_0000_0000_0000_013b;
    let mut h: u128 = OFFSET;
    for (rel_path, body) in files {
        for &b in rel_path.as_bytes() {
            h ^= u128::from(b);
            h = h.wrapping_mul(PRIME);
        }
        h ^= 0xff;
        h = h.wrapping_mul(PRIME);
        for &b in body.as_bytes() {
            h ^= u128::from(b);
            h = h.wrapping_mul(PRIME);
        }
        h ^= 0xfe;
        h = h.wrapping_mul(PRIME);
    }
    format!("v1:{h:032x}")
}

fn write_skill_files(skill_dir: &Path, hash: &str) -> Result<(), String> {
    fs::create_dir_all(skill_dir)
        .map_err(|e| format!("Failed to create skill directory {}: {e}", skill_dir.display()))?;
    for (rel, content) in BOOKISH_CORRECTION_FILES {
        let dest = skill_dir.join(rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
        }
        fs::write(&dest, content)
            .map_err(|e| format!("Failed to write {}: {e}", dest.display()))?;
    }
    let marker_path = skill_dir.join(MARKER_FILE);
    fs::write(&marker_path, format!("{hash}\n"))
        .map_err(|e| format!("Failed to write marker {}: {e}", marker_path.display()))?;
    Ok(())
}

pub fn ensure_skills_in(home: &Path) -> Result<SkillsInfo, String> {
    let skill_dir = home.join(".agents").join("skills").join(SKILL_NAME);
    let dir = skill_dir.display().to_string();
    let marker_path = skill_dir.join(MARKER_FILE);
    let hash = content_hash(BOOKISH_CORRECTION_FILES);

    if !skill_dir.exists() {
        write_skill_files(&skill_dir, &hash)?;
        return Ok(SkillsInfo {
            dir,
            installed: true,
            updated: false,
            managed: true,
        });
    }

    if !marker_path.is_file() {
        return Ok(SkillsInfo {
            dir,
            installed: false,
            updated: false,
            managed: false,
        });
    }

    let existing_hash = fs::read_to_string(&marker_path)
        .map_err(|e| format!("Failed to read marker {}: {e}", marker_path.display()))?;
    if existing_hash.trim() == hash {
        return Ok(SkillsInfo {
            dir,
            installed: false,
            updated: false,
            managed: true,
        });
    }

    write_skill_files(&skill_dir, &hash)?;
    Ok(SkillsInfo {
        dir,
        installed: false,
        updated: true,
        managed: true,
    })
}

#[tauri::command]
pub fn ensure_skills() -> Result<SkillsInfo, String> {
    let home = home_dir().ok_or_else(|| "Could not determine user home directory".to_string())?;
    ensure_skills_in(&home)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct TempHome(PathBuf);

    impl TempHome {
        fn new(label: &str) -> Self {
            static COUNTER: AtomicUsize = AtomicUsize::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let pid = std::process::id();
            let dir = std::env::temp_dir().join(format!("agyshell-skills-test-{pid}-{n}-{label}"));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("create temp home");
            Self(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempHome {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn fresh_install_writes_all_files_and_marker() {
        let tmp = TempHome::new("fresh");
        let info = ensure_skills_in(tmp.path()).expect("fresh install");
        let expected_dir = tmp.path().join(".agents").join("skills").join(SKILL_NAME);

        assert_eq!(info.dir, expected_dir.display().to_string());
        assert!(info.installed);
        assert!(!info.updated);
        assert!(info.managed);

        for (rel, content) in BOOKISH_CORRECTION_FILES {
            let written = fs::read_to_string(expected_dir.join(rel)).expect("read installed file");
            assert_eq!(written, *content);
        }
        let marker = fs::read_to_string(expected_dir.join(MARKER_FILE)).expect("read marker");
        assert_eq!(marker.trim(), content_hash(BOOKISH_CORRECTION_FILES));
    }

    #[test]
    fn noop_when_marker_hash_matches() {
        let tmp = TempHome::new("noop");
        let first = ensure_skills_in(tmp.path()).expect("first install");
        assert!(first.installed);

        let second = ensure_skills_in(tmp.path()).expect("second run");
        assert_eq!(second.dir, first.dir);
        assert!(!second.installed);
        assert!(!second.updated);
        assert!(second.managed);
    }

    #[test]
    fn updates_when_marker_hash_differs() {
        let tmp = TempHome::new("update");
        let first = ensure_skills_in(tmp.path()).expect("first install");
        let skill_dir = PathBuf::from(&first.dir);

        fs::write(skill_dir.join("SKILL.md"), "outdated content").expect("corrupt skill");
        fs::write(skill_dir.join(MARKER_FILE), "v1:00000000000000000000000000000000\n")
            .expect("write old marker");

        let second = ensure_skills_in(tmp.path()).expect("update run");
        assert_eq!(second.dir, first.dir);
        assert!(!second.installed);
        assert!(second.updated);
        assert!(second.managed);

        let restored = fs::read_to_string(skill_dir.join("SKILL.md")).expect("read restored skill");
        assert_eq!(restored, BOOKISH_CORRECTION_FILES[0].1);
        let marker = fs::read_to_string(skill_dir.join(MARKER_FILE)).expect("read updated marker");
        assert_eq!(marker.trim(), content_hash(BOOKISH_CORRECTION_FILES));
    }

    #[test]
    fn skips_existing_unmanaged_directory() {
        let tmp = TempHome::new("unmanaged");
        let skill_dir = tmp.path().join(".agents").join("skills").join(SKILL_NAME);
        fs::create_dir_all(&skill_dir).expect("create custom skill dir");
        fs::write(skill_dir.join("SKILL.md"), "user custom skill").expect("write custom skill");

        let info = ensure_skills_in(tmp.path()).expect("unmanaged run");
        assert_eq!(info.dir, skill_dir.display().to_string());
        assert!(!info.installed);
        assert!(!info.updated);
        assert!(!info.managed);

        let custom = fs::read_to_string(skill_dir.join("SKILL.md")).expect("read custom skill");
        assert_eq!(custom, "user custom skill");
        assert!(!skill_dir.join(MARKER_FILE).exists());
    }
}
