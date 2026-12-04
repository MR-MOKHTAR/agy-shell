import { Channel, invoke } from "@tauri-apps/api/core";
import i18n from "@/i18n";
import { inTauri, type RunEvent } from "@/lib/agy";
import { useApp, type Usage } from "@/lib/store";

export type AgyOnceStepEvent =
  | { kind: "started"; pid?: number; command: string }
  | { kind: "think"; stepType: string; tool?: string }
  | { kind: "write" };

export interface RunAgyOnceOptions {
  prompt: string;
  model?: string;
  effort?: string;
  addDirs?: string[];
  cwd?: string;
  onDelta?: (delta: string, fullText: string) => void;
  onStep?: (step: AgyOnceStepEvent) => void;
  signal?: AbortSignal;
}

export interface RunAgyOnceResult {
  status: "done" | "error" | "canceled";
  text: string;
  error?: string;
  usage?: Usage;
  durationSecs?: number;
  stderrTail: string[];
}

const MAX_STDERR_TAIL = 40;
const CANCEL_FALLBACK_TIMEOUT_MS = 5000;

/**
 * Execute a single stateless headless `agy` turn (always a fresh conversation —
 * never passes `conversationId`). Streams deltas/steps via callbacks and supports
 * cancellation through `AbortSignal` → `cancel_agy`.
 *
 * In browser preview (`!inTauri`), simulates a realistic streaming run (~1–3 KB
 * Persian output over 4–9 s, with ~8% transient network errors) for UI testing.
 */
export function runAgyOnce(opts: RunAgyOnceOptions): Promise<RunAgyOnceResult> {
  if (opts.signal?.aborted) {
    return Promise.resolve({ status: "canceled", text: "", stderrTail: [] });
  }

  if (!inTauri) {
    return runMockOnce(opts);
  }

  return new Promise<RunAgyOnceResult>((resolve) => {
    const runId = crypto.randomUUID();
    const settings = useApp.getState().settings;
    const extraArgs = settings.extraArgs
      .split("\n")
      .map((a) => a.trim())
      .filter(Boolean);

    let text = "";
    let seenJson = false;
    let sawWrite = false;
    let resultStatus: "done" | "error" | "canceled" | null = null;
    let resultError: string | undefined;
    let usage: Usage | undefined;
    let durationSecs: number | undefined;
    const stderrTail: string[] = [];

    let settled = false;
    let spawned = false;
    let cancelTimer: ReturnType<typeof setTimeout> | null = null;

    const pushStderr = (line: string) => {
      stderrTail.push(line);
      if (stderrTail.length > MAX_STDERR_TAIL) {
        stderrTail.shift();
      }
    };

    const finish = (res: RunAgyOnceResult) => {
      if (settled) return;
      settled = true;
      if (cancelTimer !== null) {
        clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(res);
    };

    const requestCancel = () => {
      void invoke("cancel_agy", { runId }).catch(() => undefined);
      if (cancelTimer === null) {
        cancelTimer = setTimeout(() => {
          finish({ status: "canceled", text, usage, durationSecs, stderrTail: [...stderrTail] });
        }, CANCEL_FALLBACK_TIMEOUT_MS);
      }
    };

    const onAbort = () => {
      if (settled) return;
      if (spawned) {
        requestCancel();
      }
    };

    opts.signal?.addEventListener("abort", onAbort, { once: true });

    // `agy` JSON events use dynamic payloads; keep the same Record<string, any> shape as `src/lib/agy.ts`.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleJson = (data: Record<string, any>) => {
      const type = data.event;
      if (type === "step_update") {
        const s = data.step_update ?? {};
        if (s.step_type === "agent_response" && typeof s.text_delta === "string") {
          if (!sawWrite) {
            sawWrite = true;
            opts.onStep?.({ kind: "write" });
          }
          text += s.text_delta;
          opts.onDelta?.(s.text_delta, text);
        } else if (s.step_type && s.step_type !== "agent_response" && s.step_type !== "user_input") {
          opts.onStep?.({
            kind: "think",
            stepType: String(s.step_type),
            tool: typeof s.tool_name === "string" ? s.tool_name : s.tool_info?.name,
          });
        }
      } else if (type === "result") {
        const res = data.result ?? {};
        const ok = res.status === "SUCCESS";
        if (typeof res.response === "string" && res.response.trim()) {
          if (!sawWrite) {
            sawWrite = true;
            opts.onStep?.({ kind: "write" });
          }
          text = res.response;
          opts.onDelta?.("", text);
        }
        if (res.usage && typeof res.usage === "object") {
          usage = res.usage as Usage;
        }
        if (typeof res.duration_seconds === "number") {
          durationSecs = res.duration_seconds;
        }
        if (ok) {
          resultStatus = "done";
          resultError = undefined;
        } else if (res.status === "CANCELED" || res.status === "INTERRUPTED") {
          resultStatus = "canceled";
          resultError = typeof res.error === "string" ? res.error : undefined;
        } else {
          resultStatus = "error";
          resultError =
            (typeof res.error === "string" && res.error.trim()) ||
            i18n.t("agy.errors.status", { status: String(res.status ?? "ERROR") });
        }
      }
    };

    const channel = new Channel<RunEvent>();
    channel.onmessage = (ev: RunEvent) => {
      if (settled) return;
      switch (ev.kind) {
        case "started":
          opts.onStep?.({ kind: "started", pid: ev.pid, command: ev.command });
          break;
        case "json":
          seenJson = true;
          handleJson(ev.data);
          break;
        case "stdout":
          if (seenJson) {
            pushStderr(`[stdout] ${ev.line}`);
          } else {
            if (!sawWrite) {
              sawWrite = true;
              opts.onStep?.({ kind: "write" });
            }
            const delta = ev.line + "\n";
            text += delta;
            opts.onDelta?.(delta, text);
          }
          break;
        case "stderr":
          pushStderr(ev.line);
          break;
        case "error":
          pushStderr(ev.message);
          break;
        case "exit": {
          if (ev.canceled || opts.signal?.aborted) {
            finish({ status: "canceled", text, usage, durationSecs, stderrTail: [...stderrTail] });
            return;
          }
          if (resultStatus !== null) {
            finish({
              status: resultStatus,
              text,
              error: resultError,
              usage,
              durationSecs,
              stderrTail: [...stderrTail],
            });
            return;
          }
          if (ev.code === 0 && text.trim()) {
            finish({ status: "done", text, usage, durationSecs, stderrTail: [...stderrTail] });
            return;
          }
          const tail = stderrTail.slice(-6).join("\n").trim();
          finish({
            status: "error",
            text,
            error:
              tail ||
              i18n.t("agy.errors.exitedNoResponse", {
                code: ev.code ?? i18n.t("agy.errors.unknownCode"),
              }),
            usage,
            durationSecs,
            stderrTail: [...stderrTail],
          });
          break;
        }
      }
    };

    const addDirs = (opts.addDirs ?? []).filter((d) => d.trim().length > 0);
    const cwd = opts.cwd?.trim() || settings.cwd?.trim() || undefined;

    void invoke("run_agy", {
      req: {
        runId,
        bin: settings.bin,
        prompt: opts.prompt,
        model: opts.model,
        effort: opts.effort,
        mode: settings.mode || undefined,
        cwd,
        addDirs,
        timeout: settings.timeout || undefined,
        skipPermissions: settings.skipPermissions,
        extraArgs,
      },
      onEvent: channel,
    })
      .then(() => {
        spawned = true;
        if (opts.signal?.aborted && !settled) {
          requestCancel();
        }
      })
      .catch((err) => {
        finish({
          status: opts.signal?.aborted ? "canceled" : "error",
          text,
          error: opts.signal?.aborted ? undefined : String(err),
          stderrTail: [...stderrTail, String(err)],
        });
      });
  });
}

// ---------------------------------------------------------------------------
// Browser preview simulator (`pnpm dev` outside Tauri)
// ---------------------------------------------------------------------------

const MOCK_PARAGRAPHS: string[] = [
  "## بخش اول: چارچوب بحث و تبیین مسئله\n\nدر این فصل به بررسی پیوند میان ساختار متن‌های علمی و روش‌های منظم انتقال معنا در زبان مقصد می‌پردازیم. رعایت دقت مفهومی در کنار حفظ روانی عبارت، از نخستین معیارهایی است که در ترجمه و تدوین آثار پژوهشی باید مورد توجه قرار گیرد. هنگامی که متن اصلی شامل ارجاعات پی‌درپی و اصطلاحات تخصصی است، یکدستی واژگان در سراسر اثر اهمیت دوچندان پیدا می‌کند.",
  "یکی از نکات کلیدی در پردازش متون بلند، حفظ پیوستگی میان بخش‌های پیاپی است؛ به‌گونه‌ای که خواننده هیچ‌گونه گسست لحنی یا تغییر ناگهانی در برابرنهادها احساس نکند. در همین راستا، نگهداری ساختار عنوان‌ها، بندها و پاورقی‌ها باعث می‌شود سند نهایی بدون نیاز به بازآرایی سنگین قابل مطالعه و استناد باشد.",
  "## بخش دوم: تحلیل نکات تفصیلی و استدلال‌ها\n\nنویسنده در ادامه سه دلیل عمده برای ترجیح این رویکرد بر روش‌های پراکنده برمی‌شمارد. نخست آن‌که تفکیک هوشمند بخش‌ها بر پایهٔ مرزهای طبیعی متن، از بریده‌شدن جمله‌ها و ابهام در ضمایر جلوگیری می‌کند. دوم آن‌که با تنظیم آهنگ مناسب میان درخواست‌ها، پایداری فرآیند در پروژه‌های حجیم تضمین می‌شود و خطر خطاهای موقت شبکه به حداقل می‌رسد.",
  "سومین نکته به سازمان‌دهی خروجی‌ها بازمی‌گردد: گردآوری همهٔ فایل‌های پردازش‌شده در یک کتابخانهٔ منظم درون‌برنامه‌ای به پژوهشگر اجازه می‌دهد پیش از خروجی‌گرفتن نهایی، متن‌ها را مرور، ویرایش و جستجو کند و سپس در قالب دلخواه ذخیره نماید.",
  "## بخش سوم: جمع‌بندی و نتایج کاربردی\n\nبر پایهٔ شواهد و نمونه‌های ارائه‌شده، می‌توان نتیجه گرفت که ترکیب بخش‌بندی هوشمند، تداوم اصطلاحات میان بخش‌ها و بازبینی مرحله‌به‌مرحله، کیفیت نهایی متن فارسی را به‌شکل محسوسی ارتقا می‌دهد. این الگو هم برای پیاده‌سازی و تصحیح درس‌های صوتی طولانی و هم برای ترجمهٔ کتاب‌ها و مقاله‌های چندصدصفحه‌ای کارآمد است.",
];

function buildMockOutput(): string {
  // Produce ~1.2–2.8 KB of plausible Persian Markdown text.
  const count = 2 + Math.floor(Math.random() * 4);
  const start = Math.floor(Math.random() * MOCK_PARAGRAPHS.length);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    parts.push(MOCK_PARAGRAPHS[(start + i) % MOCK_PARAGRAPHS.length]);
  }
  return parts.join("\n\n");
}

function runMockOnce(opts: RunAgyOnceOptions): Promise<RunAgyOnceResult> {
  return new Promise<RunAgyOnceResult>((resolve) => {
    const startedAt = Date.now();
    const totalMs = 4000 + Math.floor(Math.random() * 5000); // 4–9 s
    const willFailNetwork = Math.random() < 0.08; // ~8% transient network failure
    const sample = buildMockOutput();

    let settled = false;
    let streamTimer: ReturnType<typeof setInterval> | null = null;
    let thinkTimer: ReturnType<typeof setTimeout> | null = null;
    let failTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (streamTimer !== null) clearInterval(streamTimer);
      if (thinkTimer !== null) clearTimeout(thinkTimer);
      if (failTimer !== null) clearTimeout(failTimer);
      opts.signal?.removeEventListener("abort", onAbort);
    };

    const finish = (res: RunAgyOnceResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(res);
    };

    const onAbort = () => {
      finish({ status: "canceled", text: "", stderrTail: ["[preview] canceled"] });
    };

    opts.signal?.addEventListener("abort", onAbort, { once: true });

    opts.onStep?.({
      kind: "started",
      command: `agy -p "<batch-prompt>" --output-format stream-json${opts.model ? ` --model ${opts.model}` : ""}`,
    });

    const thinkDelay = Math.min(900, Math.round(totalMs * 0.18));
    thinkTimer = setTimeout(() => {
      if (settled) return;
      opts.onStep?.({ kind: "think", stepType: "tool_call", tool: "read_file" });

      if (willFailNetwork) {
        failTimer = setTimeout(() => {
          const msg = "Simulated network timeout: ECONNRESET (503 service unavailable)";
          finish({
            status: "error",
            text: "",
            error: msg,
            stderrTail: ["[preview] simulated transient network failure", msg],
          });
        }, 900);
        return;
      }

      const chunks = sample.match(/.{1,18}/gsu) ?? [sample];
      const streamDuration = Math.max(2000, totalMs - thinkDelay);
      const tickMs = Math.max(35, Math.floor(streamDuration / chunks.length));
      let idx = 0;
      let acc = "";
      let wrote = false;

      streamTimer = setInterval(() => {
        if (settled) return;
        if (idx < chunks.length) {
          if (!wrote) {
            wrote = true;
            opts.onStep?.({ kind: "write" });
          }
          const delta = chunks[idx++];
          acc += delta;
          opts.onDelta?.(delta, acc);
        } else {
          const dur = (Date.now() - startedAt) / 1000;
          const outTokens = Math.max(180, Math.round(acc.length / 2.6));
          const inTokens = Math.max(320, Math.round(opts.prompt.length / 3.2));
          finish({
            status: "done",
            text: acc,
            durationSecs: dur,
            usage: {
              input_tokens: inTokens,
              output_tokens: outTokens,
              total_tokens: inTokens + outTokens,
            },
            stderrTail: ["[preview] completed in browser simulation mode"],
          });
        }
      }, tickMs);
    }, thinkDelay);
  });
}
