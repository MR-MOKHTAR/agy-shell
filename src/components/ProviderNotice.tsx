import { AlertTriangle, Download, KeyRound, RefreshCw, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AgySetupCard } from "@/components/AgySetupCard";
import { Button } from "@/components/ui/button";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { refreshKeys } from "@/hooks/use-stt-setup";
import { agyConnectionIssue, agyQuotaIssue } from "@/lib/agyReadiness";
import { resolveTaskModel } from "@/lib/models";
import { formatResetRelative } from "@/lib/quota";
import { useActiveTask, useApp } from "@/lib/store";
import type { SttEngine } from "@/lib/stt/catalog";
import { useLocalStt } from "@/lib/stt/localStore";
import { setupAction, setupMessage, type SttMissing } from "@/lib/stt/setup";

function Notice({ message, children }: { message: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2">
      <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
      <p role="status" className="min-w-40 flex-1 text-sm leading-6">{message}</p>
      {children}
    </div>
  );
}

export function SttNotice({ provider, issue }: {
  provider: SttEngine;
  issue: SttMissing;
}) {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const downloading = useLocalStt((s) => provider === "local" && !!s.download);
  const action = setupAction(provider, issue);
  const retry = issue === "unavailable";
  const download = issue === "model_missing" || issue === "engine_missing";
  const Icon = retry ? RefreshCw : download ? Download : provider === "local" ? Settings2 : KeyRound;
  return (
    <Notice message={setupMessage(provider, issue, stt)}>
      <Button size="sm" variant="outline" onClick={() => {
        if (retry) {
          if (provider === "local") void useLocalStt.getState().refresh();
          else void refreshKeys();
        } else action.onClick();
      }}>
        <Icon />
        {downloading && download ? t("readiness.progress") : action.label}
      </Button>
    </Notice>
  );
}

export function AgyNotice({ chooseModel, inSettings = false }: { chooseModel?: () => void; inSettings?: boolean }) {
  const { t } = useTranslation();
  const status = useAgyStatus();
  const settings = useApp((s) => s.settings);
  const task = useActiveTask();
  const correctionTask = useApp((s) => s.tasks.find((item) => item.id === "correct"));
  const onModelTab = useApp((s) => inSettings && s.settingsTab === "model");
  const issue = agyConnectionIssue(status);
  if (issue === "install" || issue === "login") return <AgySetupCard mode={issue} />;
  if (issue === "broken") {
    return (
      <Notice message={t("readiness.broken")}>
        <Button size="sm" variant="outline" onClick={() => useApp.getState().openSettings("agy")}>
          <Settings2 />{t("settings.panels.agy")}
        </Button>
      </Notice>
    );
  }
  if (!status.info || status.checking) return null;
  const correcting = task?.input === "audio" && settings.stt.engine !== "agy";
  const model = resolveTaskModel(inSettings ? undefined : correcting ? correctionTask : task, settings, status.models);
  const quota = agyQuotaIssue(status, model);
  if (!quota) return null;
  const reset = quota.kind === "exhausted" && formatResetRelative(quota.reset);
  const message = quota.kind === "unverified" ? t("readiness.unverified")
    : [t("readiness.exhausted", { group: quota.group }), reset].filter(Boolean).join(" · ");
  return (
    <Notice message={message}>
      {quota.kind === "exhausted" && quota.alternative && !onModelTab && (
        <Button size="sm" variant="outline" onClick={chooseModel ?? (() => useApp.getState().openSettings("model"))}>
          {t("readiness.switchModel")}
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={status.quotaLoading} onClick={() => void status.loadQuota(settings.bin)}>
        <RefreshCw className={status.quotaLoading ? "animate-spin" : undefined} />
        {t("quota.refresh")}
      </Button>
    </Notice>
  );
}
