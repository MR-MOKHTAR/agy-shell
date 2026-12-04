import { AudioLines, Files, FolderOpen, FileText, Loader2, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { JobKind } from "@/lib/jobs/types";
import { nameOf } from "@/lib/io";
import { fa } from "@/lib/rtl";
import { isLatinName } from "./batch-format";

export function WizardStepSource({
  kind,
  recursive,
  onRecursiveChange,
  scanning,
  error,
  selectedRoot,
  selectedCount,
  onPickFolder,
  onPickFiles,
}: {
  kind: JobKind;
  recursive: boolean;
  onRecursiveChange: (next: boolean) => void;
  scanning: boolean;
  error: string | null;
  selectedRoot?: string;
  selectedCount: number;
  onPickFolder: () => void;
  onPickFiles: () => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const isAudio = kind === "transcribe";
  const Icon = isAudio ? AudioLines : FileText;
  const rootName = selectedRoot ? nameOf(selectedRoot.replace(/[\\/]+$/, "")) : "";

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="text-center">
        <h2 className="text-xl font-bold text-foreground">
          {isAudio ? t("batch.wizard.source.headingAudio") : t("batch.wizard.source.headingDocuments")}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {isAudio ? t("batch.wizard.source.hintAudio") : t("batch.wizard.source.hintDocuments")}
        </p>
      </div>

      <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-border bg-card/80 p-8 text-center shadow-xs transition-colors hover:border-primary/45">
        {scanning ? (
          <div className="flex flex-col items-center justify-center gap-4 py-8">
            <motion.div
              animate={reducedMotion ? undefined : { scale: [1, 1.06, 1] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
              className="grid size-16 place-items-center rounded-2xl bg-primary/12 text-primary"
            >
              <Loader2 className="size-8 animate-spin" />
            </motion.div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">{t("batch.wizard.source.scanning")}</p>
              <p className="text-xs text-muted-foreground">{t("batch.wizard.source.scanningHint")}</p>
            </div>
            <div className="progress-indeterminate mt-1 h-1.5 w-48 rounded-full bg-muted" />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 py-3">
            <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Icon className="size-7" />
            </div>

            {selectedCount > 0 && (
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/8 px-3.5 py-1 text-xs font-medium text-primary">
                {rootName ? (
                  <span>
                    <Trans
                      i18nKey="batch.wizard.source.selectedFolder"
                      values={{ name: rootName }}
                      components={{ folder: <bdi dir={isLatinName(rootName) ? "ltr" : "auto"} /> }}
                    />{" "}
                    ({fa(selectedCount)})
                  </span>
                ) : (
                  <span>{t("batch.wizard.source.selectedFiles", { n: fa(selectedCount) })}</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button size="lg" className="h-11 rounded-xl px-5 text-sm font-semibold" onClick={onPickFolder}>
                <FolderOpen className="size-4" />
                {t("batch.wizard.source.pickFolder")}
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="h-11 rounded-xl px-5 text-sm font-semibold"
                onClick={onPickFiles}
              >
                <Files className="size-4" />
                {t("batch.wizard.source.pickFiles")}
              </Button>
            </div>

            <div className="mt-1 flex w-full max-w-md items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/70 px-4 py-3 text-start">
              <div className="min-w-0 flex-1">
                <Label htmlFor="batch-recursive-switch" className="text-xs font-semibold text-foreground">
                  {t("batch.wizard.source.includeSubfolders")}
                </Label>
                <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">
                  {t("batch.wizard.source.includeSubfoldersHint")}
                </p>
              </div>
              <Switch
                id="batch-recursive-switch"
                checked={recursive}
                onCheckedChange={onRecursiveChange}
              />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/6 px-4 py-3 text-xs text-destructive"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1 leading-5" dir="auto">
            {error}
          </div>
        </div>
      )}
    </div>
  );
}
