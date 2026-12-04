import { Check, ChevronDown, Cpu, Play, ShieldCheck, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { ModelSelect } from "@/components/ModelSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAgyStatus } from "@/hooks/use-agy-status";
import type { ScannedFile } from "@/lib/batch-api";
import { BATCH_LIMITS, clampSetting } from "@/lib/jobs/limits";
import { estimateJobRequests } from "@/lib/jobs/planner";
import type { JobKind } from "@/lib/jobs/types";
import { resolveControlledModel } from "@/lib/models";
import { fa } from "@/lib/rtl";
import { LANGUAGE_CODE_BY_VALUE, LANGUAGES, TRANSCRIBE_STYLES, type TranscribeStyle } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { estimateBatchDurationRange, formatCount, formatTimeRange } from "./batch-format";

export interface WizardSettingsState {
  title: string;
  transcribeStyle: TranscribeStyle;
  autoCorrect: boolean;
  language: string;
  model: string;
  effort: string;
  autoCorrectModel: string;
  autoCorrectEffort: string;
  note: string;
  concurrency: number;
  delaySec: number;
  jitter: boolean;
  retries: number;
  chunkWords: number;
}

function WizardLanguageSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (lang: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState("");
  const code = LANGUAGE_CODE_BY_VALUE[value];
  const display = code ? t(`languages.${code}`) : value;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 text-sm text-foreground transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <span dir="auto" className="truncate font-medium">
            {display}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="max-h-72 w-64 overflow-y-auto p-1.5">
        <input
          value={customDraft}
          dir="auto"
          placeholder={t("composer.languagePicker.customPlaceholder")}
          onChange={(e) => setCustomDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && customDraft.trim()) {
              e.preventDefault();
              onChange(customDraft.trim());
              setCustomDraft("");
              setOpen(false);
            }
          }}
          className="mb-1.5 h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <div className="flex flex-col gap-0.5" role="radiogroup">
          {LANGUAGES.map((lang) => {
            const c = LANGUAGE_CODE_BY_VALUE[lang];
            const label = c ? t(`languages.${c}`) : lang;
            const active = lang === value;
            return (
              <button
                key={lang}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  onChange(lang);
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-sm transition-colors outline-none hover:bg-accent",
                  active && "bg-primary/10 font-semibold text-primary",
                )}
              >
                <span dir="auto">{label}</span>
                {active && <Check className="size-3.5 text-primary" />}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function WizardStepSettings({
  kind,
  selectedFiles,
  value,
  onChange,
  onStart,
  starting,
}: {
  kind: JobKind;
  selectedFiles: ScannedFile[];
  value: WizardSettingsState;
  onChange: (patch: Partial<WizardSettingsState>) => void;
  onStart: () => void;
  starting: boolean;
}) {
  const { t, i18n } = useTranslation();
  const isAudio = kind === "transcribe";
  const models = useAgyStatus((s) => s.models);
  const [advancedModelOpen, setAdvancedModelOpen] = useState(false);

  const resolvedModel = useMemo(
    () => resolveControlledModel(kind, { model: value.model, effort: value.effort }, models),
    [kind, value.model, value.effort, models, i18n.language],
  );
  const isAutoModel = resolvedModel.source === "auto";

  const requests = estimateJobRequests(selectedFiles, kind, {
    chunkWords: value.chunkWords,
    autoCorrect: value.autoCorrect,
  });
  const [minSecs, maxSecs] = estimateBatchDurationRange(selectedFiles, kind, {
    concurrency: value.concurrency,
    delaySec: value.delaySec,
    chunkWords: value.chunkWords,
    autoCorrect: value.autoCorrect,
  });
  const estimateText = formatTimeRange(minSecs, maxSecs);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-foreground">{t("batch.wizard.settings.heading")}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.wizard.settings.hint")}</p>
      </div>

      {/* Job title */}
      <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
        <Label htmlFor="batch-job-title" className="text-xs font-semibold text-foreground">
          {t("batch.wizard.settings.titleLabel")}
        </Label>
        <Input
          id="batch-job-title"
          dir="auto"
          value={value.title}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder={t("batch.wizard.settings.titlePlaceholder")}
          className="mt-2 h-10 rounded-xl bg-background"
        />
      </div>

      {/* Task options card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="text-sm font-bold text-foreground">{t("batch.wizard.settings.taskCardTitle")}</div>

        {isAudio ? (
          <>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                {t("batch.wizard.settings.transcribeStyleLabel")}
              </Label>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
                {TRANSCRIBE_STYLES.map((style) => {
                  const active = value.transcribeStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onChange({ transcribeStyle: style })}
                      className={cn(
                        "flex flex-col items-start gap-1 rounded-xl border p-3 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border bg-background hover:border-primary/45",
                      )}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className={cn("text-xs font-bold", active ? "text-primary" : "text-foreground")}>
                          {t(`settings.prompts.behavior.transcribeStyles.${style}.label`)}
                        </span>
                        {active && <Check className="size-3.5 text-primary" />}
                      </div>
                      <p className="text-[0.6875rem] leading-5 text-muted-foreground">
                        {t(`settings.prompts.behavior.transcribeStyles.${style}.hint`)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-border/85 bg-background px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <Label htmlFor="batch-autocorrect" className="text-xs font-semibold text-foreground">
                  {t("batch.wizard.settings.autoCorrectLabel")}
                </Label>
                <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">
                  {t("batch.wizard.settings.autoCorrectHint")}
                </p>
              </div>
              <Switch
                id="batch-autocorrect"
                checked={value.autoCorrect}
                onCheckedChange={(v) => onChange({ autoCorrect: v })}
              />
            </div>
          </>
        ) : (
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground">
              {t("batch.wizard.settings.targetLanguageLabel")}
            </Label>
            <WizardLanguageSelect value={value.language} onChange={(language) => onChange({ language })} />
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="batch-note" className="text-xs font-semibold text-muted-foreground">
            {t("batch.wizard.settings.noteLabel")}
          </Label>
          <Textarea
            id="batch-note"
            dir="auto"
            rows={2}
            value={value.note}
            onChange={(e) => onChange({ note: e.target.value })}
            placeholder={
              isAudio
                ? t("batch.wizard.settings.notePlaceholderAudio")
                : t("batch.wizard.settings.notePlaceholderDoc")
            }
            className="min-h-18 rounded-xl bg-background text-xs leading-6"
          />
        </div>
      </div>

      {/* Model & thinking effort card */}
      <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
            {isAutoModel ? <Sparkles className="size-4" /> : <Cpu className="size-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-foreground">{t("batch.wizard.settings.modelCardTitle")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("batch.wizard.settings.modelCardHint")}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <ModelSelect
            taskId={kind}
            value={{ model: value.model, effort: value.effort }}
            onChange={({ model, effort }) => onChange({ model, effort })}
            variant="field"
            side="bottom"
            align="start"
          />
          <p className="text-[0.6875rem] leading-5 text-muted-foreground">{resolvedModel.reason}</p>
        </div>

        {isAudio && value.autoCorrect && (
          <Collapsible
            open={advancedModelOpen}
            onOpenChange={setAdvancedModelOpen}
            className="border-t border-border/70 pt-3"
          >
            <CollapsibleTrigger className="flex items-center gap-1.5 rounded-lg text-xs font-semibold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
              <ChevronDown className={cn("size-3.5 transition-transform", advancedModelOpen && "rotate-180")} />
              <span>{t("batch.wizard.settings.modelAdvanced")}</span>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground">
                {t("batch.wizard.settings.autoCorrectModelLabel")}
              </Label>
              <ModelSelect
                taskId="correct"
                value={{ model: value.autoCorrectModel, effort: value.autoCorrectEffort }}
                onChange={({ model, effort }) =>
                  onChange({ autoCorrectModel: model, autoCorrectEffort: effort })
                }
                variant="field"
                side="bottom"
                align="start"
              />
              <p className="text-[0.6875rem] leading-5 text-muted-foreground">
                {t("batch.wizard.settings.autoCorrectModelHint")}
              </p>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      {/* Pace & safety card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-success/12 text-success">
            <ShieldCheck className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-foreground">{t("batch.wizard.settings.paceCardTitle")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("batch.wizard.settings.paceExplanation")}
            </p>
          </div>
        </div>

        <div className="divide-y divide-border/70 border-t border-border/70">
          {/* Concurrency 1/2/3 */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-foreground">
                {t("batch.wizard.settings.concurrencyLabel")}
              </div>
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {t("batch.wizard.settings.concurrencyHint")}
              </p>
            </div>
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1"
              role="radiogroup"
              aria-label={t("batch.wizard.settings.concurrencyLabel")}
            >
              {[1, 2, 3].map((n) => {
                const active = value.concurrency === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChange({ concurrency: clampSetting("concurrency", n) })}
                    className={cn(
                      "min-w-9 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "bg-primary-solid text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {fa(n)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rest seconds slider 3–120 */}
          <div className="flex flex-col gap-2 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="batch-delay-slider" className="text-xs font-semibold text-foreground">
                {t("batch.wizard.settings.delayLabel")}
              </Label>
              <span className="rounded-full border border-border/70 bg-background px-2.5 py-0.5 text-xs font-semibold text-foreground tabular-nums">
                {t("batch.wizard.settings.delayValue", { n: fa(value.delaySec) })}
              </span>
            </div>
            <input
              id="batch-delay-slider"
              type="range"
              min={BATCH_LIMITS.delaySec[0]}
              max={BATCH_LIMITS.delaySec[1]}
              step={1}
              value={value.delaySec}
              onChange={(e) => onChange({ delaySec: clampSetting("delaySec", Number(e.target.value)) })}
              className="h-2 w-full cursor-pointer accent-primary"
            />
            <div className="flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
              <span>{t("batch.wizard.settings.delayValue", { n: fa(BATCH_LIMITS.delaySec[0]) })}</span>
              <span>{t("batch.wizard.settings.delayValue", { n: fa(BATCH_LIMITS.delaySec[1]) })}</span>
            </div>
          </div>

          {/* Random rhythm (jitter) */}
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div className="min-w-0 flex-1">
              <Label htmlFor="batch-jitter" className="text-xs font-semibold text-foreground">
                {t("batch.wizard.settings.jitterLabel")}
              </Label>
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                {t("batch.wizard.settings.jitterHint")}
              </p>
            </div>
            <Switch id="batch-jitter" checked={value.jitter} onCheckedChange={(v) => onChange({ jitter: v })} />
          </div>

          {/* Retries 0..3 */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="text-xs font-semibold text-foreground">{t("batch.wizard.settings.retriesLabel")}</div>
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1"
              role="radiogroup"
              aria-label={t("batch.wizard.settings.retriesLabel")}
            >
              {[0, 1, 2, 3].map((n) => {
                const active = value.retries === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChange({ retries: clampSetting("retries", n) })}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "bg-primary-solid text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {n === 0
                      ? t("batch.wizard.settings.retriesNone")
                      : t("batch.wizard.settings.retriesValue", { n: fa(n) })}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chunk size slider for translate */}
          {!isAudio && (
            <div className="flex flex-col gap-2 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="batch-chunk-slider" className="text-xs font-semibold text-foreground">
                  {t("batch.wizard.settings.chunkWordsLabel")}
                </Label>
                <span className="rounded-full border border-border/70 bg-background px-2.5 py-0.5 text-xs font-semibold text-foreground tabular-nums">
                  {t("batch.wizard.settings.chunkWordsValue", { n: formatCount(value.chunkWords) })}
                </span>
              </div>
              <input
                id="batch-chunk-slider"
                type="range"
                min={BATCH_LIMITS.chunkWords[0]}
                max={BATCH_LIMITS.chunkWords[1]}
                step={500}
                value={value.chunkWords}
                onChange={(e) => onChange({ chunkWords: clampSetting("chunkWords", Number(e.target.value)) })}
                className="h-2 w-full cursor-pointer accent-primary"
              />
              <p className="text-[0.6875rem] leading-5 text-muted-foreground">
                {t("batch.wizard.settings.chunkWordsHint")}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Summary bar + big Start button */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/35 bg-primary/8 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground tabular-nums">
          <span>
            {t("batch.wizard.settings.summaryLine", {
              files: formatCount(selectedFiles.length),
              requests: formatCount(requests),
              estimate: estimateText,
            })}
          </span>
          <Badge
            variant="outline"
            className="h-5.5 gap-1 rounded-full border-primary/30 bg-background/85 px-2 text-[0.6875rem] font-medium text-foreground"
          >
            {isAutoModel ? (
              <Sparkles className="size-3 shrink-0 text-primary" />
            ) : (
              <Cpu className="size-3 shrink-0 text-muted-foreground" />
            )}
            <bdi dir="ltr" className="truncate">
              {resolvedModel.displayFamily}
            </bdi>
            {resolvedModel.displayEffort && (
              <>
                <span className="opacity-50" aria-hidden>
                  ·
                </span>
                <span className="text-muted-foreground">{resolvedModel.displayEffort}</span>
              </>
            )}
          </Badge>
        </div>
        <Button
          size="lg"
          disabled={starting || selectedFiles.length === 0}
          onClick={onStart}
          className="h-11 min-w-36 rounded-xl px-6 text-sm font-bold shadow-sm"
        >
          <Play className="size-4 fill-current" />
          {starting ? t("batch.wizard.starting") : t("batch.wizard.start")}
        </Button>
      </div>
    </div>
  );
}
