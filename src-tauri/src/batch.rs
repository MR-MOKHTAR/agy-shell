//! Folder scanning, audio/document metadata inspection, PDF analysis/splitting,
//! and plain-text extraction for batch transcription and translation workflows.

use std::cmp::Ordering;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use lofty::config::ParseOptions;
use lofty::file::AudioFile;
use lofty::probe::Probe;
use lopdf::Document;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::Manager;
use zip::ZipArchive;

const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "wav", "m4a", "ogg", "oga", "opus", "flac", "aac", "webm", "mp4", "amr", "wma",
];
const TEXT_EXTENSIONS: &[&str] = &["txt", "md", "markdown", "srt", "vtt", "text"];
const PDF_EXTENSIONS: &[&str] = &["pdf"];
const DOCX_EXTENSIONS: &[&str] = &["docx"];

const MAX_RECURSIVE_DEPTH: usize = 8;
const MAX_MATCHING_FILES: usize = 2000;
const MAX_PDF_PARSE_BYTES: u64 = 300 * 1024 * 1024;
const PDF_SAMPLE_PAGES: usize = 12;
const SCANNED_PDF_WORDS_PER_PAGE_THRESHOLD: f64 = 20.0;
const PDF_CHUNKS_SUBDIR: &str = "pdf-chunks";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedFile {
    pub path: String,
    pub name: String,
    pub rel_dir: String,
    pub ext: String,
    pub kind: String,
    pub size: u64,
    pub modified: Option<u64>,
    pub duration_secs: Option<f64>,
    pub pages: Option<u32>,
    pub words: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedFile {
    pub path: String,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root: String,
    pub files: Vec<ScannedFile>,
    pub skipped: Vec<SkippedFile>,
    pub total_size: u64,
    pub total_duration_secs: f64,
    pub total_pages: u64,
    pub total_words: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub pages: u32,
    pub encrypted: bool,
    pub has_text: bool,
    pub words_estimate: Option<u64>,
    pub words_per_page: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ScanKind {
    Audio,
    Documents,
}

impl ScanKind {
    fn parse(s: &str) -> Result<Self, String> {
        match s {
            "audio" => Ok(Self::Audio),
            "documents" => Ok(Self::Documents),
            _ => Err(format!("نوع اسکن نامعتبر است: {s}")),
        }
    }
}

fn extension_lower(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default()
}

fn classify_extension(ext: &str) -> Option<&'static str> {
    if AUDIO_EXTENSIONS.contains(&ext) {
        Some("audio")
    } else if PDF_EXTENSIONS.contains(&ext) {
        Some("pdf")
    } else if TEXT_EXTENSIONS.contains(&ext) {
        Some("text")
    } else if DOCX_EXTENSIONS.contains(&ext) {
        Some("docx")
    } else {
        None
    }
}

fn matches_scan_kind(file_kind: &str, scan_kind: ScanKind) -> bool {
    match scan_kind {
        ScanKind::Audio => file_kind == "audio",
        ScanKind::Documents => matches!(file_kind, "pdf" | "text" | "docx"),
    }
}

fn modified_ms(meta: &std::fs::Metadata) -> Option<u64> {
    meta.modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

/// Natural sort comparison: ASCII digit runs are compared numerically without
/// overflow; all other characters are compared case-insensitively, with a final
/// lexicographical tie-breaker to preserve strict total ordering.
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut ai = a.char_indices().peekable();
    let mut bi = b.char_indices().peekable();

    while let (Some(&(a_idx, ac)), Some(&(b_idx, bc))) = (ai.peek(), bi.peek()) {
        if ac.is_ascii_digit() && bc.is_ascii_digit() {
            let a_end = consume_digits(a, &mut ai, a_idx);
            let b_end = consume_digits(b, &mut bi, b_idx);
            let a_num = &a[a_idx..a_end];
            let b_num = &b[b_idx..b_end];

            let a_trimmed = a_num.trim_start_matches('0');
            let b_trimmed = b_num.trim_start_matches('0');

            let ord = a_trimmed
                .len()
                .cmp(&b_trimmed.len())
                .then_with(|| a_trimmed.cmp(b_trimmed));
            if ord != Ordering::Equal {
                return ord;
            }
        } else {
            ai.next();
            bi.next();
            let ord = ac.to_lowercase().cmp(bc.to_lowercase());
            if ord != Ordering::Equal {
                return ord;
            }
        }
    }

    match (ai.peek(), bi.peek()) {
        (Some(_), None) => Ordering::Greater,
        (None, Some(_)) => Ordering::Less,
        (None, None) => a.cmp(b),
        (Some(_), Some(_)) => unreachable!(),
    }
}

fn consume_digits(
    s: &str,
    iter: &mut std::iter::Peekable<std::str::CharIndices<'_>>,
    start: usize,
) -> usize {
    let mut end = start;
    while let Some(&(idx, c)) = iter.peek() {
        if c.is_ascii_digit() {
            end = idx + c.len_utf8();
            iter.next();
        } else {
            break;
        }
    }
    let _ = s;
    end
}

fn read_audio_duration(path: &Path) -> Option<f64> {
    let options = ParseOptions::new()
        .read_properties(true)
        .read_tags(false)
        .read_cover_art(false);

    let probe = Probe::open(path).ok()?.options(options);
    let tagged = match probe.read() {
        Ok(file) => file,
        Err(_) => Probe::open(path)
            .ok()?
            .options(options)
            .guess_file_type()
            .ok()?
            .read()
            .ok()?,
    };

    let secs = tagged.properties().duration().as_secs_f64();
    if secs > 0.0 && secs.is_finite() {
        Some(secs)
    } else {
        None
    }
}

fn count_words(text: &str) -> u64 {
    text.split_whitespace().count() as u64
}

fn sample_page_numbers(all_pages: &[u32], max_samples: usize) -> Vec<u32> {
    let total = all_pages.len();
    if total == 0 || max_samples == 0 {
        return Vec::new();
    }
    if total <= max_samples {
        return all_pages.to_vec();
    }
    if max_samples == 1 {
        return vec![all_pages[0]];
    }

    let mut out = Vec::with_capacity(max_samples);
    for i in 0..max_samples {
        let idx = (i * (total - 1)) / (max_samples - 1);
        out.push(all_pages[idx]);
    }
    out
}

fn inspect_pdf_sync(path: &Path) -> Result<PdfInfo, String> {
    let doc = match Document::load(path) {
        Ok(doc) => doc,
        Err(
            lopdf::Error::InvalidPassword
            | lopdf::Error::Decryption(_)
            | lopdf::Error::AlreadyEncrypted,
        ) => {
            let pages = Document::load_metadata(path)
                .map(|m| m.page_count)
                .unwrap_or(0);
            return Ok(PdfInfo {
                pages,
                encrypted: true,
                has_text: false,
                words_estimate: None,
                words_per_page: None,
            });
        }
        Err(e) => return Err(format!("خواندن فایل PDF ناموفق بود: {e}")),
    };

    if doc.is_encrypted() {
        let pages = doc.get_pages().len() as u32;
        return Ok(PdfInfo {
            pages,
            encrypted: true,
            has_text: false,
            words_estimate: None,
            words_per_page: None,
        });
    }

    let page_numbers: Vec<u32> = doc.get_pages().keys().copied().collect();
    let pages = page_numbers.len() as u32;
    if pages == 0 {
        return Ok(PdfInfo {
            pages: 0,
            encrypted: false,
            has_text: false,
            words_estimate: None,
            words_per_page: None,
        });
    }

    let sample = sample_page_numbers(&page_numbers, PDF_SAMPLE_PAGES);
    let mut sample_words: u64 = 0;
    for page_num in &sample {
        if let Ok(text) = doc.extract_text(&[*page_num]) {
            sample_words = sample_words.saturating_add(count_words(&text));
        }
    }

    let avg = sample_words as f64 / sample.len() as f64;
    if avg < SCANNED_PDF_WORDS_PER_PAGE_THRESHOLD {
        Ok(PdfInfo {
            pages,
            encrypted: false,
            has_text: false,
            words_estimate: None,
            words_per_page: None,
        })
    } else {
        let estimate = (avg * pages as f64).round() as u64;
        Ok(PdfInfo {
            pages,
            encrypted: false,
            has_text: true,
            words_estimate: Some(estimate),
            words_per_page: Some(avg),
        })
    }
}

enum FileInspection {
    File(ScannedFile),
    EncryptedPdf,
}

fn inspect_matched_file(
    path: &Path,
    name: String,
    rel_dir: String,
    ext: String,
    file_kind: &'static str,
    meta: &std::fs::Metadata,
    skip_encrypted_pdf: bool,
) -> FileInspection {
    let size = meta.len();
    let modified = modified_ms(meta);
    let mut duration_secs = None;
    let mut pages = None;
    let mut words = None;

    match file_kind {
        "audio" => {
            if size > 0 {
                duration_secs = read_audio_duration(path);
            }
        }
        "pdf" => {
            if size > 0 && size <= MAX_PDF_PARSE_BYTES {
                if let Ok(info) = inspect_pdf_sync(path) {
                    if info.encrypted && skip_encrypted_pdf {
                        return FileInspection::EncryptedPdf;
                    }
                    if info.pages > 0 {
                        pages = Some(info.pages);
                    }
                    words = info.words_estimate;
                }
            }
        }
        "text" | "docx" => {
            if size > 0 {
                if let Ok(text) = read_document_text_sync(path) {
                    words = Some(count_words(&text));
                }
            }
        }
        _ => {}
    }

    FileInspection::File(ScannedFile {
        path: path.to_string_lossy().into_owned(),
        name,
        rel_dir,
        ext,
        kind: file_kind.to_string(),
        size,
        modified,
        duration_secs,
        pages,
        words,
    })
}

fn scan_folder_sync(root: &Path, scan_kind: ScanKind, recursive: bool) -> Result<ScanResult, String> {
    let root_meta = std::fs::metadata(root)
        .map_err(|e| format!("پوشه پیدا نشد یا قابل دسترسی نیست: {e}"))?;
    if !root_meta.is_dir() {
        return Err("مسیر انتخاب‌شده یک پوشه نیست".to_string());
    }
    // Verify the root directory itself can be listed.
    let _ = std::fs::read_dir(root)
        .map_err(|e| format!("امکان خواندن پوشه وجود ندارد: {e}"))?;

    let mut files = Vec::new();
    let mut skipped = Vec::new();
    let mut truncated = false;

    walk_dir(
        root,
        "",
        0,
        scan_kind,
        recursive,
        &mut files,
        &mut skipped,
        &mut truncated,
    );

    files.sort_by(|a, b| {
        natural_cmp(&a.rel_dir, &b.rel_dir).then_with(|| natural_cmp(&a.name, &b.name))
    });
    skipped.sort_by(|a, b| natural_cmp(&a.name, &b.name).then_with(|| a.path.cmp(&b.path)));

    let mut total_size: u64 = 0;
    let mut total_duration_secs: f64 = 0.0;
    let mut total_pages: u64 = 0;
    let mut total_words: u64 = 0;
    for f in &files {
        total_size = total_size.saturating_add(f.size);
        if let Some(d) = f.duration_secs {
            total_duration_secs += d;
        }
        if let Some(p) = f.pages {
            total_pages = total_pages.saturating_add(u64::from(p));
        }
        if let Some(w) = f.words {
            total_words = total_words.saturating_add(w);
        }
    }

    Ok(ScanResult {
        root: root.to_string_lossy().into_owned(),
        files,
        skipped,
        total_size,
        total_duration_secs,
        total_pages,
        total_words,
        truncated,
    })
}

#[allow(clippy::too_many_arguments)]
fn walk_dir(
    dir: &Path,
    rel_dir: &str,
    depth: usize,
    scan_kind: ScanKind,
    recursive: bool,
    files: &mut Vec<ScannedFile>,
    skipped: &mut Vec<SkippedFile>,
    truncated: &mut bool,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        if *truncated {
            return;
        }

        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }

        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }

        let entry_path = entry.path();
        if file_type.is_dir() {
            if recursive && depth < MAX_RECURSIVE_DEPTH {
                let child_rel = if rel_dir.is_empty() {
                    name
                } else {
                    format!("{rel_dir}/{name}")
                };
                walk_dir(
                    &entry_path,
                    &child_rel,
                    depth + 1,
                    scan_kind,
                    recursive,
                    files,
                    skipped,
                    truncated,
                );
            }
            continue;
        }

        if !file_type.is_file() {
            continue;
        }

        let ext = extension_lower(&entry_path);
        let Some(file_kind) = classify_extension(&ext) else {
            continue;
        };
        if !matches_scan_kind(file_kind, scan_kind) {
            continue;
        }

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => {
                skipped.push(SkippedFile {
                    path: entry_path.to_string_lossy().into_owned(),
                    name,
                    reason: "unreadable".to_string(),
                });
                continue;
            }
        };

        if meta.len() == 0 {
            skipped.push(SkippedFile {
                path: entry_path.to_string_lossy().into_owned(),
                name,
                reason: "empty".to_string(),
            });
            continue;
        }

        if files.len() >= MAX_MATCHING_FILES {
            *truncated = true;
            return;
        }

        match inspect_matched_file(
            &entry_path,
            name.clone(),
            rel_dir.to_string(),
            ext,
            file_kind,
            &meta,
            true,
        ) {
            FileInspection::File(scanned) => files.push(scanned),
            FileInspection::EncryptedPdf => skipped.push(SkippedFile {
                path: entry_path.to_string_lossy().into_owned(),
                name,
                reason: "encrypted".to_string(),
            }),
        }
    }
}

fn inspect_files_sync(paths: Vec<String>) -> Vec<ScannedFile> {
    let mut out = Vec::new();
    for raw in paths {
        let path = PathBuf::from(&raw);
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let ext = extension_lower(&path);
        let Some(file_kind) = classify_extension(&ext) else {
            continue;
        };
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| raw.clone());
        if let FileInspection::File(scanned) =
            inspect_matched_file(&path, name, String::new(), ext, file_kind, &meta, false)
        {
            out.push(scanned);
        }
    }
    out
}

fn pdf_chunk_cache_key(path: &Path, meta: &std::fs::Metadata) -> String {
    let abs = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let mtime_nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);

    let mut hasher = Sha256::new();
    hasher.update(abs.to_string_lossy().as_bytes());
    hasher.update(b"\0");
    hasher.update(meta.len().to_le_bytes());
    hasher.update(b"\0");
    hasher.update(mtime_nanos.to_le_bytes());
    let digest = hasher.finalize();

    let mut hex = String::with_capacity(16);
    for byte in &digest[..8] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn pdf_split_into(
    cache_root: &Path,
    path: &Path,
    ranges: &[[u32; 2]],
) -> Result<Vec<String>, String> {
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("فایل PDF پیدا نشد یا قابل دسترسی نیست: {e}"))?;
    if !meta.is_file() {
        return Err("مسیر انتخاب‌شده یک فایل معتبر نیست".to_string());
    }

    for &[start, end] in ranges {
        if start < 1 || end < start {
            return Err(format!("بازه صفحات نامعتبر است: {start} تا {end}"));
        }
    }

    if ranges.is_empty() {
        return Ok(Vec::new());
    }

    let doc = Document::load(path).map_err(|e| format!("خواندن فایل PDF ناموفق بود: {e}"))?;
    if doc.is_encrypted() {
        return Err("فایل PDF رمزگذاری شده است و امکان تقسیم آن وجود ندارد".to_string());
    }

    let all_pages: Vec<u32> = doc.get_pages().keys().copied().collect();
    let page_count = all_pages.len() as u32;
    if page_count == 0 {
        return Err("فایل PDF هیچ صفحه‌ای ندارد".to_string());
    }

    for &[start, end] in ranges {
        if end > page_count {
            return Err(format!(
                "شماره صفحه {end} بیشتر از تعداد کل صفحات سند ({page_count}) است"
            ));
        }
        if start > page_count {
            return Err(format!(
                "شماره صفحه شروع {start} بیشتر از تعداد کل صفحات سند ({page_count}) است"
            ));
        }
    }

    let key = pdf_chunk_cache_key(path, &meta);
    let out_dir = cache_root.join(PDF_CHUNKS_SUBDIR).join(key);
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| format!("ساخت پوشه کش برای بخش‌های PDF ناموفق بود: {e}"))?;

    let mut outputs = Vec::with_capacity(ranges.len());
    for (idx, &[start, end]) in ranges.iter().enumerate() {
        let file_name = format!("part-{:03}-p{start}-{end}.pdf", idx + 1);
        let out_path = out_dir.join(&file_name);

        let reusable = std::fs::metadata(&out_path)
            .map(|m| m.is_file() && m.len() > 0)
            .unwrap_or(false);

        if !reusable {
            let mut chunk = doc.clone();
            let to_delete: Vec<u32> = all_pages
                .iter()
                .copied()
                .filter(|&p| p < start || p > end)
                .collect();
            if !to_delete.is_empty() {
                chunk.delete_pages(&to_delete);
            }
            chunk.prune_objects();
            chunk.compress();

            let tmp_path = out_dir.join(format!("{file_name}.tmp"));
            if let Err(e) = chunk.save(&tmp_path) {
                let _ = std::fs::remove_file(&tmp_path);
                return Err(format!("ذخیره بخش PDF ناموفق بود: {e}"));
            }
            if let Err(e) = std::fs::rename(&tmp_path, &out_path) {
                let _ = std::fs::remove_file(&tmp_path);
                return Err(format!("جایگزینی فایل بخش PDF ناموفق بود: {e}"));
            }
        }

        outputs.push(out_path.to_string_lossy().into_owned());
    }

    Ok(outputs)
}

fn decode_xml_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }

    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after_amp = &rest[amp + 1..];
        if let Some(semi) = after_amp.find(';') {
            let entity = &after_amp[..semi];
            let decoded = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16)
                        .ok()
                        .and_then(char::from_u32)
                }
                _ if entity.starts_with('#') => entity[1..]
                    .parse::<u32>()
                    .ok()
                    .and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after_amp[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after_amp;
    }
    out.push_str(rest);
    out
}

/// Find the byte index of the closing `>` of an XML tag starting at `start` (pointing at `<`),
/// respecting single- and double-quoted attribute values.
fn find_tag_end(bytes: &[u8], start: usize) -> Option<usize> {
    let mut i = start + 1;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        match quote {
            Some(q) => {
                if b == q {
                    quote = None;
                }
            }
            None => match b {
                b'"' | b'\'' => quote = Some(b),
                b'>' => return Some(i),
                _ => {}
            },
        }
        i += 1;
    }
    None
}

/// Extract plain text from Word's `word/document.xml` without external XML crates.
fn extract_docx_xml_text(xml: &str) -> String {
    let bytes = xml.as_bytes();
    let mut paragraphs: Vec<String> = Vec::new();
    let mut current_para = String::new();
    let mut para_depth: usize = 0;
    let mut in_text = false;
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            // Comments: <!-- ... -->
            if xml[i..].starts_with("<!--") {
                if let Some(end) = xml[i + 4..].find("-->") {
                    i = i + 4 + end + 3;
                    continue;
                }
                break;
            }
            // CDATA: <![CDATA[ ... ]]>
            if xml[i..].starts_with("<![CDATA[") {
                if let Some(end) = xml[i + 9..].find("]]>") {
                    if in_text {
                        current_para.push_str(&xml[i + 9..i + 9 + end]);
                    }
                    i = i + 9 + end + 3;
                    continue;
                }
                break;
            }
            // Processing instruction or declaration: <? ... ?> or <! ... >
            if xml[i..].starts_with("<?") {
                if let Some(end) = xml[i + 2..].find("?>") {
                    i = i + 2 + end + 2;
                    continue;
                }
                break;
            }

            let Some(end) = find_tag_end(bytes, i) else {
                break;
            };
            let raw_tag = xml[i + 1..end].trim();
            let is_closing = raw_tag.starts_with('/');
            let is_self_closing = !is_closing && raw_tag.ends_with('/');
            let inner = raw_tag
                .strip_prefix('/')
                .unwrap_or(raw_tag)
                .strip_suffix('/')
                .unwrap_or(raw_tag)
                .trim();
            let tag_name = inner
                .split(|c: char| c.is_ascii_whitespace())
                .next()
                .unwrap_or("");

            match (is_closing, tag_name) {
                (false, "w:p") => {
                    if !is_self_closing {
                        if para_depth > 0 && !current_para.is_empty() {
                            paragraphs.push(std::mem::take(&mut current_para));
                        }
                        para_depth += 1;
                    }
                }
                (true, "w:p") => {
                    if !current_para.is_empty() {
                        paragraphs.push(std::mem::take(&mut current_para));
                    }
                    para_depth = para_depth.saturating_sub(1);
                    in_text = false;
                }
                (false, "w:t") => {
                    if !is_self_closing {
                        in_text = true;
                    }
                }
                (true, "w:t") => {
                    in_text = false;
                }
                (false, "w:tab") => {
                    current_para.push('\t');
                }
                (false, "w:br" | "w:cr") => {
                    current_para.push('\n');
                }
                _ => {}
            }

            i = end + 1;
        } else {
            let next_tag = xml[i..].find('<').map(|off| i + off).unwrap_or(bytes.len());
            if in_text {
                current_para.push_str(&decode_xml_entities(&xml[i..next_tag]));
            }
            i = next_tag;
        }
    }

    if !current_para.is_empty() {
        paragraphs.push(current_para);
    }

    paragraphs.join("\n\n")
}

fn read_document_text_sync(path: &Path) -> Result<String, String> {
    let ext = extension_lower(path);
    if TEXT_EXTENSIONS.contains(&ext.as_str()) {
        let bytes =
            std::fs::read(path).map_err(|e| format!("خواندن فایل متنی ناموفق بود: {e}"))?;
        let without_bom = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
        let decoded = String::from_utf8_lossy(without_bom);
        let normalized = decoded.replace("\r\n", "\n").replace('\r', "\n");
        return Ok(normalized);
    }

    if DOCX_EXTENSIONS.contains(&ext.as_str()) {
        let file =
            File::open(path).map_err(|e| format!("باز کردن فایل Word ناموفق بود: {e}"))?;
        let mut archive = ZipArchive::new(file)
            .map_err(|e| format!("ساختار فایل Word (DOCX) معتبر نیست: {e}"))?;
        let mut doc_xml = archive
            .by_name("word/document.xml")
            .map_err(|_| "فایل word/document.xml در سند Word پیدا نشد".to_string())?;
        let mut bytes = Vec::new();
        doc_xml
            .read_to_end(&mut bytes)
            .map_err(|e| format!("خواندن محتوای سند Word ناموفق بود: {e}"))?;
        let xml = String::from_utf8_lossy(&bytes);
        return Ok(extract_docx_xml_text(&xml));
    }

    if ext.is_empty() {
        Err("قالب این فایل پشتیبانی نمی‌شود".to_string())
    } else {
        Err(format!("قالب فایل .{ext} برای خواندن متن پشتیبانی نمی‌شود"))
    }
}

fn clear_pdf_chunks_in(cache_root: &Path) -> Result<(), String> {
    let dir = cache_root.join(PDF_CHUNKS_SUBDIR);
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("پاکسازی کش بخش‌های PDF ناموفق بود: {e}")),
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn scan_folder(
    path: String,
    kind: String,
    recursive: bool,
) -> Result<ScanResult, String> {
    let scan_kind = ScanKind::parse(&kind)?;
    tauri::async_runtime::spawn_blocking(move || {
        scan_folder_sync(Path::new(&path), scan_kind, recursive)
    })
    .await
    .map_err(|e| format!("خطای داخلی هنگام اسکن پوشه: {e}"))?
}

#[tauri::command]
pub async fn inspect_files(paths: Vec<String>) -> Result<Vec<ScannedFile>, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_files_sync(paths))
        .await
        .map_err(|e| format!("خطای داخلی هنگام بررسی فایل‌ها: {e}"))
}

#[tauri::command]
pub async fn pdf_info(path: String) -> Result<PdfInfo, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_pdf_sync(Path::new(&path)))
        .await
        .map_err(|e| format!("خطای داخلی هنگام بررسی فایل PDF: {e}"))?
}

#[tauri::command]
pub async fn pdf_split(
    app: tauri::AppHandle,
    path: String,
    ranges: Vec<[u32; 2]>,
) -> Result<Vec<String>, String> {
    let cache_root = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("دسترسی به پوشه کش برنامه ناموفق بود: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        pdf_split_into(&cache_root, Path::new(&path), &ranges)
    })
    .await
    .map_err(|e| format!("خطای داخلی هنگام تقسیم فایل PDF: {e}"))?
}

#[tauri::command]
pub async fn read_document_text(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_document_text_sync(Path::new(&path)))
        .await
        .map_err(|e| format!("خطای داخلی هنگام خواندن متن سند: {e}"))?
}

#[tauri::command]
pub async fn clear_pdf_chunks(app: tauri::AppHandle) -> Result<(), String> {
    let cache_root = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("دسترسی به پوشه کش برنامه ناموفق بود: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || clear_pdf_chunks_in(&cache_root))
        .await
        .map_err(|e| format!("خطای داخلی هنگام پاکسازی کش PDF: {e}"))?
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::SystemTime;
    use zip::write::SimpleFileOptions;
    use zip::CompressionMethod;

    fn unique_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!(
            "agyshell-batch-test-{label}-{}-{nanos}",
            std::process::id()
        ))
    }

    fn build_test_pdf(path: &Path, page_texts: &[&str]) {
        use lopdf::content::{Content, Operation};
        use lopdf::{dictionary, Object, Stream};

        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! {
                "F1" => font_id,
            },
        });

        let mut kid_ids: Vec<Object> = Vec::with_capacity(page_texts.len());
        for text in page_texts {
            let content = Content {
                operations: vec![
                    Operation::new("BT", vec![]),
                    Operation::new("Tf", vec!["F1".into(), 12.into()]),
                    Operation::new("Td", vec![50.into(), 750.into()]),
                    Operation::new("Tj", vec![Object::string_literal(*text)]),
                    Operation::new("ET", vec![]),
                ],
            };
            let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "Contents" => content_id,
            });
            kid_ids.push(page_id.into());
        }

        let pages = dictionary! {
            "Type" => "Pages",
            "Kids" => kid_ids,
            "Count" => page_texts.len() as i64,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
        };
        doc.objects.insert(pages_id, Object::Dictionary(pages));

        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.compress();
        doc.save(path).expect("save test pdf");
    }

    #[test]
    fn natural_sort_orders_numbers_and_case_correctly() {
        let mut names = vec![
            "10.mp3",
            "2.mp3",
            "1.mp3",
            "lesson 20.mp3",
            "Lesson 3.mp3",
            "lesson 100.mp3",
            "lesson 2.mp3",
            "002.mp3",
        ];
        names.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(
            names,
            vec![
                "1.mp3",
                "002.mp3",
                "2.mp3",
                "10.mp3",
                "lesson 2.mp3",
                "Lesson 3.mp3",
                "lesson 20.mp3",
                "lesson 100.mp3",
            ]
        );
    }

    #[test]
    fn scan_folder_handles_nested_hidden_empty_and_unsupported_files() {
        let root = unique_test_dir("scan");
        let sub = root.join("chapter2");
        let hidden_dir = root.join(".hidden_dir");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(&hidden_dir).unwrap();

        std::fs::write(root.join("10.mp3"), b"fake audio bytes 10").unwrap();
        std::fs::write(root.join("2.mp3"), b"fake audio bytes 2").unwrap();
        std::fs::write(root.join("empty.mp3"), b"").unwrap();
        std::fs::write(root.join(".secret.mp3"), b"hidden audio").unwrap();
        std::fs::write(root.join("notes.txt"), b"unsupported for audio").unwrap();
        std::fs::write(sub.join("part1.wav"), b"nested audio").unwrap();
        std::fs::write(hidden_dir.join("inside.mp3"), b"in hidden dir").unwrap();

        // Non-recursive audio scan
        let non_rec = scan_folder_sync(&root, ScanKind::Audio, false).unwrap();
        assert!(!non_rec.truncated);
        let non_rec_names: Vec<&str> = non_rec.files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(non_rec_names, vec!["2.mp3", "10.mp3"]);
        assert_eq!(non_rec.skipped.len(), 1);
        assert_eq!(non_rec.skipped[0].name, "empty.mp3");
        assert_eq!(non_rec.skipped[0].reason, "empty");

        // Recursive audio scan
        let rec = scan_folder_sync(&root, ScanKind::Audio, true).unwrap();
        assert!(!rec.truncated);
        let pairs: Vec<(&str, &str)> = rec
            .files
            .iter()
            .map(|f| (f.rel_dir.as_str(), f.name.as_str()))
            .collect();
        assert_eq!(
            pairs,
            vec![("", "2.mp3"), ("", "10.mp3"), ("chapter2", "part1.wav")]
        );
        assert_eq!(rec.skipped.len(), 1);
        assert!(rec.total_size > 0);

        // Documents scan picks up notes.txt and ignores audio files
        let docs = scan_folder_sync(&root, ScanKind::Documents, true).unwrap();
        assert_eq!(docs.files.len(), 1);
        assert_eq!(docs.files[0].name, "notes.txt");
        assert_eq!(docs.files[0].kind, "text");
        assert_eq!(docs.files[0].words, Some(3));
        assert_eq!(docs.total_words, 3);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn read_document_text_extracts_docx_paragraphs_entities_and_tabs() {
        let dir = unique_test_dir("docx");
        std::fs::create_dir_all(&dir).unwrap();
        let docx_path = dir.join("sample.docx");

        let xml = concat!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#,
            r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">"#,
            r#"<w:body>"#,
            r#"<w:p><w:pPr><w:jc w:val="right"/></w:pPr>"#,
            r#"<w:r><w:t>Salt &amp; Pepper</w:t><w:tab/><w:t xml:space="preserve">&lt;ok&gt;</w:t></w:r>"#,
            r#"</w:p>"#,
            r#"<w:p><w:r><w:t>Second&#32;paragraph</w:t><w:br/><w:t>Line&#x20;two</w:t></w:r></w:p>"#,
            r#"</w:body></w:document>"#,
        );

        {
            let file = File::create(&docx_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            zip.start_file("word/document.xml", opts).unwrap();
            zip.write_all(xml.as_bytes()).unwrap();
            zip.finish().unwrap();
        }

        let extracted = read_document_text_sync(&docx_path).unwrap();
        assert_eq!(
            extracted,
            "Salt & Pepper\t<ok>\n\nSecond paragraph\nLine two"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pdf_split_creates_expected_chunks_validates_ranges_and_reuses_cache() {
        let dir = unique_test_dir("pdf-split");
        let cache_dir = dir.join("cache");
        std::fs::create_dir_all(&dir).unwrap();
        let pdf_path = dir.join("five-pages.pdf");

        let long_text = "word ".repeat(30);
        let texts = vec![
            long_text.as_str(),
            long_text.as_str(),
            long_text.as_str(),
            long_text.as_str(),
            long_text.as_str(),
        ];
        build_test_pdf(&pdf_path, &texts);

        // Verify pdf_info too
        let info = inspect_pdf_sync(&pdf_path).unwrap();
        assert_eq!(info.pages, 5);
        assert!(!info.encrypted);
        assert!(info.has_text);
        assert_eq!(info.words_estimate, Some(150));

        // Invalid ranges rejected with Persian errors
        assert!(pdf_split_into(&cache_dir, &pdf_path, &[[0, 2]]).is_err());
        assert!(pdf_split_into(&cache_dir, &pdf_path, &[[3, 2]]).is_err());
        assert!(pdf_split_into(&cache_dir, &pdf_path, &[[1, 6]]).is_err());

        // Split 5 pages into [1..=2] and [3..=5]
        let chunks = pdf_split_into(&cache_dir, &pdf_path, &[[1, 2], [3, 5]]).unwrap();
        assert_eq!(chunks.len(), 2);
        assert!(chunks[0].ends_with("part-001-p1-2.pdf"));
        assert!(chunks[1].ends_with("part-002-p3-5.pdf"));

        let c1 = Document::load(&chunks[0]).unwrap();
        let c2 = Document::load(&chunks[1]).unwrap();
        assert_eq!(c1.get_pages().len(), 2);
        assert_eq!(c2.get_pages().len(), 3);

        // Overwrite first chunk with a sentinel to prove reuse does not rewrite existing non-empty files
        let sentinel = b"REUSE-SENTINEL";
        std::fs::write(&chunks[0], sentinel).unwrap();
        let chunks_again = pdf_split_into(&cache_dir, &pdf_path, &[[1, 2], [3, 5]]).unwrap();
        assert_eq!(chunks_again, chunks);
        assert_eq!(std::fs::read(&chunks[0]).unwrap(), sentinel);

        // Clearing cache removes pdf-chunks cleanly
        clear_pdf_chunks_in(&cache_dir).unwrap();
        assert!(!cache_dir.join(PDF_CHUNKS_SUBDIR).exists());
        // Calling clear again when missing is not an error
        clear_pdf_chunks_in(&cache_dir).unwrap();

        let _ = std::fs::remove_dir_all(&dir);
    }
}
