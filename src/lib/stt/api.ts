/** Thin wrappers over the Rust speech-to-text commands (src-tauri/src/stt). */
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { InstallEvent } from "../agy";

export const sttAvailable = isTauri();

export type KeyProvider = "groq" | "gemini" | "cohere";

export interface KeyMeta {
  id: string;
  label: string;
  /** The last four characters, e.g. `…a1B2`. */
  hint: string;
  addedAt: number;
}

export interface KeyList {
  groq: KeyMeta[];
  gemini: KeyMeta[];
  cohere: KeyMeta[];
}

export interface KeyCheck {
  ok: boolean;
  status: number;
  body: string;
}

export interface HttpReply {
  status: number;
  body: string;
  retryAfter: number | null;
}

export interface RemoteError {
  kind: "network" | "timeout" | "http" | "io" | "invalid" | string;
  status: number | null;
  message: string;
  retryAfter: number | null;
}

export function isRemoteError(e: unknown): e is RemoteError {
  return !!e && typeof e === "object" && "kind" in e && "message" in e;
}

export interface PreparedPart {
  path: string;
  mime: string;
  offsetSecs: number;
  temp: boolean;
}

export interface Prepared {
  parts: PreparedPart[];
  durationSecs: number | null;
  sizeBytes: number;
}

export interface UploadedFile {
  name: string;
  uri: string;
  mimeType: string;
}

export interface LocalEngineInfo {
  id: string;
  gpu: string;
  sizeBytes: number;
  installed: boolean;
  diskBytes: number;
}

export interface LocalModelInfo {
  id: string;
  /** `tinyasr` models run inside the app on the CPU; the others need the CrispASR engine. */
  family: "cohere" | "whisper" | "tinyasr" | string;
  file: string;
  sizeBytes: number;
  installed: boolean;
  recommended: boolean;
  languages: string[];
}

export interface NvidiaGpu {
  name: string;
  /** e.g. 6.1; null when the driver is too old to report it. */
  computeCap: number | null;
  memoryMb: number | null;
}

/** What the CUDA engine build needs from this computer, checked before it is downloaded. */
export interface CudaCheck {
  gpus: NvidiaGpu[];
  minComputeCap: number;
  /** CUDA 12 libraries that were not found; null where the build ships its own (Windows). */
  missingLibs: string[] | null;
}

export interface LocalCatalog {
  supported: boolean;
  version: string;
  engines: LocalEngineInfo[];
  models: LocalModelInfo[];
  hasNvidia: boolean;
  cuda: CudaCheck;
  folder: string;
}

export type CudaProblem =
  | { kind: "noNvidia" }
  | { kind: "tooOld"; gpu: NvidiaGpu }
  | { kind: "missingLibs"; libs: string[] };

/** Why the CUDA build would not use the graphics card here, or null when it should. */
export function cudaProblem(catalog: LocalCatalog): CudaProblem | null {
  const { gpus, minComputeCap, missingLibs } = catalog.cuda;
  if (!catalog.hasNvidia) return { kind: "noNvidia" };
  const known = gpus.filter((g) => g.computeCap !== null);
  if (known.length && known.every((g) => (g.computeCap ?? 0) < minComputeCap)) {
    return { kind: "tooOld", gpu: known[0] };
  }
  if (missingLibs?.length) return { kind: "missingLibs", libs: missingLibs };
  return null;
}

export type LocalEvent = { type: "progress"; percent: number } | { type: "log"; line: string };

export interface LocalResult {
  text: string;
  elapsedMs: number;
}

/** How much of an upload was sent, in bytes (src-tauri/src/stt/remote.rs `UploadProgress`). */
export interface UploadProgress {
  sent: number;
  total: number;
}

/** Gets the sent share of an upload in whole percents, each once; 100 means all of it was sent. */
export type OnUpload = (percent: number) => void;

/**
 * Calls a command that uploads audio. Channel messages and the command's answer travel apart,
 * so a report that arrives after the answer is dropped: it would bring back a finished stage.
 */
function invokeUpload<T>(command: string, args: Record<string, unknown>, onUpload?: OnUpload): Promise<T> {
  let open = true;
  let last = -1;
  const ch = new Channel<UploadProgress>();
  ch.onmessage = ({ sent, total }) => {
    const percent = sent < total ? Math.floor((sent / total) * 100) : 100;
    if (!open || percent === last) return;
    last = percent;
    onUpload?.(percent);
  };
  return invoke<T>(command, { ...args, onProgress: ch }).finally(() => {
    open = false;
  });
}

const EMPTY_KEYS: KeyList = { groq: [], gemini: [], cohere: [] };

export async function listKeys(): Promise<KeyList> {
  if (!sttAvailable) return EMPTY_KEYS;
  return invoke<KeyList>("stt_keys_list");
}

export function addKey(provider: KeyProvider, label: string, key: string): Promise<KeyMeta> {
  return invoke<KeyMeta>("stt_key_add", { provider, label, key });
}

export function removeKey(provider: KeyProvider, id: string): Promise<void> {
  return invoke("stt_key_remove", { provider, id });
}

export function renameKey(provider: KeyProvider, id: string, label: string): Promise<void> {
  return invoke("stt_key_rename", { provider, id, label });
}

export function reorderKeys(provider: KeyProvider, ids: string[]): Promise<void> {
  return invoke("stt_key_reorder", { provider, ids });
}

export function testKey(provider: KeyProvider, id: string): Promise<KeyCheck> {
  return invoke<KeyCheck>("stt_key_test", { provider, id });
}

export function prepareAudio(path: string, target: "gemini" | "groq" | "cohere" | "local"): Promise<Prepared> {
  return invoke<Prepared>("stt_prepare_audio", { path, target });
}

export function releaseAudio(prepared: Prepared | null | undefined): void {
  const paths = prepared?.parts.filter((p) => p.temp).map((p) => p.path) ?? [];
  if (paths.length) void invoke("stt_release_audio", { paths }).catch(() => {});
}

/**
 * Uploads audio for Gemini; `geminiStreamCancel(uploadId)` stops it, also mid-file. With the
 * audio's `fingerprint` (from `geminiCachedFile`) the upload is kept for later runs with
 * this key.
 */
export function geminiUpload(
  keyId: string,
  path: string,
  mime: string,
  uploadId?: string,
  fingerprint?: string,
  onUpload?: OnUpload,
): Promise<UploadedFile> {
  return invokeUpload<UploadedFile>(
    "stt_gemini_upload",
    { keyId, path, mime, uploadId: uploadId ?? null, fingerprint: fingerprint ?? null },
    onUpload,
  );
}

export interface CachedFile {
  /** SHA-256 of the audio. */
  fingerprint: string;
  /** The file this key already uploaded for this audio, still on the service; null when it must be uploaded. */
  file: UploadedFile | null;
}

/**
 * The file this key already uploaded for this audio (files belong to the key's project, so
 * each key has its own). Pass the `fingerprint` once known, so the audio is not read again.
 */
export function geminiCachedFile(keyId: string, path: string, fingerprint?: string, uploadId?: string): Promise<CachedFile> {
  return invoke<CachedFile>("stt_gemini_cached_file", {
    keyId,
    path,
    fingerprint: fingerprint ?? null,
    uploadId: uploadId ?? null,
  });
}

/** Deletes every uploaded copy of this audio, of every key (after it was transcribed). */
export function geminiReleaseAudio(fingerprint: string): Promise<void> {
  return invoke("stt_gemini_release_audio", { fingerprint });
}

export function geminiRequest(
  keyId: string,
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
  timeoutSecs?: number,
): Promise<HttpReply> {
  return invoke<HttpReply>("stt_gemini_request", { keyId, method, path, body: body ?? null, timeoutSecs: timeoutSecs ?? null });
}

/**
 * A generateContent answer streamed as it is written (`streamGenerateContent?alt=sse`).
 * `onChunk` gets each event's JSON text; the reply's body is all the events as one JSON array,
 * or the service's error body when the status is not 2xx. Stop it with `geminiStreamCancel`.
 */
export function geminiStream(
  keyId: string,
  streamId: string,
  path: string,
  body: unknown,
  onChunk: (json: string) => void,
  timeoutSecs?: number,
): Promise<HttpReply> {
  const ch = new Channel<string>();
  ch.onmessage = onChunk;
  return invoke<HttpReply>("stt_gemini_stream", {
    keyId,
    streamId,
    path,
    body,
    timeoutSecs: timeoutSecs ?? null,
    onChunk: ch,
  });
}

/** What Gemini Transcribe Live reports while it works (src-tauri/src/stt/live.rs `LiveEvent`). */
export type LiveEvent =
  | { type: "interim"; text: string }
  | { type: "final"; text: string; paragraph: boolean }
  | { type: "state"; state: string; keyId?: string | null; attempt?: number | null; detail?: string | null }
  | { type: "keyProblem"; keyId: string; kind: "invalid" | "quota" | string; detail: string }
  | { type: "progress"; sentSecs: number; totalSecs: number }
  | { type: "backlog"; secs: number };

export interface LiveResult {
  text: string;
  /** Set when the run stopped before every word was written: Rust's English detail. */
  failure: string | null;
  /**
   * What kind of failure: `location`, `invalid_key`, `quota`, `network`, `model_unavailable` or
   * `unanswered_audio` (with `failureSecs`).
   */
  failureCode?: string | null;
  failureSecs?: number | null;
  durationSecs: number;
}

export interface LiveRequest {
  keyIds: string[];
  runId: string;
  /** The audio file, or null for the recording that `record_start` started with `live`. */
  path: string | null;
  model: string;
  languageCodes: string[];
  /** Always `VERBATIM`; Rust ignores it and writes word for word (see live.rs `LIVE_MODE`). */
  mode: "VERBATIM";
  pace: number;
  /** Words to recognise (`customVocabulary`). */
  vocabulary?: string[];
}

/**
 * Transcribes a file, or the running recording, with Gemini Transcribe Live; for a recording it
 * returns once the recording has stopped and its last words are written. Stop it with
 * `geminiStreamCancel(runId)`.
 */
export function geminiLive(req: LiveRequest, onEvent: (ev: LiveEvent) => void): Promise<LiveResult> {
  const ch = new Channel<LiveEvent>();
  ch.onmessage = onEvent;
  return invoke<LiveResult>("stt_gemini_live", { ...req, onEvent: ch });
}

/** Stops a Gemini stream; the backend keeps its cancel flag with the local runs' flags. */
export function geminiStreamCancel(streamId: string): Promise<void> {
  return invoke("local_stt_cancel", { runId: streamId });
}

export function groqTranscribe(
  keyId: string,
  path: string,
  model: string,
  language?: string,
  prompt?: string,
  onUpload?: OnUpload,
): Promise<HttpReply> {
  return invokeUpload<HttpReply>(
    "stt_groq_transcribe",
    { keyId, path, model, language: language ?? null, prompt: prompt ?? null },
    onUpload,
  );
}

/** One Cohere Transcribe request; `language` is an ISO-639-1 code or "auto". */
export function cohereTranscribe(
  keyId: string,
  path: string,
  model: string,
  language: string,
  onUpload?: OnUpload,
): Promise<HttpReply> {
  return invokeUpload<HttpReply>("stt_cohere_transcribe", { keyId, path, model, language }, onUpload);
}

export async function localCatalog(): Promise<LocalCatalog | null> {
  if (!sttAvailable) return null;
  return invoke<LocalCatalog>("local_stt_catalog");
}

export function localDownload(kind: "engine" | "model", id: string, onEvent: (ev: InstallEvent) => void): Promise<void> {
  const ch = new Channel<InstallEvent>();
  ch.onmessage = onEvent;
  return invoke("local_stt_download", { kind, id, onEvent: ch });
}

export function localDownloadCancel(): Promise<void> {
  return invoke("local_stt_download_cancel");
}

export function localRemove(kind: "engine" | "model", id: string): Promise<void> {
  return invoke("local_stt_remove", { kind, id });
}

export function localRun(args: {
  runId: string;
  engine: string;
  model: string;
  path: string;
  language?: string;
  device: string;
  threads?: number;
  onEvent: (ev: LocalEvent) => void;
}): Promise<LocalResult> {
  const ch = new Channel<LocalEvent>();
  ch.onmessage = args.onEvent;
  return invoke<LocalResult>("local_stt_run", {
    runId: args.runId,
    engine: args.engine,
    model: args.model,
    path: args.path,
    language: args.language ?? null,
    device: args.device,
    threads: args.threads ?? null,
    onEvent: ch,
  });
}

export function localCancel(runId: string): Promise<void> {
  return invoke("local_stt_cancel", { runId });
}
