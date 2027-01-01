/**
 * Transcription with Whisper on Groq, using the user's own keys.
 *
 * Groq takes at most 25 MB per request, so the Rust side splits longer audio at
 * quiet points into parts of about ten minutes. Parts go one after another;
 * each part tries the keys in order, resting a key that hit its limit and
 * retrying an overloaded service with a short wait. Groq's transcription API has
 * no streaming, so the chat shows each part's text as soon as that part is done.
 */
import { GROQ_MODELS, type SttSettings } from "./catalog";
import { getGroqTranscriptionPrompt, normalizeGroqTranscript, type GroqTranscriptionLanguage } from "./groqPolicy";
import { groqTranscribe, isRemoteError, listKeys, type Prepared } from "./api";
import { availability, coolDown, markInvalid, recordRequest } from "./usage";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

const RETRY_MS = [3_000, 8_000];

function errorText(body: string): string {
  try {
    const msg = JSON.parse(body)?.error?.message;
    if (typeof msg === "string" && msg) return msg;
  } catch {
    // not JSON
  }
  return body.slice(0, 300);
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

export interface GroqRunArgs {
  prepared: Prepared;
  settings: SttSettings;
  control: SttRunControl;
  onProgress: (p: SttProgress) => void;
  /** The parts written so far; Whisper on Groq answers a part at once, it has no streaming. */
  onText: (text: string) => void;
}

export async function runGroq({ prepared, settings, control, onProgress, onText }: GroqRunArgs): Promise<SttResult> {
  const keys = (await listKeys()).groq;
  if (!keys.length) throw new SttError("no_keys", "groq");
  const model = GROQ_MODELS.find((m) => m.id === settings.groqModel) ?? GROQ_MODELS[0];
  const language: GroqTranscriptionLanguage = settings.groqLanguage === "auto" ? undefined : settings.groqLanguage;
  const prompt = getGroqTranscriptionPrompt(language);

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
        const avail = availability(key.id, model.id, 0, 0);
        if (!avail.ok) {
          if (avail.why === "cooldown") sawLimit = true;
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
            const reply = await groqTranscribe(key.id, part.path, model.id, language, prompt, onUpload);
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
            let text = "";
            try {
              const json = JSON.parse(body);
              text = typeof json?.text === "string" ? json.text : "";
            } catch {
              text = "";
            }
            texts.push(normalizeGroqTranscript(text, language));
            if (prepared.parts.length > 1) onText(texts.filter(Boolean).join("\n\n").trim());
            usedKey = key.label;
            done = true;
            break;
          }
          if (status === 401 || (status === 403 && /invalid|revoked|api key/i.test(body))) {
            markInvalid(key.id, `HTTP ${status}`);
            lastError = errorText(body);
            break;
          }
          if (status === 429) {
            sawLimit = true;
            coolDown(key.id, model.id, Math.max((retryAfter ?? 60) * 1000, 10_000));
            lastError = errorText(body);
            break;
          }
          if ((status === 0 || status >= 500) && attempt < RETRY_MS.length) {
            onProgress({ stage: "retry", model: model.label, key: key.label, attempt: attempt + 2 });
            await sleep(RETRY_MS[attempt], control);
            continue;
          }
          lastError = status ? errorText(body) : body;
          if (status >= 400 && status < 500) throw new SttError("api_error", lastError);
          break;
        }
        if (done) break;
      }
      if (!done && pass === 0 && sawLimit) {
        // Wait for the earliest resting key, up to a minute, before the second pass.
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
    engine: "groq",
    model: model.id,
    modelLabel: model.label,
    keyLabel: usedKey,
  };
}
