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

/**
 * Opens a file the app wrote (an export or a recording) with the program the system uses for it.
 * The app only opens existing `.docx .pdf .txt .md .wav` files and its own recordings.
 */
export async function openFile(path: string): Promise<void> {
  await invoke("open_file", { path });
}

/** Shows a file the app wrote (an export or a recording) in its folder. Same limits as `openFile`. */
export async function revealFile(path: string): Promise<void> {
  await invoke("reveal_file", { path });
}

export async function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_file", { path });
}

export async function writeTextFile(path: string, contents: string): Promise<void> {
  return invoke<void>("write_text_file", { path, contents });
}

export const TEXT_EXTENSIONS = ["txt", "md", "srt", "vtt", "csv", "json", "log", "text"];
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

export async function pickTextFile(): Promise<{ path: string; text: string } | null> {
  if (!inTauri) return null;
  const path = await open({
    multiple: false,
    directory: false,
    filters: [
      { name: i18n.t("io.filters.text"), extensions: TEXT_EXTENSIONS },
      { name: i18n.t("io.filters.allFiles"), extensions: ["*"] },
    ],
  });
  if (!path || Array.isArray(path)) return null;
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
