import { Trans, useTranslation } from "react-i18next";

import { fa } from "@/lib/rtl";
import type { SttProgress } from "@/lib/stt/types";

/** The translation key and values of one progress line, before the model name is isolated. */
function progressLine(p: SttProgress) {
  switch (p.stage) {
    case "prepare":
      return { key: "stt.progress.prepare", values: {} } as const;
    case "upload":
      return { key: "stt.progress.upload", values: { model: p.model, key: p.key } } as const;
    case "reuse":
      return { key: "stt.progress.reuse", values: { model: p.model, key: p.key } } as const;
    case "transcribe":
      return p.parts && p.parts > 1
        ? ({ key: "stt.progress.part", values: { model: p.model, part: fa(p.part ?? 1), parts: fa(p.parts) } } as const)
        : ({ key: "stt.progress.transcribe", values: { model: p.model } } as const);
    case "retry":
      return { key: "stt.progress.retry", values: { model: p.model, n: fa(p.attempt) } } as const;
    case "wait":
      return { key: "stt.progress.wait", values: { model: p.model, n: fa(p.seconds) } } as const;
    case "local":
      return { key: "stt.progress.local", values: { model: p.model, percent: fa(p.percent) } } as const;
    case "live":
      if (p.state === "retrying" && p.attempt)
        return { key: "stt.progress.live.retryingN", values: { model: p.model, n: fa(p.attempt) } } as const;
      if (p.mic && p.state === "listening")
        return { key: "stt.progress.live.listeningMic", values: { model: p.model } } as const;
      return { key: `stt.progress.live.${p.state}`, values: { model: p.model, percent: fa(p.percent) } } as const;
  }
}

/**
 * One line of speech-to-text progress. The model name ("Gemini Transcribe Live 1") is an
 * English name inside a sentence that may be Persian or Arabic, so it is isolated with
 * `<bdi dir="ltr">` and stays whole at the right place in a right-to-left line.
 */
export function SttProgressText({ p }: { p: SttProgress }) {
  const { t } = useTranslation();
  const { key, values } = progressLine(p);
  const line = <Trans i18nKey={key} values={values} components={{ model: <bdi dir="ltr" /> }} />;
  if (p.stage !== "live" || !p.waitingSecs) return line;
  const waiting = t("stt.progress.live.waiting", { n: fa(Math.round(p.waitingSecs)) });
  return <Trans i18nKey="stt.progress.live.withWaiting" values={{ waiting }} components={{ state: line }} />;
}
