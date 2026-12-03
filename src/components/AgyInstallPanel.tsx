import { Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Terminal, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import i18n from "@/i18n";
import { Spinner } from "@/components/ui/spinner";
import {
  cancelInstallAgy,
  installAgy,
  toInstallFailure,
  updateAgy,
  type InstallEvent,
  type InstallFailure,
  type InstallResult,
  type InstallStage,
} from "@/lib/agy";
import { copyText } from "@/lib/io";
import { fa, formatSeconds, formatSize } from "@/lib/rtl";
import { cn } from "@/lib/utils";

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
const MAX_LOG_LINES = 200;

interface Progress {
  downloaded: number;
  total: number | null;
  speed: number;
  resumed: boolean;
}

export interface AgyInstallPanelProps {
  /** Whether to run a fresh install (`install_agy`) or an in-place update (`update_agy`). */
  mode?: "install" | "update";
  /** Configured `agy` binary path (used in `update` mode to resolve the binary to replace). */
  bin?: string;
  /** Finished: the binary is in place (the dialog then verifies it with `detect_agy`). */
  onSuccess: (result: InstallResult) => void;
  onFailure: (failure: InstallFailure) => void;
  /** Whether the dialog considers the flow failed (shows the manual fallback). */
  failed: boolean;
  /** Optional fallback for `update` mode: run the CLI's own `agy update` inside the PTY. */
  onFallbackPty?: () => void;
}

/** Localized one-line explanation of an install failure. */
export function installFailureText(f: InstallFailure): string {
  // Unicode isolates (FSI … PDI) keep the Latin host name intact inside right-to-left text.
  const host = `⁨${f.host || "?"}⁩`;
  return i18n.t(`setup.install.errors.${f.code}` as const, { host });
}

export function AgyInstallPanel({
  mode = "install",
  bin = "",
  onSuccess,
  onFailure,
  failed,
  onFallbackPty,
}: AgyInstallPanelProps) {
  const { t } = useTranslation();
  const isUpdate = mode === "update";
  const [stage, setStage] = useState<InstallStage | null>(null);
  const [done, setDone] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [host, setHost] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [retry, setRetry] = useState<{ attempt: number; max: number } | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [copied, setCopied] = useState(false);

  const onSuccessRef = useRef(onSuccess);
  const onFailureRef = useRef(onFailure);
  onSuccessRef.current = onSuccess;
  onFailureRef.current = onFailure;

  useEffect(() => {
    let active = true;
    let finished = false;
    const pushLog = (line: string) =>
      setLogs((prev) => {
        const next = [...prev, line];
        return next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next;
      });

    const handle = (ev: InstallEvent) => {
      if (!active) return;
      switch (ev.type) {
        case "stage":
          setStage(ev.stage);
          if (ev.stage !== "download") setRetry(null);
          break;
        case "manifest":
          setVersion(ev.version);
          setHost(ev.host);
          break;
        case "progress":
          setProgress({ downloaded: ev.downloaded, total: ev.total, speed: ev.speed, resumed: ev.resumed });
          if (ev.downloaded > 0 && ev.speed > 0) setRetry(null);
          break;
        case "retry":
          setRetry({ attempt: ev.attempt, max: ev.max });
          pushLog(`Retry ${ev.attempt}/${ev.max}: ${ev.reason}`);
          break;
        case "log":
          pushLog(ev.line);
          break;
      }
    };

    const run = isUpdate ? updateAgy(bin, handle) : installAgy(handle);
    run
      .then((res) => {
        finished = true;
        if (!active) return;
        setDone(true);
        onSuccessRef.current(res);
      })
      .catch((err) => {
        finished = true;
        if (!active) return;
        const f = toInstallFailure(err);
        pushLog(`Error (${f.code}): ${f.message}`);
        onFailureRef.current(f);
      });

    return () => {
      active = false;
      if (!finished) void cancelInstallAgy();
    };
  }, [isUpdate, bin]);

  const currentStep = stage ? stepOf(stage) : "manifest";
  const currentIdx = STEP_ORDER.indexOf(currentStep);

  const pct =
    progress?.total && progress.total > 0
      ? Math.min(100, Math.floor((progress.downloaded / progress.total) * 100))
      : null;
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

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-2 rounded-xl border border-border/65 bg-muted/25 p-4 text-xs">
        {STEP_ORDER.map((key, idx) => {
          const completed = done || idx < currentIdx;
          const active = !done && !failed && idx === currentIdx;
          const failedHere = failed && idx === currentIdx;
          return (
            <li key={key} className="flex flex-col gap-2">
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

              {key === "download" && progress && (idx === currentIdx || completed) && (
                <div className="flex flex-col gap-1.5 ps-7.5">
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={completed ? 100 : (pct ?? undefined)}
                  >
                    <div
                      className={cn(
                        "h-full rounded-full transition-[width] duration-300",
                        failedHere ? "bg-destructive/70" : "bg-primary",
                        pct === null && !completed && "w-1/3 animate-pulse",
                      )}
                      style={completed ? { width: "100%" } : pct !== null ? { width: `${pct}%` } : undefined}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.7rem] leading-4 text-muted-foreground tabular-nums">
                    <span>
                      {progress.total
                        ? t("setup.install.progress.sizeOf", {
                            done: formatSize(progress.downloaded),
                            total: formatSize(progress.total),
                          })
                        : formatSize(progress.downloaded)}
                      {pct !== null && !completed && ` (${t("common.percent", { value: fa(pct) })})`}
                    </span>
                    {downloading && progress.speed > 0 && (
                      <span>{t("setup.install.progress.speed", { speed: formatSize(progress.speed) })}</span>
                    )}
                    {downloading && eta !== null && (
                      <span>{t("setup.install.progress.eta", { time: formatSeconds(eta) })}</span>
                    )}
                    {host && (
                      <span>
                        <Trans
                          i18nKey="setup.install.progress.from"
                          values={{ host }}
                          components={{ host: <bdi dir="ltr" className="font-mono" /> }}
                        />
                      </span>
                    )}
                  </div>
                  {downloading && retry && (
                    <p className="text-[0.7rem] leading-4 text-warning">
                      {t("setup.install.progress.retrying", { attempt: fa(retry.attempt), max: fa(retry.max) })}
                    </p>
                  )}
                  {downloading && !retry && eta !== null && eta > SLOW_ETA_SECONDS && (
                    <p className="text-[0.7rem] leading-4 text-muted-foreground">{t("setup.install.progress.slow")}</p>
                  )}
                  {downloading && progress.resumed && !retry && (
                    <p className="text-[0.7rem] leading-4 text-muted-foreground">{t("setup.install.progress.resumed")}</p>
                  )}
                </div>
              )}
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
