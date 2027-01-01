import { Trans, useTranslation } from "react-i18next";

import { fa } from "@/lib/rtl";
import type { SttProgress } from "@/lib/stt/types";

type LiveProgress = Extract<SttProgress, { stage: "live" }>;

/** The translation key and values of a Live run's line, before the model name is isolated. */
function liveLine(p: LiveProgress) {
  const values = { model: p.model };
  if (p.state === "retrying" && p.attempt)
    return { key: "stt.progress.live.retryingN", values: { ...values, n: fa(p.attempt) } } as const;
  if (p.mic && p.state === "listening") return { key: "stt.progress.live.listeningMic", values } as const;
  return { key: `stt.progress.live.${p.state}`, values } as const;
}

/**
 * The model name ("Gemini Transcribe Live 1") is an English name inside a sentence that may be
 * Persian or Arabic, so it is isolated with `<bdi dir="ltr">` and stays whole at the right
 * place in a right-to-left line.
 */
function LiveText({ p }: { p: LiveProgress }) {
  const { t } = useTranslation();
  const { key, values } = liveLine(p);
  const line = <Trans i18nKey={key} values={values} components={{ model: <bdi dir="ltr" /> }} />;
  if (!p.waitingSecs) return line;
  const waiting = t("stt.progress.live.waiting", { n: fa(Math.round(p.waitingSecs)) });
  return <Trans i18nKey="stt.progress.live.withWaiting" values={{ waiting }} components={{ state: line }} />;
}

/**
 * What speech-to-text is doing now, in one short sentence. Amounts and times are not part of
 * it: `RunStatus` shows them beside it. `writing` is true once the model's text has begun to
 * arrive; until then the line says it is waiting for the model.
 */
export function SttProgressText({ p, writing = false }: { p: SttProgress; writing?: boolean }) {
  const { t } = useTranslation();
  const part = "parts" in p && p.parts && p.parts > 1 ? { part: fa(p.part ?? 1), parts: fa(p.parts) } : null;
  switch (p.stage) {
    case "live":
      return <LiveText p={p} />;
    case "prepare":
      return t("stt.progress.prepare");
    case "upload":
      return part ? t("stt.progress.uploadPart", part) : t("stt.progress.upload");
    case "reuse":
      return t("stt.progress.reuse");
    case "transcribe":
      if (part) return t("stt.progress.answerPart", part);
      return writing ? t("stt.progress.transcribe") : t("stt.progress.answer");
    case "retry":
      return t("stt.progress.retry", { n: fa(p.attempt) });
    case "wait":
      return t("stt.progress.wait");
    case "local":
      return t("stt.progress.transcribe");
  }
}
