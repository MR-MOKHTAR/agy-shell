import { Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Terminal, XCircle } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { DownloadMeter } from "@/components/update/UpdateParts";
import { agyInstallPercent, useAgyInstall } from "@/hooks/use-agy-install";
import type { InstallStage } from "@/lib/agy";
import { copyText } from "@/lib/io";
import { fa, formatSeconds, formatSize } from "@/lib/rtl";
import { cn } from "@/lib/utils";

export { installFailureText } from "@/hooks/use-agy-install";

/** Visible steps; `extract` and `configure` are shown together as "install". */
type StepKey = "manifest" | "download" | "verify" | "install";

const STEP_ORDER: StepKey[] = ["manifest", "download", "verify", "install"];

function stepOf(stage: InstallStage): StepKey {
  return stage === "extract" || stage === "configure" ? "install" : stage;
}

const IS_WINDOWS = typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
export const MANUAL_INSTALL_COMMAND = IS_WINDOWS
  ? "irm https://antigravity.google/cli/install.ps1 | iex"
  : "curl -fsSL https://antigravity.google/cli/install.sh | bash";

/** Above this estimated remaining time, reassure the user that the download is just slow. */
const SLOW_ETA_SECONDS = 90;

export interface AgyInstallPanelProps {
  /** Whether this is a fresh install (`install_agy`) or an in-place update (`update_agy`). */
  mode?: "install" | "update";
  /** Optional fallback for `update` mode: run the CLI's own `agy update` inside the PTY. */
  onFallbackPty?: () => void;
}

/**
 * Steps, live download progress and readable errors of the native installer / updater.
 * The run itself lives in `useAgyInstall`, so this panel can unmount (dialog closed) while
 * the download keeps going.
 */
export function AgyInstallPanel({ mode = "install", onFallbackPty }: AgyInstallPanelProps) {
  const { t } = useTranslation();
  const isUpdate = mode === "update";
  const status = useAgyInstall((s) => s.status);
  const stage = useAgyInstall((s) => s.stage);
  const version = useAgyInstall((s) => s.version);
  const host = useAgyInstall((s) => s.host);
  const progress = useAgyInstall((s) => s.progress);
  const retry = useAgyInstall((s) => s.retry);
  const logs = useAgyInstall((s) => s.logs);
  const [showLog, setShowLog] = useState(false);
  const [copied, setCopied] = useState(false);

  const done = status === "verifying" || status === "success";
  const failed = status === "failed";

  const currentStep = stage ? stepOf(stage) : "manifest";
  const currentIdx = STEP_ORDER.indexOf(currentStep);

  const pct = agyInstallPercent({ progress });
  const rawEta =
    progress?.total && progress.speed > 1024
      ? (progress.total - progress.downloaded) / progress.speed
      : null;
  // Whole minutes above two minutes, so the estimate does not flicker every second.
  const eta = rawEta !== null && rawEta > 120 ? Math.ceil(rawEta / 60) * 60 : rawEta;
  const downloading = currentStep === "download" && !failed && !done;

  const stepLabel = (key: StepKey) => {
    switch (key) {
      case "manifest":
        return version ? (
          <Trans
            i18nKey="setup.install.steps.manifestDone"
            values={{ version }}
            components={{ ver: <bdi dir="ltr" className="font-mono" /> }}
          />
        ) : (
          t("setup.install.steps.manifest")
        );
      case "download":
        return t(isUpdate ? "setup.update.steps.download" : "setup.install.steps.download");
      case "verify":
        return t("setup.install.steps.verify");
      case "install":
        return (
          <Trans
            i18nKey={isUpdate ? "setup.update.steps.replace" : "setup.install.steps.install"}
            components={{ agy: <bdi dir="ltr" /> }}
          />
        );
    }
  };

  const handleCopy = async () => {
    await copyText(MANUAL_INSTALL_COMMAND);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const downloadIdx = STEP_ORDER.indexOf("download");
  const downloadDone = done || currentIdx > downloadIdx;
  const downloadFailed = failed && currentIdx === downloadIdx;
  const meterNote =
    downloading && retry ? (
      t("setup.install.progress.retrying", { attempt: fa(retry.attempt), max: fa(retry.max) })
    ) : downloading && eta !== null && eta > SLOW_ETA_SECONDS ? (
      t("setup.install.progress.slow")
    ) : downloading && progress?.resumed ? (
      t("setup.install.progress.resumed")
    ) : host ? (
      <Trans
        i18nKey="setup.install.progress.from"
        values={{ host }}
        components={{ host: <bdi dir="ltr" className="font-mono" /> }}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-3">
      {progress && (
        <DownloadMeter
          label={downloadDone ? t("setup.install.progress.downloaded") : stepLabel("download")}
          percent={pct}
          state={downloadFailed ? "error" : downloadDone ? "done" : failed ? "error" : "active"}
          sizeText={
            progress.total
              ? t("setup.install.progress.sizeOf", {
                  done: formatSize(downloadDone ? progress.total : progress.downloaded),
                  total: formatSize(progress.total),
                })
              : formatSize(progress.downloaded)
          }
          speedText={
            downloading && progress.speed > 0
              ? t("setup.install.progress.speed", { speed: formatSize(progress.speed) })
              : null
          }
          etaText={downloading && eta !== null ? t("setup.install.progress.eta", { time: formatSeconds(eta) }) : null}
          note={meterNote}
          noteTone={downloading && retry ? "warning" : "muted"}
        />
      )}

      <ol className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-muted/20 p-4 text-xs">
        {STEP_ORDER.map((key, idx) => {
          const completed = done || idx < currentIdx;
          const active = !done && !failed && idx === currentIdx;
          const failedHere = failed && idx === currentIdx;
          return (
            <li key={key}>
              <div
                className={cn(
                  "flex items-center gap-2.5 leading-5 transition-colors",
                  completed && "text-success",
                  active && "font-medium text-foreground",
                  failedHere && "font-medium text-destructive",
                  !completed && !active && !failedHere && "text-muted-foreground",
                )}
              >
                <span className="grid size-5 shrink-0 place-items-center">
                  {completed ? (
                    <CheckCircle2 className="size-4 text-success" />
                  ) : active ? (
                    <Spinner className="size-4 text-primary" />
                  ) : failedHere ? (
                    <XCircle className="size-4 text-destructive" />
                  ) : (
                    <span className="grid size-5 place-items-center rounded-full border border-border/80 text-[0.7rem] tabular-nums">
                      {fa(idx + 1)}
                    </span>
                  )}
                </span>
                <span>{stepLabel(key)}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {failed && !isUpdate && (
        <div className="flex flex-col gap-2 rounded-xl border border-border/65 bg-muted/25 p-4 text-xs leading-5">
          <span className="text-foreground/90">{t("setup.install.manual.hint")}</span>
          <div className="flex items-center gap-2">
            <code
              dir="ltr"
              className="min-w-0 flex-1 truncate rounded-lg bg-foreground/8 px-2.5 py-1.5 font-mono text-[0.7rem]"
              title={MANUAL_INSTALL_COMMAND}
            >
              {MANUAL_INSTALL_COMMAND}
            </code>
            <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()}>
              {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
              {copied ? t("common.copied") : t("common.copy")}
            </Button>
          </div>
        </div>
      )}

      {failed && isUpdate && onFallbackPty && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/65 bg-muted/25 p-4 text-xs leading-5">
          <span className="text-foreground/90">
            <Trans i18nKey="setup.update.fallbackHint" components={{ agy: <bdi dir="ltr" /> }} />
          </span>
          <Button type="button" size="sm" variant="outline" onClick={onFallbackPty}>
            <Terminal data-icon="inline-start" />
            {t("setup.update.tryOfficialUpdater")}
          </Button>
        </div>
      )}

      {logs.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setShowLog((v) => !v)}
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <Terminal className="size-3.5" />
              {showLog ? t("setup.details.hide") : t("setup.details.show")}
              {showLog ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </Button>
          </div>
          {showLog && (
            <pre
              dir="ltr"
              className="max-h-48 overflow-auto rounded-xl bg-foreground/6 p-3 text-start font-mono text-[0.68rem] leading-5 whitespace-pre-wrap text-foreground/80"
            >
              {logs.join("\n")}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
