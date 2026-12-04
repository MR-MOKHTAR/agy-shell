import { invoke, isTauri } from "@tauri-apps/api/core";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open, save } from "@tauri-apps/plugin-dialog";
import i18n from "@/i18n";

const inTauri = isTauri();

export interface FileAttachment {
  path: string;
  name: string;
  ext: string;
  size: number;
}

export async function copyText(text: string) {
  if (inTauri) await writeText(text);
  else await navigator.clipboard.writeText(text);
}

export async function readClipboardText(): Promise<string> {
  if (inTauri) return (await readText()) ?? "";
  return (await navigator.clipboard.readText()) ?? "";
}

export async function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_file", { path });
}

export async function writeTextFile(path: string, contents: string): Promise<void> {
  return invoke<void>("write_text_file", { path, contents });
}

export const TEXT_EXTENSIONS = ["txt", "md", "srt", "vtt", "csv", "json", "log", "text"];
export const DOCUMENT_EXTENSIONS = ["pdf", "docx", "txt", "md", "markdown", "srt", "vtt", "text"];
export const AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "ogg", "oga", "opus", "flac", "aac", "webm", "mp4", "amr", "wma"];

export function extOf(path: string) {
  const m = /\.([^./\\]+)$/.exec(path);
  return m ? m[1].toLowerCase() : "";
}

export function nameOf(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

export async function getFileAttachment(path: string): Promise<FileAttachment> {
  if (!inTauri) {
    return { path, name: nameOf(path), ext: extOf(path), size: 3_840_000 };
  }
  try {
    const info = await invoke<{ path: string; name?: string; size?: number }>("file_info", { path });
    const name = info.name || nameOf(path);
    return { path, name, ext: extOf(name), size: info.size ?? 0 };
  } catch {
    const name = nameOf(path);
    return { path, name, ext: extOf(name), size: 0 };
  }
}

export async function pickTextFile(
  allowDocuments = false,
): Promise<{ path: string; text?: string; attachment?: FileAttachment } | null> {
  if (!inTauri) return null;
  const exts = allowDocuments ? DOCUMENT_EXTENSIONS : TEXT_EXTENSIONS;
  const filterName = allowDocuments ? i18n.t("io.filters.documents") : i18n.t("io.filters.text");
  const path = await open({
    multiple: false,
    directory: false,
    filters: [
      { name: filterName, extensions: exts },
      { name: i18n.t("io.filters.allFiles"), extensions: ["*"] },
    ],
  });
  if (!path || Array.isArray(path)) return null;
  const ext = extOf(path);
  if (ext === "pdf" || ext === "docx") {
    return { path, attachment: await getFileAttachment(path) };
  }
  return { path, text: await readTextFile(path) };
}

export async function pickAudioFile(): Promise<FileAttachment | null> {
  if (!inTauri) {
    return {
      path: "/home/user/Music/sample-voice.m4a",
      name: "sample-voice.m4a",
      ext: "m4a",
      size: 4_250_000,
    };
  }
  const path = await open({
    multiple: false,
    directory: false,
    filters: [
      { name: i18n.t("io.filters.audio"), extensions: AUDIO_EXTENSIONS },
      { name: i18n.t("io.filters.allFiles"), extensions: ["*"] },
    ],
  });
  if (!path || Array.isArray(path)) return null;
  return getFileAttachment(path);
}

export async function pickDirectory(mockFallback?: string): Promise<string | null> {
  if (!inTauri) return mockFallback ?? null;
  const path = await open({ directory: true, multiple: false });
  return !path || Array.isArray(path) ? null : path;
}

export async function pickBatchFiles(kind: "audio" | "documents"): Promise<string[] | null> {
  if (!inTauri) {
    return kind === "audio"
      ? ["/mock/lectures/01-intro.mp3", "/mock/lectures/02-overview.m4a", "/mock/lectures/lesson-1.mp3"]
      : ["/mock/books/treatise-volume-1.pdf", "/mock/books/chapter-notes.docx", "/mock/books/glossary.txt"];
  }
  const filters =
    kind === "audio"
      ? [
          { name: i18n.t("io.filters.audio"), extensions: AUDIO_EXTENSIONS },
          { name: i18n.t("io.filters.allFiles"), extensions: ["*"] },
        ]
      : [
          { name: i18n.t("io.filters.documents"), extensions: DOCUMENT_EXTENSIONS },
          { name: i18n.t("io.filters.allFiles"), extensions: ["*"] },
        ];
  const picked = await open({
    multiple: true,
    directory: false,
    filters,
  });
  if (!picked) return null;
  return Array.isArray(picked) ? picked : [picked];
}

export async function saveTextAs(text: string, defaultName: string): Promise<string | null> {
  if (!inTauri) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(a.href);
    return defaultName;
  }
  const path = await save({
    defaultPath: defaultName,
    filters: [
      { name: i18n.t("io.filters.text"), extensions: ["txt"] },
      { name: "Markdown", extensions: ["md"] },
      { name: "JSON", extensions: ["json"] },
    ],
  });
  if (!path) return null;
  await writeTextFile(path, text);
  return path;
}

export async function openJsonFile<T>(): Promise<T | null> {
  if (!inTauri) {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        try {
          resolve(JSON.parse(await file.text()) as T);
        } catch (e) {
          reject(e);
        }
      };
      input.click();
    });
  }
  const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  if (!path || Array.isArray(path)) return null;
  return JSON.parse(await readTextFile(path)) as T;
}
