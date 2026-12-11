/**
 * Transcription with the user's Google AI Studio keys.
 *
 * The run walks the enabled models in order, and for each model every key in
 * the user's order, skipping keys whose day or minute is spent. On a spent day
 * (429 PerDay) the next key takes over, and when no key has that model's day
 * left, the next model does. A per-minute 429 rests the key briefly. An
 * overloaded model (503, "high demand", a timeout) is tried again twice on the
 * same key, then left for the next one. An answer that stopped early or fell
 * into a loop is kept as the best so far and the next model is asked; it is
 * delivered, marked incomplete, only if nothing does better.
 */
import {
  type GeminiModelDef,
  geminiModel,
  type SttSettings,
} from "./catalog";
import { classifyGeminiReply, errorMessage, type GeminiFailure } from "./geminiErrors";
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
  geminiRequest,
  geminiStream,
  geminiStreamCancel,
  geminiUpload,
  isRemoteError,
  listKeys,
  type HttpReply,
  type KeyMeta,
  type Prepared,
  type UploadedFile,
} from "./api";
import {
  availability,
  coolDown,
  markInvalid,
  markRetired,
  markSpent,
  recordRequest,
  refundRequest,
} from "./usage";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

const OVERLOAD_RETRY_MS = [5_000, 10_000];
const OVERLOAD_COOLDOWN_MS = 20_000;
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

export async function runGemini({ prepared, promptFor, settings, control, runId, onProgress, onText }: GeminiRunArgs): Promise<SttResult> {
  const part = prepared.parts[0];
  if (!part) throw new SttError("audio_missing");
  const keys = (await listKeys()).gemini;
  if (!keys.length) throw new SttError("no_keys", "gemini");

  const chain = settings.geminiModels
    .filter((p) => p.enabled)
    .map((p) => geminiModel(p.id))
    .filter((m): m is GeminiModelDef => !!m);
  if (!chain.length) throw new SttError("no_models");

  const uploads = new Map<string, UploadedFile>();
  let best: PartialTranscript | null = null;
  let sawOverload = false;
  let sawQuota = false;
  let lastFatal = "";
  let streams = 0;

  try {
    for (const model of chain) {
      for (const key of keys) {
        if (control.cancelled) throw new SttError("cancelled");
        const avail = availability(key.id, model.id, model.dailyLimit, model.perMinute);
        if (!avail.ok) {
          if (avail.why === "spent" || avail.why === "limit" || avail.why === "minute" || avail.why === "cooldown") {
            sawQuota = true;
          }
          continue;
        }

        let file = uploads.get(key.id);
        if (!file) {
          onProgress({ stage: "upload", model: model.label, key: key.label });
          try {
            file = await geminiUpload(key.id, part.path, part.mime);
            uploads.set(key.id, file);
          } catch (e) {
            if (control.cancelled) throw new SttError("cancelled");
            const body = isRemoteError(e) ? e.message : String(e);
            const status = isRemoteError(e) ? (e.status ?? 0) : 0;
            if (isRemoteError(e) && e.kind === "io") throw new SttError("audio_read", e.message);
            const failure: GeminiFailure = status
              ? classifyGeminiReply(status, body, e && isRemoteError(e) ? e.retryAfter : null)
              : isRemoteError(e) && e.kind === "invalid"
                ? { kind: "fatal", message: e.message }
                : { kind: "overload" };
            if (failure.kind === "invalid_key") markInvalid(key.id, failure.reason);
            else if (failure.kind === "location") throw new SttError("location_blocked");
            else if (failure.kind === "overload") sawOverload = true;
            else if (failure.kind === "daily" || failure.kind === "rate_limit") {
              sawQuota = true;
              coolDown(key.id, model.id, failure.kind === "rate_limit" ? failure.retryMs : 60_000);
            }
            else if (failure.kind === "fatal") lastFatal = failure.message;
            continue;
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
            return { text: result.text, engine: "gemini", model: model.id, modelLabel: model.label, keyLabel: key.label };
          }
          if ("incomplete" in result) {
            const inc = result.incomplete;
            if (inc.text.trim() && (!best || inc.text.length > best.text.length)) best = inc;
            break; // a different model may do better; this key is healthy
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
              coolDown(key.id, model.id, OVERLOAD_COOLDOWN_MS);
              break;
            case "daily":
              sawQuota = true;
              markSpent(key.id, model.id);
              break;
            case "rate_limit":
              sawQuota = true;
              coolDown(key.id, model.id, f.retryMs);
              break;
            case "invalid_key":
              markInvalid(key.id, f.reason);
              break;
            case "retired":
              refundRequest(key.id, model.id);
              markRetired(key.id, model.id);
              break;
            case "unavailable":
              refundRequest(key.id, model.id);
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
        // A model whose answer was incomplete is not asked again on the next key.
        if (best && best.model === model.id) break;
      }
    }
  } finally {
    for (const [keyId, f] of uploads) {
      void geminiRequest(keyId, "DELETE", `v1beta/${f.name}`, undefined, 30).catch(() => {});
    }
  }

  const reasonText = best ? best.reason : undefined;
  if (best) {
    const def = geminiModel(best.model);
    return {
      text: best.text,
      engine: "gemini",
      model: best.model,
      modelLabel: def?.label ?? best.model,
      incomplete: reasonText,
    };
  }
  if (lastFatal) throw new SttError("api_error", lastFatal);
  if (sawQuota) throw new SttError("quota_exhausted");
  if (sawOverload) throw new SttError("overloaded");
  throw new SttError("no_usable_keys");
}
