/**
 * Transcription with the user's Google AI Studio keys.
 *
 * The run stays on the one model the user picked and walks every key in the
 * user's order, skipping keys whose day or minute is spent. On a spent day
 * (429 PerDay) the next key takes over. A per-minute 429 rests the key
 * briefly. An overloaded model (503, "high demand", a timeout) is tried again
 * twice on the same key, then left for the next one; when every key was busy
 * or resting, the run waits and walks the keys again, a few times. An answer
 * that stopped early or fell into a loop is kept as the best so far and asked
 * once more on another key; it is delivered, marked incomplete, only if
 * nothing does better. Another model never takes over on its own.
 *
 * The audio goes to the Files API once a key (a file belongs to the project of the key that
 * uploaded it) and is kept there: a later attempt, or a retry of a failed run, uses it again
 * instead of uploading once more. It is deleted once the transcript is complete; after a
 * failure, a cancel or an incomplete transcript it stays for the next try, and the service
 * deletes it after 48 hours anyway (src-tauri/src/stt/files.rs).
 *
 * Gemini Transcribe Live is fed the file, or the recording while it runs, over the Live API
 * in Rust (src-tauri/src/stt/live.rs and live_core.rs), which handles its keys, retries and
 * sessions.
 */
import i18n from "@/i18n";
import { fa } from "@/lib/rtl";

import {
  type GeminiModelDef,
  geminiModel,
  LIVE_LANGUAGE_CODES,
  type SttSettings,
} from "./catalog";
import { classifyGeminiReply, errorMessage, type GeminiFailure } from "./geminiErrors";
import { getPermanentGeminiKeyFailure } from "./geminiKeyErrors";
import {
  addSttCompletionInstruction,
  assessSttCompletion,
  createSttCompletionMarker,
  getSttGenerationPolicy,
  getSttThinkingFallbackPolicy,
  measureAudioTokens,
  STT_CLOSING_REMINDER,
  type SttGenerationPolicy,
} from "./geminiPolicy";
import {
  geminiCachedFile,
  geminiLive,
  geminiReleaseAudio,
  geminiRequest,
  geminiStream,
  geminiStreamCancel,
  geminiUpload,
  isRemoteError,
  listKeys,
  type HttpReply,
  type KeyMeta,
  type LiveResult,
  type Prepared,
  type UploadedFile,
} from "./api";
import {
  availability,
  clearInvalid,
  coolDown,
  markInvalid,
  markRetired,
  markSpent,
  recordRequest,
  refundRequest,
  usableKeys,
  useSttUsage,
} from "./usage";
import { rejectedKeysText } from "./keyRejection";
import { useRecorder } from "./recorder";
import { type LiveStage, SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

const OVERLOAD_RETRY_MS = [5_000, 10_000];
const OVERLOAD_COOLDOWN_MS = 20_000;
/** Waits before walking the keys again when every key was busy or resting. */
const ROUND_WAIT_MS = [15_000, 30_000, 60_000];
/** Attempts that may end incomplete before the best of them is delivered. */
const INCOMPLETE_TRIES = 2;
const MAX_OUTPUT_TOKENS = 65_000;

const SAFETY_OFF = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
].map((category) => ({ category, threshold: "BLOCK_NONE" }));

interface Attempt {
  ok: true;
  text: string;
}

interface PartialTranscript {
  text: string;
  model: string;
  reason: string;
}

type AttemptResult =
  | Attempt
  | { ok: false; failure: GeminiFailure }
  | { ok: false; incomplete: PartialTranscript };

function sleep(ms: number, control: SttRunControl): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (control.cancelled || Date.now() - started >= ms) resolve();
      else window.setTimeout(tick, Math.min(250, ms - (Date.now() - started)));
    };
    tick();
  });
}

function generationConfig(policy: SttGenerationPolicy) {
  return {
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    ...(policy.temperature !== undefined ? { temperature: policy.temperature } : {}),
    ...(policy.thinkingConfig ? { thinkingConfig: policy.thinkingConfig } : {}),
  };
}

/** The transcript text of a generateContent reply: every non-thought text part of the first candidate. */
function readCandidate(json: any): { text: string; finishReason?: string; usage?: any; blocked?: string } {
  const cand = Array.isArray(json?.candidates) ? json.candidates[0] : undefined;
  const parts: any[] = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
  const text = parts
    .filter((p) => typeof p?.text === "string" && !p.thought)
    .map((p) => p.text as string)
    .join("");
  return {
    text,
    finishReason: cand?.finishReason,
    usage: json?.usageMetadata,
    blocked: json?.promptFeedback?.blockReason,
  };
}

/**
 * Folds the events of a streamed answer into the shape of one generateContent reply: the text
 * parts joined, and the last finish reason, usage and block reason that any event carried.
 * An event with an `error` (the service can fail mid-stream) is returned as that error.
 */
function mergeStreamEvents(events: any[]): { json: any } | { error: any } {
  let text = "";
  let finishReason: string | undefined;
  let usage: any;
  let blocked: string | undefined;
  for (const ev of events) {
    if (ev?.error) return { error: ev.error };
    const c = readCandidate(ev);
    text += c.text;
    if (c.finishReason) finishReason = c.finishReason;
    if (c.usage) usage = c.usage;
    if (c.blocked) blocked = c.blocked;
  }
  return {
    json: {
      candidates: [{ content: { parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
      ...(usage ? { usageMetadata: usage } : {}),
      ...(blocked ? { promptFeedback: { blockReason: blocked } } : {}),
    },
  };
}

const MARKER_START = "[[STT_COMPLETE_";

/**
 * What the chat shows while an answer is still being written: the text without the end
 * marker, also when only the marker's first characters have arrived.
 */
export function livePreview(raw: string): string {
  let t = raw;
  const at = t.indexOf("STT_COMPLETE");
  if (at >= 0) t = t.slice(0, at);
  for (let k = Math.min(t.length, MARKER_START.length); k > 0; k--) {
    if (MARKER_START.startsWith(t.slice(-k))) {
      t = t.slice(0, -k);
      break;
    }
  }
  return t.replace(/[\[`]+$/, "").trimEnd();
}

/** The text of an Interactions API reply. Its shape is read loosely: outputs or steps, each with text content. */
function readInteraction(json: any): string {
  const out: string[] = [];
  const take = (items: unknown) => {
    if (!Array.isArray(items)) return;
    for (const it of items as any[]) {
      if (typeof it?.text === "string") out.push(it.text);
      if (Array.isArray(it?.content)) take(it.content);
    }
  };
  take(json?.outputs);
  if (!out.length) take(json?.steps);
  if (!out.length && typeof json?.text === "string") out.push(json.text);
  return out.join("").trim();
}

async function generateOnce(
  key: KeyMeta,
  model: GeminiModelDef,
  file: UploadedFile,
  prompt: string,
  durationSecs: number | null,
  settings: SttSettings,
  control: SttRunControl,
  streamId: string,
  onText: (text: string) => void,
): Promise<AttemptResult> {
  if (model.api === "interactions") {
    recordRequest(key.id, model.id);
    const reply = await geminiRequest(
      key.id,
      "POST",
      "v1beta/interactions",
      {
        model: model.id,
        input: [{ type: "audio", uri: file.uri, mime_type: file.mimeType }],
        generation_config: {
          transcription_config: { mode: { type: settings.transcribeMode } },
        },
      },
      1800,
    );
    if (reply.status < 200 || reply.status >= 300) {
      return { ok: false, failure: classifyGeminiReply(reply.status, reply.body, reply.retryAfter) };
    }
    let json: any = null;
    try {
      json = JSON.parse(reply.body);
    } catch {
      return { ok: false, failure: { kind: "overload" } };
    }
    const text = readInteraction(json);
    if (!text) return { ok: false, incomplete: { text: "", model: model.id, reason: "EMPTY_TRANSCRIPT" } };
    return { ok: true, text };
  }

  const marker = createSttCompletionMarker();
  const guarded = addSttCompletionInstruction(prompt, marker);
  let policy = getSttGenerationPolicy(model.id);
  let triedFallback = false;
  for (;;) {
    if (control.cancelled) throw new SttError("cancelled");
    recordRequest(key.id, model.id);
    // The answer is streamed so the chat can show it as it is written; it is judged as a
    // whole only when the stream ends, exactly like a generateContent reply.
    let streamed = "";
    onText("");
    control.onCancel = () => void geminiStreamCancel(streamId).catch(() => {});
    let reply: HttpReply;
    try {
      reply = await geminiStream(
        key.id,
        streamId,
        `v1beta/models/${model.id}:streamGenerateContent?alt=sse`,
        {
          contents: [
            {
              role: "user",
              parts: [{ text: guarded }, { fileData: { mimeType: file.mimeType, fileUri: file.uri } }, { text: STT_CLOSING_REMINDER }],
            },
          ],
          generationConfig: generationConfig(policy),
          safetySettings: SAFETY_OFF,
        },
        (chunk) => {
          try {
            const piece = readCandidate(JSON.parse(chunk)).text;
            if (!piece) return;
            streamed += piece;
            onText(livePreview(streamed));
          } catch {
            // a malformed event is judged with the rest when the stream ends
          }
        },
        1800,
      );
    } catch (e) {
      if (control.cancelled || (isRemoteError(e) && e.kind === "cancelled")) throw new SttError("cancelled");
      throw e;
    } finally {
      control.onCancel = undefined;
    }
    if (reply.status < 200 || reply.status >= 300) {
      const failure = classifyGeminiReply(reply.status, reply.body, reply.retryAfter);
      const fallback = getSttThinkingFallbackPolicy(model.id);
      if (failure.kind === "thinking_rejected" && fallback && !triedFallback) {
        triedFallback = true;
        policy = fallback;
        continue;
      }
      return { ok: false, failure: failure.kind === "thinking_rejected" ? { kind: "fatal", message: errorMessage(reply.body) } : failure };
    }
    let events: any[] = [];
    try {
      const parsed = JSON.parse(reply.body);
      events = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return { ok: false, failure: { kind: "overload" } };
    }
    const merged = mergeStreamEvents(events);
    if ("error" in merged) {
      const code = typeof merged.error?.code === "number" ? merged.error.code : 500;
      return { ok: false, failure: classifyGeminiReply(code, JSON.stringify({ error: merged.error }), null) };
    }
    const cand = readCandidate(merged.json);
    if (cand.blocked) {
      return { ok: false, incomplete: { text: "", model: model.id, reason: `BLOCKED_${cand.blocked}` } };
    }
    const verdict = assessSttCompletion(
      cand.text,
      cand.finishReason,
      marker,
      durationSecs ?? undefined,
      measureAudioTokens(cand.usage, guarded + STT_CLOSING_REMINDER),
    );
    if (verdict.complete) return { ok: true, text: verdict.transcript };
    return { ok: false, incomplete: { text: verdict.partialText, model: model.id, reason: verdict.reason } };
  }
}

export interface GeminiRunArgs {
  prepared: Prepared;
  /** The prompt for a model; the first group can have the user's own. */
  promptFor: (model: GeminiModelDef) => string;
  settings: SttSettings;
  control: SttRunControl;
  runId: string;
  onProgress: (p: SttProgress) => void;
  /** The transcript so far while a model writes it; "" when an attempt starts over. */
  onText: (text: string) => void;
}

export async function runGemini(args: GeminiRunArgs): Promise<SttResult> {
  const { prepared, promptFor, settings, control, runId, onProgress, onText } = args;
  const part = prepared.parts[0];
  if (!part) throw new SttError("audio_missing");
  const keys = (await listKeys()).gemini;
  if (!keys.length) throw new SttError("no_keys", "gemini");

  const model = geminiModel(settings.geminiModel);
  if (!model) throw new SttError("no_models");
  if (model.api === "live") return runLive({ path: part.path, settings, control, runId, onProgress, onText }, model, keys);

  const uploads = new Map<string, UploadedFile>();
  // Uploads made without a fingerprint are not kept for later runs: they go when the run ends.
  const unkept = new Map<string, UploadedFile>();
  let fingerprint: string | undefined;
  let finished = false;
  let best: PartialTranscript | null = null;
  let incompleteTries = 0;
  let sawOverload = false;
  let sawQuota = false;
  let lastFatal = "";
  let streams = 0;
  // Keys rejected before this run that are asked once more, because no other key is left.
  const recheck = new Set(
    usableKeys(keys, model.id, model.dailyLimit, model.perMinute)
      .map((k) => k.id)
      .filter((id) => useSttUsage.getState().invalid[id]),
  );

  /** This key's file for the audio: the one it uploaded before, or a new upload. */
  const fileFor = async (key: KeyMeta, uploadId: string): Promise<UploadedFile> => {
    try {
      const found = await geminiCachedFile(key.id, part.path, fingerprint, uploadId);
      fingerprint = found.fingerprint;
      if (found.file) {
        onProgress({ stage: "reuse", model: model.label, key: key.label });
        return found.file;
      }
    } catch (e) {
      if (control.cancelled || (isRemoteError(e) && e.kind === "cancelled")) throw e;
      // Reading the audio failed: uploading it would fail the same way.
      if (isRemoteError(e) && e.kind === "io") throw e;
      // The service could not say whether the kept file is there; a busy service is handled
      // like a failed upload, anything else falls back to a new upload.
      if (isRemoteError(e) && (e.kind === "network" || e.kind === "timeout" || (e.status ?? 0) >= 429)) throw e;
    }
    if (control.cancelled) throw new SttError("cancelled");
    const stage = { model: model.label, key: key.label };
    onProgress({ stage: "upload", ...stage, percent: 0 });
    const file = await geminiUpload(key.id, part.path, part.mime, uploadId, fingerprint, (percent) =>
      // Once all of it was sent, the service still prepares the file before it can be used.
      onProgress(percent < 100 ? { stage: "upload", ...stage, percent } : { stage: "transcribe", ...stage }),
    );
    if (!fingerprint) unkept.set(key.id, file);
    return file;
  };

  try {
    rounds: for (let round = 0; ; round++) {
      // Set when a key was busy or resting: waiting and walking the keys again may help.
      let mayRecover = false;
      for (const key of keys) {
        if (control.cancelled) throw new SttError("cancelled");
        const avail = availability(key.id, model.id, model.dailyLimit, model.perMinute);
        if (!avail.ok && !(avail.why === "invalid" && recheck.has(key.id))) {
          if (avail.why === "spent" || avail.why === "limit" || avail.why === "minute" || avail.why === "cooldown") {
            sawQuota = true;
          }
          if (avail.why === "minute" || avail.why === "cooldown") mayRecover = true;
          continue;
        }

        let file = uploads.get(key.id);
        if (!file) {
          const uploadId = `${runId}-u${key.id}`;
          control.onCancel = () => void geminiStreamCancel(uploadId).catch(() => {});
          try {
            file = await fileFor(key, uploadId);
            uploads.set(key.id, file);
          } catch (e) {
            if (control.cancelled || (isRemoteError(e) && e.kind === "cancelled")) throw new SttError("cancelled");
            const body = isRemoteError(e) ? e.message : String(e);
            const status = isRemoteError(e) ? (e.status ?? 0) : 0;
            if (isRemoteError(e) && e.kind === "io") throw new SttError("audio_read", e.message);
            const failure: GeminiFailure = status
              ? classifyGeminiReply(status, body, e && isRemoteError(e) ? e.retryAfter : null)
              : isRemoteError(e) && e.kind === "invalid"
                ? { kind: "fatal", message: e.message }
                : { kind: "overload" };
            if (failure.kind === "invalid_key") {
              recheck.delete(key.id);
              markInvalid(key.id, failure.reason);
            } else if (failure.kind === "location") throw new SttError("location_blocked");
            else if (failure.kind === "overload") {
              sawOverload = true;
              mayRecover = true;
            } else if (failure.kind === "daily" || failure.kind === "rate_limit") {
              sawQuota = true;
              mayRecover = true;
              coolDown(key.id, model.id, failure.kind === "rate_limit" ? failure.retryMs : 60_000);
            } else if (failure.kind === "fatal") lastFatal = failure.message;
            continue;
          } finally {
            control.onCancel = undefined;
          }
        }

        for (let attempt = 0; ; attempt++) {
          if (control.cancelled) throw new SttError("cancelled");
          onProgress({ stage: "transcribe", model: model.label, key: key.label, attempt: attempt + 1 });
          let result: AttemptResult;
          try {
            streams++;
            result = await generateOnce(
              key,
              model,
              file,
              promptFor(model),
              prepared.durationSecs,
              settings,
              control,
              `${runId}-g${streams}`,
              onText,
            );
          } catch (e) {
            if (e instanceof SttError) throw e;
            // The request never got an answer (network, timeout): treated like an overload.
            result = { ok: false, failure: { kind: "overload" } };
            if (isRemoteError(e) && e.kind !== "network" && e.kind !== "timeout") {
              result = { ok: false, failure: { kind: "fatal", message: e.message } };
            }
          }
          if (control.cancelled) throw new SttError("cancelled");
          if (!result.ok) onText("");
          if (result.ok) {
            finished = true;
            clearInvalid(key.id);
            return { text: result.text, engine: "gemini", model: model.id, modelLabel: model.label, keyLabel: key.label };
          }
          if ("incomplete" in result) {
            const inc = result.incomplete;
            if (inc.text.trim() && (!best || inc.text.length > best.text.length)) best = inc;
            incompleteTries++;
            if (incompleteTries >= INCOMPLETE_TRIES) break rounds;
            break; // asked once more on the next key
          }
          const f = result.failure;
          if (f.kind === "overload" && attempt < OVERLOAD_RETRY_MS.length) {
            sawOverload = true;
            onProgress({ stage: "retry", model: model.label, key: key.label, attempt: attempt + 2 });
            await sleep(OVERLOAD_RETRY_MS[attempt], control);
            continue;
          }
          switch (f.kind) {
            case "overload":
              mayRecover = true;
              coolDown(key.id, model.id, OVERLOAD_COOLDOWN_MS);
              break;
            case "daily":
              sawQuota = true;
              markSpent(key.id, model.id);
              break;
            case "rate_limit":
              sawQuota = true;
              mayRecover = true;
              coolDown(key.id, model.id, f.retryMs);
              break;
            case "invalid_key":
              recheck.delete(key.id);
              markInvalid(key.id, f.reason);
              break;
            case "retired":
              refundRequest(key.id, model.id);
              markRetired(key.id, model.id);
              break;
            case "unavailable":
              refundRequest(key.id, model.id);
              mayRecover = true;
              coolDown(key.id, model.id, OVERLOAD_COOLDOWN_MS);
              break;
            case "location":
              throw new SttError("location_blocked");
            case "fatal":
            case "thinking_rejected":
              lastFatal = f.kind === "fatal" ? f.message : "";
              break;
          }
          break;
        }
      }
      if (!mayRecover || round >= ROUND_WAIT_MS.length) break;
      const wait = ROUND_WAIT_MS[round];
      onProgress({ stage: "wait", model: model.label, until: Date.now() + wait });
      await sleep(wait, control);
      if (control.cancelled) throw new SttError("cancelled");
    }
  } finally {
    // A complete transcript: the audio is not needed any more, on any key. Otherwise it is
    // kept, so trying again does not upload it again.
    if (finished && fingerprint) void geminiReleaseAudio(fingerprint).catch(() => {});
    for (const [keyId, f] of unkept) {
      void geminiRequest(keyId, "DELETE", `v1beta/${f.name}`, undefined, 30).catch(() => {});
    }
  }

  if (best) {
    return {
      text: best.text,
      engine: "gemini",
      model: best.model,
      modelLabel: model.label,
      incomplete: best.reason,
    };
  }
  if (lastFatal) throw new SttError("api_error", lastFatal);
  if (sawQuota) throw new SttError("quota_exhausted");
  if (sawOverload) throw new SttError("overloaded");
  throw noUsableKeys(keys);
}

/** No key could be used: says why Google refused each one, when that is the reason. */
function noUsableKeys(keys: KeyMeta[]): SttError {
  const refused = rejectedKeysText(keys, useSttUsage.getState().invalid);
  return refused ? new SttError("keys_rejected", refused) : new SttError("no_usable_keys");
}

interface LiveArgs {
  /** The file to feed, or null for the recording that is running (see `transcribeRecordingLive`). */
  path: string | null;
  settings: SttSettings;
  control: SttRunControl;
  runId: string;
  onProgress: (p: SttProgress) => void;
  onText: (text: string) => void;
}

/**
 * Whether Gemini Transcribe Live can write a recording while it runs: it is the picked Gemini
 * model and at least one key can still be used with it today.
 */
export async function liveRecordingReady(settings: SttSettings): Promise<boolean> {
  if (settings.engine !== "gemini") return false;
  const model = geminiModel(settings.geminiModel);
  if (model?.api !== "live") return false;
  const keys = (await listKeys()).gemini;
  return usableKeys(keys, model.id, model.dailyLimit, model.perMinute).length > 0;
}

/**
 * Writes the recording that `record_start` started with `live`, as it is recorded. Returns once
 * the recording has stopped and its last words are written. Throws `SttError("not_recording")`
 * when the recording stopped before this run could join it; the file is then whole and can be
 * transcribed like any other.
 */
export async function transcribeRecordingLive(args: Omit<LiveArgs, "path">): Promise<SttResult> {
  const keys = (await listKeys()).gemini;
  if (!keys.length) throw new SttError("no_keys", "gemini");
  const model = geminiModel(args.settings.geminiModel);
  if (model?.api !== "live") throw new SttError("no_models");
  return runLive({ ...args, path: null }, model, keys);
}

/**
 * Gemini Transcribe Live: the file is fed to the Live API at the chosen pace, or the recording
 * as it is recorded. Rust tries the keys in order, reconnects after a drop or a busy moment,
 * resends what was not written yet and starts a new session at a pause before the 10-minute
 * limit (src-tauri/src/stt/live_core.rs); this side shows its progress, keeps the key counters
 * and returns the text.
 */
async function runLive(
  { path, settings, control, runId, onProgress, onText }: LiveArgs,
  model: GeminiModelDef,
  keys: KeyMeta[],
): Promise<SttResult> {
  const mic = path === null;
  const usable = usableKeys(keys, model.id, model.dailyLimit, model.perMinute);
  if (!usable.length) throw new SttError("quota_exhausted");
  const label = (id?: string | null) => keys.find((k) => k.id === id)?.label;

  const liveId = `${runId}-live`;
  let finals = "";
  let interim = "";
  let percent = 0;
  let state: LiveStage = mic ? "listening" : "connecting";
  let attempt = 0;
  let keyLabel: string | undefined;
  let waitingSecs = 0;
  // A recording that has stopped: what is left is its last words.
  let ended = false;
  // The message text holds finished words only; words still being written travel with the progress.
  const report = () =>
    onProgress({
      stage: "live",
      model: model.label,
      state,
      percent,
      ...(attempt ? { attempt } : {}),
      ...(mic ? { mic } : {}),
      ...(waitingSecs >= 1 ? { waitingSecs } : {}),
      ...(interim ? { interim } : {}),
    });
  const settle = () => (ended || percent >= 100 ? "finishing" : "listening");

  report();
  const unwatch = mic
    ? useRecorder.subscribe((r) => {
        if (ended || (r.status !== "stopping" && r.status !== "idle")) return;
        ended = true;
        if (state === "listening") {
          state = "finishing";
          report();
        }
      })
    : () => {};
  control.onCancel = () => void geminiStreamCancel(liveId).catch(() => {});
  let result;
  try {
    result = await geminiLive(
      {
        keyIds: usable.map((k) => k.id),
        runId: liveId,
        path,
        model: model.id,
        languageCodes: LIVE_LANGUAGE_CODES[settings.liveLanguage] ?? [],
        // Always word for word: SMART sends the whole session again with every turn, so the
        // text would repeat. Bookish correction cleans it afterwards.
        mode: "VERBATIM",
        pace: settings.livePace,
        vocabulary: settings.liveVocabulary,
      },
      (ev) => {
        switch (ev.type) {
          case "interim":
            interim = ev.text.trim();
            report();
            return;
          case "final":
            if (ev.text.trim()) finals += (finals ? (ev.paragraph ? "\n\n" : " ") : "") + ev.text.trim();
            interim = "";
            onText(finals);
            report();
            return;
          case "backlog":
            waitingSecs = ev.secs;
            report();
            return;
          case "progress":
            percent = ev.totalSecs > 0 ? Math.min(100, Math.round((ev.sentSecs / ev.totalSecs) * 100)) : 0;
            if (percent >= 100 && state === "listening") state = "finishing";
            report();
            return;
          case "keyProblem": {
            // A refusal that does not name the key itself (a bare 403) rests it for this model only.
            const refused = ev.kind === "invalid" ? getPermanentGeminiKeyFailure(ev.detail) : null;
            if (refused) markInvalid(ev.keyId, refused);
            else coolDown(ev.keyId, model.id, 10 * 60_000);
            return;
          }
          case "state":
            if (state === "stopped") return;
            if (ev.state === "open") {
              if (ev.keyId) {
                recordRequest(ev.keyId, model.id);
                clearInvalid(ev.keyId);
                keyLabel = label(ev.keyId) ?? keyLabel;
              }
              attempt = 0;
              state = settle();
            } else if (ev.state === "waiting") {
              // No session is needed while the microphone hears nothing.
              if (!mic) return;
              attempt = 0;
              state = settle();
            } else if (ev.state === "connecting") state = "connecting";
            else if (ev.state === "rotating") state = "rotating";
            else if (ev.state === "retrying") {
              state = "retrying";
              attempt = ev.attempt ?? attempt;
            } else if (ev.state === "failed" && mic && !ended) {
              // The recording goes on and is kept; the run returns when it stops.
              state = "stopped";
            } else return;
            report();
            return;
        }
      },
    );
  } catch (e) {
    if (control.cancelled || String(e) === "cancelled") throw new SttError("cancelled");
    if (String(e) === "no_keys") throw noUsableKeys(keys);
    if (String(e) === "not_recording") throw new SttError("not_recording");
    // Rust marks a file it could not decode; anything else is not about the audio.
    const raw = String(e);
    if (raw.startsWith("audio_read:")) throw new SttError("audio_read", raw.slice("audio_read:".length).trim());
    throw new SttError("unknown", raw);
  } finally {
    control.onCancel = undefined;
    unwatch();
  }
  if (control.cancelled) throw new SttError("cancelled");

  const text = (result.text || finals).trim();
  const reason = result.failure ? liveFailureText(result) : undefined;
  if (!text) {
    if (result.failureCode === "invalid_key") throw noUsableKeys(keys);
    if (reason) throw new SttError("live_failed", reason);
    // Nothing failed and nothing was said: a silent recording, not an error.
    throw new SttError("no_speech");
  }
  return {
    text,
    engine: "gemini",
    model: model.id,
    modelLabel: model.label,
    keyLabel,
    ...(reason ? { incomplete: reason } : {}),
  };
}

/** Why a live run stopped early, in the user's language; Rust's English detail when the kind is unknown. */
export function liveFailureText(result: Pick<LiveResult, "failure" | "failureCode" | "failureSecs">): string {
  const key = `stt.liveFailures.${result.failureCode}`;
  if (!result.failureCode || !i18n.exists(key)) return result.failure ?? "";
  return i18n.t(key as never, { n: fa(Math.round(result.failureSecs ?? 0)) });
}
