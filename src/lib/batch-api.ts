import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "@/lib/agy";
import { AUDIO_EXTENSIONS, extOf, nameOf } from "@/lib/io";

export type FileKind = "audio" | "pdf" | "text" | "docx";
export type ScanKind = "audio" | "documents";
export type SkipReason = "unsupported" | "empty" | "unreadable" | "encrypted" | "too_large";

export interface ScannedFile {
  path: string;
  name: string;
  relDir: string;
  ext: string;
  kind: FileKind;
  size: number;
  modified: number | null;
  durationSecs: number | null;
  pages: number | null;
  words: number | null;
}

export interface SkippedFile {
  path: string;
  name: string;
  reason: SkipReason;
}

export interface ScanResult {
  root: string;
  files: ScannedFile[];
  skipped: SkippedFile[];
  totalSize: number;
  totalDurationSecs: number;
  totalPages: number;
  totalWords: number;
  truncated: boolean;
}

export interface PdfInfo {
  pages: number;
  encrypted: boolean;
  hasText: boolean;
  wordsEstimate: number | null;
  wordsPerPage: number | null;
}

export interface AppDataEntry {
  name: string;
  isDir: boolean;
  size: number;
  modified: number | null;
}

// ---------------------------------------------------------------------------
// Browser-preview mocks (when running outside Tauri via `pnpm dev`)
// ---------------------------------------------------------------------------

const APPDATA_PREFIX = "agyshell-appdata:";
const TEXT_EXT_SET = new Set(["txt", "md", "markdown", "srt", "vtt", "text"]);
const AUDIO_EXT_SET = new Set(AUDIO_EXTENSIONS);

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function mockJoin(base: string, relDir: string, name: string): string {
  const cleanBase = base.replace(/[\\/]+$/, "") || "/mock";
  return relDir ? `${cleanBase}/${relDir}/${name}` : `${cleanBase}/${name}`;
}

function buildMockScanResult(root: string, kind: ScanKind, recursive: boolean): ScanResult {
  const baseTime = Date.now() - 86_400_000 * 7;

  if (kind === "audio") {
    const specs: Array<{ relDir: string; name: string; size: number; durationSecs: number }> = [
      { relDir: "", name: "01-intro.mp3", size: 8_420_000, durationSecs: 512 },
      { relDir: "", name: "02-overview.m4a", size: 11_250_000, durationSecs: 745 },
      { relDir: "week-01", name: "lesson-1.mp3", size: 26_400_000, durationSecs: 1_840 },
      { relDir: "week-01", name: "lesson-2.mp3", size: 29_150_000, durationSecs: 2_015 },
      { relDir: "week-01", name: "lesson-3.m4a", size: 24_800_000, durationSecs: 1_690 },
      { relDir: "week-01", name: "lesson-4.ogg", size: 19_600_000, durationSecs: 1_430 },
      { relDir: "week-01", name: "lesson-5.mp3", size: 31_200_000, durationSecs: 2_180 },
      { relDir: "week-01", name: "lesson-6.wav", size: 48_900_000, durationSecs: 1_260 },
      { relDir: "week-02", name: "lesson-7.mp3", size: 28_700_000, durationSecs: 1_965 },
      { relDir: "week-02", name: "lesson-8.m4a", size: 22_300_000, durationSecs: 1_540 },
      { relDir: "week-02", name: "lesson-9.opus", size: 14_950_000, durationSecs: 1_780 },
      { relDir: "week-02", name: "lesson-10.mp3", size: 33_450_000, durationSecs: 2_310 },
      { relDir: "week-02", name: "lesson-11.flac", size: 54_100_000, durationSecs: 1_620 },
      { relDir: "week-02", name: "lesson-12.mp3", size: 27_850_000, durationSecs: 1_905 },
    ];

    const filtered = recursive ? specs : specs.filter((s) => s.relDir === "");
    const files: ScannedFile[] = filtered.map((s, idx) => ({
      path: mockJoin(root, s.relDir, s.name),
      name: s.name,
      relDir: s.relDir,
      ext: extOf(s.name),
      kind: "audio",
      size: s.size,
      modified: baseTime + idx * 3_600_000,
      durationSecs: s.durationSecs,
      pages: null,
      words: null,
    }));

    return {
      root,
      files,
      skipped: [{ path: mockJoin(root, "", "empty-recording.mp3"), name: "empty-recording.mp3", reason: "empty" }],
      totalSize: files.reduce((acc, f) => acc + f.size, 0),
      totalDurationSecs: files.reduce((acc, f) => acc + (f.durationSecs ?? 0), 0),
      totalPages: 0,
      totalWords: 0,
      truncated: false,
    };
  }

  const docSpecs: Array<{
    relDir: string;
    name: string;
    kind: FileKind;
    size: number;
    pages: number | null;
    words: number | null;
  }> = [
    { relDir: "", name: "treatise-volume-1.pdf", kind: "pdf", size: 18_400_000, pages: 480, words: 144_000 },
    { relDir: "", name: "chapter-notes.docx", kind: "docx", size: 420_000, pages: null, words: 8_650 },
    { relDir: "appendices", name: "glossary.txt", kind: "text", size: 64_000, pages: null, words: 5_120 },
    { relDir: "appendices", name: "scanned-manuscript.pdf", kind: "pdf", size: 42_500_000, pages: 96, words: null },
    { relDir: "appendices", name: "summary.md", kind: "text", size: 28_500, pages: null, words: 2_480 },
  ];

  const filtered = recursive ? docSpecs : docSpecs.filter((s) => s.relDir === "");
  const files: ScannedFile[] = filtered.map((s, idx) => ({
    path: mockJoin(root, s.relDir, s.name),
    name: s.name,
    relDir: s.relDir,
    ext: extOf(s.name),
    kind: s.kind,
    size: s.size,
    modified: baseTime + idx * 7_200_000,
    durationSecs: null,
    pages: s.pages,
    words: s.words,
  }));

  return {
    root,
    files,
    skipped: [],
    totalSize: files.reduce((acc, f) => acc + f.size, 0),
    totalDurationSecs: 0,
    totalPages: files.reduce((acc, f) => acc + (f.pages ?? 0), 0),
    totalWords: files.reduce((acc, f) => acc + (f.words ?? 0), 0),
    truncated: false,
  };
}

function classifyMockExt(ext: string): FileKind | null {
  if (AUDIO_EXT_SET.has(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (TEXT_EXT_SET.has(ext)) return "text";
  return null;
}

function generateMockDocumentText(path: string): string {
  const title = nameOf(path);
  const paragraphs: string[] = [
    `# ${title}`,
    "This is a generated multi-paragraph preview document used when AgyShell runs in browser preview mode. It mirrors the structure of a long scholarly or technical manuscript so chunking, progress estimation, and preview workflows can be exercised without the Tauri runtime.",
  ];
  for (let section = 1; section <= 12; section++) {
    paragraphs.push(
      `## Section ${section}: Analysis and Context\n\n` +
        `In section ${section}, the primary argument examines how structured source material can be segmented along natural semantic boundaries while preserving terminology, citations, and paragraph flow across adjacent segments. Each paragraph contains sufficient length to approximate real-world prose density and word counts during batch translation testing.\n\n` +
        `Furthermore, maintaining consistent glossary choices across chapters ensures that recurring technical terms, proper nouns, and cross-references remain coherent from the opening chapter through the concluding remarks of the document.`,
    );
  }
  return paragraphs.join("\n\n");
}

function mockAppDataKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(APPDATA_PREFIX)) {
      keys.push(key.slice(APPDATA_PREFIX.length));
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Scanning, PDF, and document commands
// ---------------------------------------------------------------------------

export async function scanFolder(
  path: string,
  kind: ScanKind,
  recursive: boolean,
): Promise<ScanResult> {
  if (!inTauri) {
    return buildMockScanResult(path || "/mock/folder", kind, recursive);
  }
  return invoke<ScanResult>("scan_folder", { path, kind, recursive });
}

export async function inspectFiles(paths: string[]): Promise<ScannedFile[]> {
  if (!inTauri) {
    const now = Date.now();
    const out: ScannedFile[] = [];
    for (const path of paths) {
      const name = nameOf(path);
      const ext = extOf(name);
      const kind = classifyMockExt(ext);
      if (!kind) continue;
      out.push({
        path,
        name,
        relDir: "",
        ext,
        kind,
        size: kind === "audio" ? 18_500_000 : kind === "pdf" ? 12_400_000 : 185_000,
        modified: now,
        durationSecs: kind === "audio" ? 1_240 : null,
        pages: kind === "pdf" ? 480 : null,
        words: kind === "pdf" ? 144_000 : kind === "audio" ? null : 6_400,
      });
    }
    return out;
  }
  return invoke<ScannedFile[]>("inspect_files", { paths });
}

export async function pdfInfo(path: string): Promise<PdfInfo> {
  if (!inTauri) {
    return {
      pages: 480,
      encrypted: false,
      hasText: true,
      wordsEstimate: 144_000,
      wordsPerPage: 300,
    };
  }
  return invoke<PdfInfo>("pdf_info", { path });
}

export async function pdfSplit(path: string, ranges: [number, number][]): Promise<string[]> {
  if (!inTauri) {
    return ranges.map(([start, end], idx) => {
      const part = String(idx + 1).padStart(3, "0");
      return `/mock-cache/pdf-chunks/preview/part-${part}-p${start}-${end}.pdf`;
    });
  }
  return invoke<string[]>("pdf_split", { path, ranges });
}

export async function readDocumentText(path: string): Promise<string> {
  if (!inTauri) {
    if (path.startsWith("/mock-appdata/")) {
      const rel = path.slice("/mock-appdata/".length);
      const saved = localStorage.getItem(APPDATA_PREFIX + rel);
      if (saved !== null) return saved;
    }
    return generateMockDocumentText(path);
  }
  return invoke<string>("read_document_text", { path });
}

export async function clearPdfChunks(): Promise<number | null> {
  if (!inTauri) return 0;
  const freed = await invoke<number | null | undefined>("clear_pdf_chunks");
  return typeof freed === "number" ? freed : null;
}

// ---------------------------------------------------------------------------
// App private data directory commands
// ---------------------------------------------------------------------------

export async function appdataRoot(): Promise<string> {
  if (!inTauri) return "/mock-appdata";
  return invoke<string>("appdata_root");
}

export async function appdataWrite(rel: string, contents: string): Promise<void> {
  if (!inTauri) {
    localStorage.setItem(APPDATA_PREFIX + rel, contents);
    return;
  }
  return invoke<void>("appdata_write", { rel, contents });
}

export async function appdataRead(rel: string): Promise<string | null> {
  if (!inTauri) {
    return localStorage.getItem(APPDATA_PREFIX + rel);
  }
  return invoke<string | null>("appdata_read", { rel });
}

export async function appdataRemove(rel: string): Promise<void> {
  if (!inTauri) {
    localStorage.removeItem(APPDATA_PREFIX + rel);
    const folderPrefix = `${rel}/`;
    for (const key of mockAppDataKeys()) {
      if (key.startsWith(folderPrefix)) {
        localStorage.removeItem(APPDATA_PREFIX + key);
      }
    }
    return;
  }
  return invoke<void>("appdata_remove", { rel });
}

export async function appdataList(rel: string): Promise<AppDataEntry[]> {
  if (!inTauri) {
    const folderPrefix = `${rel}/`;
    const entries = new Map<string, AppDataEntry>();
    for (const key of mockAppDataKeys()) {
      if (!key.startsWith(folderPrefix)) continue;
      const remainder = key.slice(folderPrefix.length);
      const slashIdx = remainder.indexOf("/");
      if (slashIdx === -1) {
        const value = localStorage.getItem(APPDATA_PREFIX + key) ?? "";
        entries.set(remainder, {
          name: remainder,
          isDir: false,
          size: utf8ByteLength(value),
          modified: Date.now(),
        });
      } else {
        const dirName = remainder.slice(0, slashIdx);
        if (!entries.has(dirName)) {
          entries.set(dirName, {
            name: dirName,
            isDir: true,
            size: 0,
            modified: Date.now(),
          });
        }
      }
    }
    return Array.from(entries.values()).sort((a, b) => a.name.localeCompare(b.name));
  }
  return invoke<AppDataEntry[]>("appdata_list", { rel });
}

export async function appdataSize(rel: string): Promise<number> {
  if (!inTauri) {
    const exact = localStorage.getItem(APPDATA_PREFIX + rel);
    if (exact !== null) return utf8ByteLength(exact);

    const folderPrefix = `${rel}/`;
    let total = 0;
    for (const key of mockAppDataKeys()) {
      if (key.startsWith(folderPrefix)) {
        const value = localStorage.getItem(APPDATA_PREFIX + key);
        if (value !== null) total += utf8ByteLength(value);
      }
    }
    return total;
  }
  return invoke<number>("appdata_size", { rel });
}

export async function appdataWriteJson(rel: string, value: unknown): Promise<void> {
  return appdataWrite(rel, JSON.stringify(value));
}

export async function appdataReadJson<T>(rel: string): Promise<T | null> {
  const raw = await appdataRead(rel);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
