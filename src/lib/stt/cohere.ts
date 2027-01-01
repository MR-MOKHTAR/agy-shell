/**
 * Transcription with Cohere Transcribe on Cohere's API, using the user's own keys.
 *
 * Cohere takes at most 25 MB per request, so the Rust side splits longer audio at
 * quiet points into parts of about ten minutes, as for Groq. Parts go one after
 * another; each part tries the keys in order, resting a key that hit its limit
 * (trial keys: 20 a minute, 1,000 a month) and retrying an overloaded service
 * with a short wait. The API has no streaming, so the chat shows each part's
 * text as soon as that part is done. Cohere Transcribe does not know Persian.
 */
import { COHERE_MODELS, COHERE_PER_MINUTE, type SttSettings } from "./catalog";
import { cohereTranscribe, isRemoteError, listKeys, type Prepared } from "./api";
import { availability, coolDown, markInvalid, recordRequest } from "./usage";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

const RETRY_MS = [3_000, 8_000];

/** Cohere's errors are `{"message": "..."}`; other shapes fall back to the start of the body. */
export function cohereErrorText(body: string): string {
  try {
    const json = JSON.parse(body);
    const msg = json?.message ?? json?.error?.message;
    if (typeof msg === "string" && msg) return msg;
  } catch {
    // not JSON
  }
  return body.slice(0, 300);
}

/** The text of a successful answer (`{"text": "..."}`), or "" when there is none. */
export function cohereText(body: string): string {
  try {
    const json = JSON.parse(body);
    return typeof json?.text === "string" ? json.text.trim() : "";
  } catch {
    return "";
  }
}

function sleep(ms: number, control: SttRunControl): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (control.cancelled || Date.now() - started >= ms) resolve();
      else window.setTimeout(tick, 250);
    };
    tick();
  });
}

export interface CohereRunArgs {
  prepared: Prepared;
  settings: SttSettings;
  control: SttRunControl;
  onProgress: (p: SttProgress) => void;
  /** The parts written so far; Cohere answers a part at once, it has no streaming. */
  onText: (text: string) => void;
}

export async function runCohere({ prepared, settings, control, onProgress, onText }: CohereRunArgs): Promise<SttResult> {
  const keys = (await listKeys()).cohere;
  if (!keys.length) throw new SttError("no_keys", "cohere");
  const model = COHERE_MODELS.find((m) => m.id === settings.cohereModel) ?? COHERE_MODELS[0];
  const language = settings.cohereLanguage;

  const texts: string[] = [];
  let usedKey = "";
  for (let i = 0; i < prepared.parts.length; i++) {
    const part = prepared.parts[i];
    let done = false;
    let lastError = "";
    let sawLimit = false;
    // Two passes over the keys: a key resting for a minute may be free again on the second.
    for (let pass = 0; pass < 2 && !done; pass++) {
      for (const key of keys) {
        if (control.cancelled) throw new SttError("cancelled");
        const avail = availability(key.id, model.id, 0, COHERE_PER_MINUTE);
        if (!avail.ok) {
          if (avail.why === "cooldown" || avail.why === "minute") sawLimit = true;
          continue;
        }
        for (let attempt = 0; ; attempt++) {
          // One request both sends the part and waits for its text: the upload first, then,
          // once all of it was sent, the model's work.
          const stage = { model: model.label, key: key.label, part: i + 1, parts: prepared.parts.length };
          const onUpload = (percent: number) =>
            onProgress(
              percent < 100
                ? { stage: "upload", ...stage, percent }
                : { stage: "transcribe", ...stage, attempt: attempt + 1 },
            );
          onProgress({ stage: "upload", ...stage, percent: 0 });
          recordRequest(key.id, model.id);
          let status = 0;
          let body = "";
          let retryAfter: number | null = null;
          try {
            const reply = await cohereTranscribe(key.id, part.path, model.id, language, onUpload);
            status = reply.status;
            body = reply.body;
            retryAfter = reply.retryAfter;
          } catch (e) {
            if (isRemoteError(e) && e.kind === "io") throw new SttError("audio_read", e.message);
            if (isRemoteError(e) && e.kind === "invalid") throw new SttError("api_error", e.message);
            status = 0;
            body = isRemoteError(e) ? e.message : String(e);
          }
          if (control.cancelled) throw new SttError("cancelled");
          if (status >= 200 && status < 300) {
            texts.push(cohereText(body));
            if (prepared.parts.length > 1) onText(texts.filter(Boolean).join("\n\n").trim());
            usedKey = key.label;
            done = true;
            break;
          }
          // 498 is Cohere's "invalid token".
          if (status === 401 || status === 498 || (status === 403 && /invalid|revoked|api key|token/i.test(body))) {
            markInvalid(key.id, `HTTP ${status}`);
            lastError = cohereErrorText(body);
            break;
          }
          if (status === 429) {
            sawLimit = true;
            coolDown(key.id, model.id, Math.max((retryAfter ?? 60) * 1000, 10_000));
            lastError = cohereErrorText(body);
            break;
          }
          if ((status === 0 || status >= 500) && attempt < RETRY_MS.length) {
            onProgress({ stage: "retry", model: model.label, key: key.label, attempt: attempt + 2 });
            await sleep(RETRY_MS[attempt], control);
            continue;
          }
          lastError = status ? cohereErrorText(body) : body;
          if (status >= 400 && status < 500) throw new SttError("api_error", lastError);
          break;
        }
        if (done) break;
      }
      if (!done && pass === 0 && sawLimit) {
        // Wait for the earliest resting key before the second pass.
        onProgress({ stage: "wait", model: model.label, until: Date.now() + 30_000 });
        await sleep(30_000, control);
      }
    }
    if (!done) {
      if (sawLimit) throw new SttError("quota_exhausted", lastError || undefined);
      throw new SttError(lastError ? "api_error" : "no_usable_keys", lastError || undefined);
    }
  }

  return {
    text: texts.filter(Boolean).join("\n\n").trim(),
    engine: "cohere",
    model: model.id,
    modelLabel: model.label,
    keyLabel: usedKey,
  };
}
