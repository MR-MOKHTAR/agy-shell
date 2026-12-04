import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  RotateCw,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { APP_RELEASES_URL, useAppUpdate } from "@/hooks/use-app-update";
import { inTauri } from "@/lib/agy";
import { fa, formatSize } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

function isLinuxPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";
  if (/android/i.test(ua)) return false;
  return /linux/i.test(platform) || /linux/i.test(ua);
}

function formatReleaseDate(raw: string | undefined, locale: string): string | null {
  if (!raw?.trim()) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.trim();
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(parsed);
  } catch {
    return raw.trim();
  }
}

export function AppUpdateDialog() {
  const { t, i18n } = useTranslation();
  const running = useApp((s) => s.running);

  const open = useAppUpdate((s) => s.dialogOpen);
  const update = useAppUpdate((s) => s.update);
  const currentVersion = useAppUpdate((s) => s.currentVersion);
  const installing = useAppUpdate((s) => s.installing);
  const installed = useAppUpdate((s) => s.installed);
  const downloaded = useAppUpdate((s) => s.downloaded);
  const downloadTotal = useAppUpdate((s) => s.downloadTotal);
  const error = useAppUpdate((s) => s.error);
  const closeDialog = useAppUpdate((s) => s.closeDialog);
  const skipCurrentVersion = useAppUpdate((s) => s.skipCurrentVersion);
  const installUpdate = useAppUpdate((s) => s.installUpdate);
  const restartApp = useAppUpdate((s) => s.restartApp);

  const formattedDate = useMemo(
    () => formatReleaseDate(update?.date, i18n.language),
    [update?.date, i18n.language],
  );
  const isLinux = useMemo(() => isLinuxPlatform(), []);
  const [showErrorDetails, setShowErrorDetails] = useState(false);

  useEffect(() => {
    setShowErrorDetails(false);
  }, [error, open]);

  if (!open || !update) return null;

  const fromVersion = currentVersion || update.currentVersion;
  const toVersion = update.version;
  const pct =
    downloadTotal && downloadTotal > 0
      ? Math.min(100, Math.floor((downloaded / downloadTotal) * 100))
      : null;

  const openReleasesPage = () => {
    if (inTauri) {
      void openUrl(APP_RELEASES_URL);
    } else {
      window.open(APP_RELEASES_URL, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDialog()}>
      <DialogContent
        className="surface-dialog flex max-h-[90vh] w-[min(600px,94vw)] max-w-none flex-col gap-4 overflow-y-auto p-5 sm:max-w-none"
        showCloseButton={false}
      >
        <DialogHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-primary/12">
              <ArrowUpCircle className="size-4.5 text-primary" />
            </div>
            <div className="space-y-1">
              <DialogTitle className="text-base font-semibold">
                <Trans i18nKey="appUpdate.dialog.title" components={{ brand: <bdi dir="ltr" /> }} />
              </DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-5 text-muted-foreground">
                <span>
                  <Trans
                    i18nKey="appUpdate.dialog.versions"
                    values={{ current: fromVersion, latest: toVersion }}
                    components={{
                      cur: <bdi dir="ltr" className="font-mono font-medium text-foreground/85" />,
                      lat: <bdi dir="ltr" className="font-mono font-semibold text-primary" />,
                    }}
                  />
                </span>
                {formattedDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{t("appUpdate.dialog.releasedOn", { date: formattedDate })}</span>
                  </>
                )}
              </DialogDescription>
            </div>
          </div>

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={installing}
            className="shrink-0 rounded-lg text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
            aria-label={t("settings.close")}
            onClick={closeDialog}
          >
            <X className="size-4" />
          </Button>
        </DialogHeader>

        {/* Active agy run warning */}
        {running && !installing && !installed && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs leading-5 text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{t("appUpdate.dialog.activeRunWarning")}</span>
          </div>
        )}

        {/* Release notes */}
        {update.body?.trim() ? (
          <div className="flex flex-col gap-1.5">
            <div className="text-xs font-medium text-muted-foreground">{t("appUpdate.dialog.releaseNotes")}</div>
            <div
              dir="auto"
              className="doc max-h-64 overflow-y-auto rounded-xl border border-border/65 bg-muted/25 p-3.5 text-xs leading-6"
            >
              <Markdown text={update.body} />
            </div>
          </div>
        ) : null}

        {/* Download & install progress */}
        {installing && (
          <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/35 p-3.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <Spinner className="size-4 shrink-0 text-primary" />
              <span>
                {pct === 100 ? t("appUpdate.dialog.installing") : t("appUpdate.dialog.downloading")}
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? undefined}
            >
              <div
                className={cn(
                  "h-full rounded-full bg-primary transition-[width] duration-200",
                  pct === null && "w-1/3 animate-pulse",
                )}
                style={pct !== null ? { width: `${pct}%` } : undefined}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[0.7rem] text-muted-foreground tabular-nums">
              <span>
                {downloadTotal
                  ? t("setup.install.progress.sizeOf", {
                      done: formatSize(downloaded),
                      total: formatSize(downloadTotal),
                    })
                  : downloaded > 0
                    ? formatSize(downloaded)
                    : ""}
              </span>
              {pct !== null && <span>{t("common.percent", { value: fa(pct) })}</span>}
            </div>
          </div>
        )}

        {/* Installed -> prompt restart */}
        {installed && (
          <div className="flex items-center gap-2.5 rounded-xl border border-success/35 bg-success/10 px-3.5 py-2.5 text-xs leading-5 text-success">
            <CheckCircle2 className="size-4 shrink-0" />
            <span className="font-medium">{t("appUpdate.dialog.readyToRestart")}</span>
          </div>
        )}

        {/* Error banner */}
        {error && !installing && (
          <div className="flex flex-col gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-3 text-xs leading-5">
            <div className="flex items-start gap-2.5 text-destructive">
              <XCircle className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="font-medium">{t("appUpdate.dialog.failed")}</div>
                {isLinux && (
                  <div className="space-y-1 text-[0.75rem] leading-5 text-foreground/85">
                    <p>
                      <Trans
                        i18nKey="appUpdate.dialog.linuxPackageManagerHint"
                        components={{
                          code: (
                            <code
                              dir="ltr"
                              className="rounded bg-foreground/8 px-1 py-0.5 font-mono text-[0.7rem]"
                            />
                          ),
                          bdi: <bdi dir="ltr" />,
                        }}
                      />
                    </p>
                    <p>{t("appUpdate.dialog.linuxPasswordHint")}</p>
                  </div>
                )}
                <div className="pt-0.5">
                  <button
                    type="button"
                    aria-expanded={showErrorDetails}
                    onClick={() => setShowErrorDetails((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md text-[0.7rem] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span>{t("appUpdate.dialog.details")}</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform duration-150",
                        showErrorDetails && "rotate-180",
                      )}
                    />
                  </button>
                  {showErrorDetails && (
                    <pre
                      dir="ltr"
                      className="mt-1.5 max-h-32 overflow-auto rounded-lg bg-foreground/6 px-2.5 py-2 text-start font-mono text-[0.68rem] leading-4.5 break-words whitespace-pre-wrap text-foreground/80"
                    >
                      {error}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="-mx-5 -mb-5 flex-wrap gap-2 px-5 py-3.5">
          {installed ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={closeDialog}>
                {t("appUpdate.later")}
              </Button>
              <Button type="button" variant="default" size="sm" onClick={() => void restartApp()}>
                <RotateCw data-icon="inline-start" />
                {t("appUpdate.dialog.restartNow")}
              </Button>
            </>
          ) : error && !installing ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={skipCurrentVersion}>
                {t("appUpdate.dialog.skipVersion")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={closeDialog}>
                {t("appUpdate.later")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={openReleasesPage}>
                <ExternalLink data-icon="inline-start" />
                {t("appUpdate.dialog.downloadFromGithub")}
              </Button>
              <Button type="button" variant="default" size="sm" onClick={() => void installUpdate()}>
                <RotateCw data-icon="inline-start" />
                {t("appUpdate.dialog.tryAgain")}
              </Button>
            </>
          ) : (
            <>
              {!installing && (
                <Button type="button" variant="ghost" size="sm" onClick={skipCurrentVersion}>
                  {t("appUpdate.dialog.skipVersion")}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" disabled={installing} onClick={closeDialog}>
                {t("appUpdate.later")}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={installing}
                onClick={() => void installUpdate()}
              >
                {installing ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                {t("appUpdate.dialog.downloadAndInstall")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
