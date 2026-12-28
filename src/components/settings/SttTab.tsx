import { AgyNotice, SttNotice } from "@/components/ProviderNotice";
import { refreshKeys, useSttSetup } from "@/hooks/use-stt-setup";
import { ENGINE_ICON } from "@/components/sttEngineIcons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SettingsDetails, SettingsRow } from "@/components/app/Settings";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  CircleCheck,
  Download,
  Info,
  FolderOpen,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PageHeader } from "@/components/settings/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { pickDirectory } from "@/lib/io";
import { fa, formatSize } from "@/lib/rtl";
import { updateSttSettings, useApp } from "@/lib/store";
import {
  addKey,
  type CudaProblem,
  cudaProblem,
  type KeyList,
  type KeyMeta,
  type KeyProvider,
  removeKey,
  reorderKeys,
  sttAvailable,
  testKey,
} from "@/lib/stt/api";
import {
  COHERE_LANGUAGE_CHOICES,
  COHERE_LANGUAGES,
  COHERE_MODELS,
  type CohereLanguage,
  GEMINI_MODELS,
  geminiModel,
  cleanVocabulary,
  LIVE_LANGUAGES,
  LIVE_PACES,
  type LiveLanguage,
  type LivePace,
  GROQ_MODELS,
  LOCAL_ENGINE_LABELS,
  LOCAL_MODEL_LABELS,
  RECORD_KEEP_DAYS,
  type SttEngine,
  STT_ENGINES,
} from "@/lib/stt/catalog";
import { needsLocalEngine, selectedLocalModel } from "@/lib/stt/local";
import { useLocalStt } from "@/lib/stt/localStore";
import {
  cleanRecordings,
  defaultRecordingsFolder,
  type InputDevice,
  listInputDevices,
  type RecordingsUsage,
} from "@/lib/stt/recorder";
import { classifyGeminiReply, errorMessage } from "@/lib/stt/geminiErrors";
import { keyRejectionText } from "@/lib/stt/keyRejection";
import { clearInvalid, clearKey, markInvalid, resetUsage, useSttUsage } from "@/lib/stt/usage";
import { cn } from "@/lib/utils";

const EMPTY_KEYS: KeyList = { gemini: [], groq: [], cohere: [] };

async function reloadKeys() {
  await refreshKeys();
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      </div>
      <div className="panel divide-y divide-border px-card">{children}</div>
    </section>
  );
}

function KeysCard({
  provider,
  keys,
  reload,
  dashboardUrl,
}: {
  provider: KeyProvider;
  keys: KeyMeta[];
  reload: () => Promise<void>;
  dashboardUrl: string;
}) {
  const { t } = useTranslation();
  const invalid = useSttUsage((s) => s.invalid);
  const [label, setLabel] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const add = async () => {
    const value = secret.trim();
    if (!value) return;
    setBusy("add");
    try {
      await addKey(provider, label.trim(), value);
      setLabel("");
      setSecret("");
      await reload();
    } catch (e) {
      const msg = String(e);
      toast.error(
        msg.startsWith("duplicate")
          ? t("stt.keys.duplicate")
          : msg === "not_gemini_key"
            ? t("stt.keys.notGeminiKey")
            : msg.includes("invalid")
              ? t("stt.keys.badFormat")
              : msg,
      );
    } finally {
      setBusy(null);
    }
  };

  const test = async (k: KeyMeta) => {
    // The last characters tell which key was tested when names look alike.
    const label = `${k.label} ${k.hint}`;
    setBusy(k.id);
    try {
      const r = await testKey(provider, k.id);
      if (r.ok) {
        clearKey(k.id);
        toast.success(t("stt.keys.works", { label }));
      } else {
        const failed = t("stt.keys.failed", { label, status: r.status });
        if (provider === "gemini") {
          // Only a refusal of the key itself marks it; a blocked location or a busy service does not.
          const failure = classifyGeminiReply(r.status, r.body, null);
          if (failure.kind === "invalid_key") {
            markInvalid(k.id, failure.reason);
            toast.error(failed, { description: keyRejectionText(failure.reason) });
          } else {
            clearInvalid(k.id);
            toast.error(t("stt.keys.testFailed", { label, status: r.status }), {
              description: failure.kind === "location" ? t("stt.errors.location_blocked") : errorMessage(r.body).slice(0, 300),
            });
          }
          return;
        }
        if (r.status === 400 || r.status === 401 || r.status === 403) markInvalid(k.id, `HTTP ${r.status}`);
        toast.error(failed, { description: r.body.slice(0, 300) });
      }
    } catch (e) {
      toast.error(t("stt.keys.unreachable"), { description: String((e as { message?: string })?.message ?? e) });
    } finally {
      setBusy(null);
    }
  };

  const move = async (index: number, dir: -1 | 1) => {
    const ids = keys.map((k) => k.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    await reorderKeys(provider, ids);
    await reload();
  };

  const remove = async (k: KeyMeta) => {
    if (confirmRemove !== k.id) {
      setConfirmRemove(k.id);
      window.setTimeout(() => setConfirmRemove((c) => (c === k.id ? null : c)), 4000);
      return;
    }
    setConfirmRemove(null);
    await removeKey(provider, k.id);
    clearKey(k.id);
    await reload();
  };

  return (
    <>
      {keys.length === 0 && (
        <p className="py-4 text-sm text-muted-foreground">{t("stt.keys.none")}</p>
      )}
      {keys.map((k, i) => (
        <div key={k.id} className="flex flex-wrap items-center gap-2 py-2">
          <KeyRound className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm">
            {k.label}{" "}
            <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
              {k.hint}
            </bdi>
          </span>
          {invalid[k.id] && (
            <span className="inline-flex h-5 items-center rounded-md bg-destructive/10 px-2 text-xs text-destructive">
              {t("stt.keys.rejected")}
            </span>
          )}
          {provider === "gemini" && invalid[k.id] && (
            <p className="order-last basis-full text-xs text-muted-foreground">{keyRejectionText(invalid[k.id])}</p>
          )}
          <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={() => void test(k)}>
            {busy === k.id ? <Loader2 className="animate-spin" /> : <CircleCheck />}
            {t("stt.keys.test")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("stt.moveUp")}
            disabled={i === 0}
            onClick={() => void move(i, -1)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("stt.moveDown")}
            disabled={i === keys.length - 1}
            onClick={() => void move(i, 1)}
          >
            <ArrowDown />
          </Button>
          <Button
            type="button"
            variant={confirmRemove === k.id ? "destructive" : "ghost"}
            size="sm"
            aria-label={t("stt.keys.remove")}
            onClick={() => void remove(k)}
          >
            <Trash2 />
            {confirmRemove === k.id && t("stt.keys.confirmRemove")}
          </Button>
        </div>
      ))}
      <div className="flex flex-col gap-2 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            dir="auto"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            aria-label={t("stt.keys.labelPlaceholder")}
            placeholder={t("stt.keys.labelPlaceholder")}
            className="w-full @xl:w-40"
            maxLength={40}
          />
          <Input
            id="stt-key"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
            type="password"
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            aria-label={t("stt.keys.keyPlaceholder")}
            placeholder={t("stt.keys.keyPlaceholder")}
            className="min-w-0 flex-1 font-mono placeholder:font-sans"
          />
          <Button type="button" disabled={!secret.trim() || busy === "add"} onClick={() => void add()}>
            {busy === "add" ? <Loader2 className="animate-spin" /> : <Plus />}
            {t("stt.keys.add")}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("stt.keys.whereFrom")}{" "}
          <bdi dir="ltr" className="font-mono break-all select-text">
            {dashboardUrl}
          </bdi>
          {" · "}
          {t("stt.keys.storedLocally")}
        </p>
      </div>
    </>
  );
}

/** One Gemini model is picked and the run stays on it; this list is where it is chosen. */
function GeminiModels({ keyCount }: { keyCount: number }) {
  const { t } = useTranslation();
  const chosen = useApp((s) => s.settings.stt.geminiModel);
  const counts = useSttUsage((s) => s.counts);
  const day = useSttUsage((s) => s.day);

  const usedToday = (model: string) =>
    Object.entries(counts).reduce((sum, [k, n]) => (k.endsWith(`|${model}`) ? sum + n : sum), 0);

  return (
    <>
      <SettingsRow
        flush
        label={t("stt.gemini.modelsTitle")}
        htmlFor="gemini-model"
        control={
          <Select value={chosen} onValueChange={(id) => updateSttSettings({ geminiModel: id })}>
            <SelectTrigger id="gemini-model" className="max-w-full">
              <SelectValue>
                <bdi dir="ltr">{geminiModel(chosen)?.label ?? t("stt.modelPicker.noneOn")}</bdi>
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper">
              {GEMINI_MODELS.map((def) => {
                const cap = def.dailyLimit * Math.max(keyCount, 1);
                return (
                  <SelectItem key={def.id} value={def.id} textValue={def.label}>
                    <span className="flex flex-col gap-1">
                      <bdi dir="ltr">{def.label}</bdi>
                      <span className="text-xs whitespace-normal text-muted-foreground tabular-nums">
                        {t(`stt.gemini.group.${def.group}`)} ·{" "}
                        {def.api === "live" ? t("stt.gemini.liveNote") : t("stt.gemini.perDay", { n: fa(def.dailyLimit) })} ·{" "}
                        {def.api === "live"
                          ? t("stt.gemini.sessionsToday", { used: fa(usedToday(def.id)) })
                          : t("stt.gemini.usedToday", { used: fa(usedToday(def.id)), cap: fa(cap) })}
                      </span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2 py-3">
        <p className="text-sm text-muted-foreground">
          {t("stt.gemini.resetNote", { day: fa(day) })}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={resetUsage}>
          <RotateCcw />
          {t("stt.gemini.resetCounts")}
        </Button>
      </div>
    </>
  );
}

function GeminiPrompt() {
  const { t } = useTranslation();
  const style = useApp((s) => s.settings.stt.geminiStyle);
  const mode = useApp((s) => s.settings.stt.transcribeMode);
  // The live model always writes word for word, so the style does not apply to it.
  const liveChosen = useApp((s) => geminiModel(s.settings.stt.geminiModel)?.api === "live");
  return (
    <>
      <p className="py-3 text-sm text-muted-foreground">{t("stt.gemini.prompt.about")}</p>
      <SettingsRow
        flush
        label={t("stt.gemini.prompt.label")}
        description={t("stt.gemini.prompt.hint")}
        control={
          <>
            <Select value={style} onValueChange={(v) => updateSttSettings({ geminiStyle: v as "tidy" | "classic" })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="tidy">{t("stt.gemini.prompt.tidy")}</SelectItem>
                <SelectItem value="classic">{t("stt.gemini.prompt.classic")}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.gemini.mode.label")}
        description={liveChosen ? t("stt.gemini.mode.liveNote") : t("stt.gemini.mode.hint")}
        control={
          <>
            <Select disabled={liveChosen} value={mode} onValueChange={(v) => updateSttSettings({ transcribeMode: v as "verbatim" | "smart" })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="verbatim">{t("stt.gemini.mode.verbatim")}</SelectItem>
                <SelectItem value="smart">{t("stt.gemini.mode.smart")}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      />
    </>
  );
}

/** Language and speed for Gemini Transcribe Live; shown while that model is picked. */
/** Names and terms for the live model, one per line; kept tidy when the field loses focus. */
function LiveVocabulary() {
  const { t } = useTranslation();
  const words = useApp((s) => s.settings.stt.liveVocabulary);
  const [text, setText] = useState(() => words.join("\n"));
  useEffect(() => setText(words.join("\n")), [words]);
  const save = () => {
    const next = cleanVocabulary(text.split("\n"));
    setText(next.join("\n"));
    if (next.join("\n") !== words.join("\n")) updateSttSettings({ liveVocabulary: next });
  };
  return (
    <SettingsRow
      flush
      stacked
      htmlFor="live-vocabulary"
      label={t("stt.gemini.live.vocabulary")}
      description={t("stt.gemini.live.vocabularyHint", { count: words.length, n: fa(words.length) })}
      control={
        <Textarea
          id="live-vocabulary"
          dir="auto"
          rows={4}
          className="max-h-60"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          placeholder={t("stt.gemini.live.vocabularyPlaceholder")}
        />
      }
    />
  );
}

function GeminiLiveOptions() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  return (
    <>
      <div className="flex flex-col gap-1 py-3 text-sm text-muted-foreground">
        <p>{t("stt.gemini.live.about")}</p>
        <Collapsible>
          <CollapsibleTrigger className="group inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {t("stt.gemini.live.howTitle")}
            <ChevronDown className="size-3 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p className="mt-1">{t("stt.gemini.live.howBody")}</p>
          </CollapsibleContent>
        </Collapsible>
      </div>
      <SettingsRow
        flush
        label={t("stt.gemini.live.language")}
        description={t("stt.gemini.live.languageHint")}
        control={
          <>
            <Select value={stt.liveLanguage} onValueChange={(v) => updateSttSettings({ liveLanguage: v as LiveLanguage })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {LIVE_LANGUAGES.map((l) => (
                  <SelectItem key={l} value={l}>
                    {t(`stt.gemini.live.languages.${l}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.gemini.live.pace")}
        description={t("stt.gemini.live.paceHint")}
        control={
          <>
            <Select value={String(stt.livePace)} onValueChange={(v) => updateSttSettings({ livePace: Number(v) as LivePace })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {LIVE_PACES.map((p) => (
                  <SelectItem key={p} value={String(p)}>
                    {t(`stt.gemini.live.paces.${p}` as "stt.gemini.live.paces.1")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <LiveVocabulary />
    </>
  );
}

function GroqOptions() {
  const { t } = useTranslation();
  const model = useApp((s) => s.settings.stt.groqModel);
  const language = useApp((s) => s.settings.stt.groqLanguage);
  return (
    <>
      <SettingsRow
        flush
        label={t("stt.groq.model")}
        htmlFor="groq-model"
        control={
          <>
            <Select value={model} onValueChange={(v) => updateSttSettings({ groqModel: v })}>
              <SelectTrigger id="groq-model" className="max-w-full min-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {GROQ_MODELS.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <bdi dir="ltr">{m.label}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.groq.language.label")}
        description={t("stt.groq.language.hint")}
        control={
          <>
            <Select value={language} onValueChange={(v) => updateSttSettings({ groqLanguage: v as "auto" | "fa" | "ar" })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="auto">{t("stt.language.auto")}</SelectItem>
                <SelectItem value="fa">{t("stt.language.fa")}</SelectItem>
                <SelectItem value="ar">{t("stt.language.ar")}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      />
    </>
  );
}

function CohereOptions() {
  const { t } = useTranslation();
  const model = useApp((s) => s.settings.stt.cohereModel);
  const language = useApp((s) => s.settings.stt.cohereLanguage);
  return (
    <>
      <SettingsRow
        flush
        label={t("stt.cohere.model")}
        htmlFor="cohere-model"
        control={
          <>
            <Select value={model} onValueChange={(v) => updateSttSettings({ cohereModel: v })}>
              <SelectTrigger id="cohere-model" className="max-w-full min-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {COHERE_MODELS.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <bdi dir="ltr">{m.label}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.cohere.language.label")}
        description={t("stt.cohere.language.hint")}
        control={
          <>
            <Select value={language} onValueChange={(v) => updateSttSettings({ cohereLanguage: v as CohereLanguage })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {COHERE_LANGUAGE_CHOICES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {t(`stt.language.${code}` as "stt.language.auto")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
    </>
  );
}

function DownloadButton({
  kind,
  id,
  installed,
  warn = false,
}: {
  kind: "engine" | "model";
  id: string;
  installed: boolean;
  /** Ask once more before downloading (the row already says why). */
  warn?: boolean;
}) {
  const { t } = useTranslation();
  const download = useLocalStt((s) => s.download);
  const start = useLocalStt((s) => s.start);
  const cancel = useLocalStt((s) => s.cancel);
  const remove = useLocalStt((s) => s.remove);
  const [confirm, setConfirm] = useState(false);
  const [confirmDownload, setConfirmDownload] = useState(false);
  const mine = download?.kind === kind && download.id === id;

  if (mine && download) {
    const pct = download.total ? Math.min(100, Math.floor((download.downloaded / download.total) * 100)) : null;
    const extracting = download.stage === "extract";
    return (
      <div className="flex items-center gap-2">
        {extracting && <span className="text-xs text-muted-foreground">{t("stt.local.extracting")}</span>}
        <Progress value={pct} aria-label={t("common.loading")} className="w-28" />
        <span className="w-10 text-xs text-muted-foreground tabular-nums">
          {pct !== null ? t("common.percent", { value: fa(pct) }) : extracting ? "…" : ""}
        </span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("common.cancel")} onClick={cancel}>
          <X />
        </Button>
      </div>
    );
  }
  if (installed) {
    return (
      <div className="flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              role="img"
              aria-label={t("stt.local.installedBadge")}
              className="grid size-6 shrink-0 place-items-center rounded-full bg-success text-background ring-2 ring-success/30"
            >
              <Check className="size-4" strokeWidth={3} />
            </span>
          </TooltipTrigger>
          <TooltipContent>{t("stt.local.installedBadge")}</TooltipContent>
        </Tooltip>
        <Button
          type="button"
          variant={confirm ? "destructive" : "outline"}
          size="sm"
          disabled={!!download}
          onClick={() => {
            if (!confirm) {
              setConfirm(true);
              window.setTimeout(() => setConfirm(false), 4000);
              return;
            }
            setConfirm(false);
            void remove(kind, id);
          }}
        >
          <Trash2 />
          {confirm ? t("stt.keys.confirmRemove") : t("stt.local.remove")}
        </Button>
      </div>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!!download}
      className={cn(confirmDownload && "border-warning/50 text-warning")}
      onClick={() => {
        if (warn && !confirmDownload) {
          setConfirmDownload(true);
          window.setTimeout(() => setConfirmDownload(false), 5000);
          return;
        }
        setConfirmDownload(false);
        void start(kind, id);
      }}
    >
      <Download />
      {confirmDownload ? t("stt.local.cuda.downloadAnyway") : t("stt.local.download")}
    </Button>
  );
}

/** Under the CUDA row: the card that was found, and why CUDA can't use it when it can't. */
function CudaNote({ problem, gpus }: { problem: CudaProblem | null; gpus: { name: string; memoryMb: number | null }[] }) {
  const { t } = useTranslation();
  if (problem?.kind === "noNvidia" || !gpus.length) return null;
  const gpu = gpus[0];
  const gpuText = gpu.memoryMb
    ? t("stt.local.cuda.gpu", { name: gpu.name, memory: formatSize(gpu.memoryMb * 1024 * 1024) })
    : gpu.name;
  return (
    <span className="mt-1 flex flex-col gap-1 text-xs leading-5">
      <span className="text-muted-foreground">
        <bdi dir="ltr">{gpuText}</bdi>
      </span>
      {problem && (
        <span className="flex items-start gap-2 text-warning">
          <AlertTriangle className="h-5 w-4 shrink-0" />
          <span>
            {problem.kind === "tooOld"
              ? t("stt.local.cuda.tooOld", { name: problem.gpu.name })
              : t("stt.local.cuda.missingLibs", { libs: problem.libs.join(" · ") })}
          </span>
        </span>
      )}
    </span>
  );
}

function LocalOptions() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const { catalog, error } = useLocalStt();
  const target = useApp((s) => s.setupTarget);
  const jump = target?.section === "models" || target?.section === "engines";
  const [expanded, setExpanded] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    if (jump) setExpanded(true);
  }, [jump]);

  if (error || (catalog && !catalog.supported)) return null;
  if (!catalog) return <p className="py-4 text-sm text-muted-foreground">{t("stt.local.loading")}</p>;

  const installedEngines = catalog.engines.filter((e) => e.installed);
  const hasCudaEngine = catalog.engines.some((e) => e.gpu === "cuda");
  const cuda = hasCudaEngine ? cudaProblem(catalog) : null;
  // An NVIDIA card that the CUDA build can't use: point to the Vulkan build instead.
  const suggestVulkan = !!cuda && cuda.kind !== "noNvidia";
  // TinyASR runs inside the app on the CPU, so the engine and processor choices don't apply to it.
  const usedModel = selectedLocalModel(catalog, stt);
  const noEngine = !!usedModel && !needsLocalEngine(usedModel);
  // Languages the model can be told to use; Cohere's and TinyASR's lists are short.
  const languageKnown = (code: string) =>
    usedModel?.family === "cohere"
      ? COHERE_LANGUAGES.includes(code)
      : usedModel?.family !== "tinyasr" || usedModel.languages.includes(code);

  return (
    <>
      <SettingsRow
        flush
        label={t("stt.local.useModel")}
        htmlFor="local-model"
        control={
          <>
            <Select
              value={usedModel?.id ?? ""}
              onValueChange={(v) => updateSttSettings({ localModel: v, localModelPinned: true })}
            >
              <SelectTrigger id="local-model" className="max-w-full min-w-56">
                <SelectValue placeholder={t("stt.local.nothingInstalled")} />
              </SelectTrigger>
              <SelectContent position="popper">
                {catalog.models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <bdi dir="ltr">{LOCAL_MODEL_LABELS[m.id] ?? m.id}</bdi>
                    {!m.installed && <Download className="size-4" aria-label={t("stt.local.download")} />}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <Collapsible
        open={jump || (expanded ?? (!usedModel?.installed || (!noEngine && !installedEngines.length)))}
        onOpenChange={setExpanded}
      >
        <CollapsibleTrigger asChild>
          <Button variant="ghost" className="group my-2 w-full justify-start">
            <Download />
            {t("stt.local.downloads")}
            <ChevronDown className="ms-auto group-aria-expanded:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="divide-y divide-border">
          <div className="flex flex-col gap-1 py-3">
            <h4 id="stt-engines" tabIndex={-1} className="text-sm font-medium">{t("stt.local.engines")}</h4>
            <p className="text-sm text-muted-foreground">
              {t("stt.local.enginesHint", { version: catalog.version })}
            </p>
            {catalog.engines.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  <bdi dir="ltr">{LOCAL_ENGINE_LABELS[e.id] ?? e.id}</bdi>
                  <span className="ms-2 text-xs text-muted-foreground">
                    {formatSize(e.installed && e.diskBytes ? e.diskBytes : e.sizeBytes)}
                  </span>
                  {e.gpu === "vulkan" && suggestVulkan && (
                    <span className="ms-2 inline-flex h-5 items-center rounded-md bg-primary/10 px-2 text-xs text-primary">
                      {t("stt.local.recommended")}
                    </span>
                  )}
                  {e.gpu === "cuda" && cuda?.kind === "noNvidia" && (
                    <span className="ms-2 text-xs text-muted-foreground">· {t("stt.local.noNvidia")}</span>
                  )}
                  {e.gpu === "cuda" && <CudaNote problem={cuda} gpus={catalog.cuda.gpus} />}
                </span>
                <DownloadButton kind="engine" id={e.id} installed={e.installed} warn={e.gpu === "cuda" && suggestVulkan} />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-1 py-3">
            <h4 id="stt-models" tabIndex={-1} className="text-sm font-medium">{t("stt.local.models")}</h4>
            <p className="text-sm text-muted-foreground">{t("stt.local.modelsHint")}</p>
            {catalog.models.map((m) => (
              <div
                key={m.id}
                id={stt.localModelPinned && usedModel?.id === m.id ? "stt-selected-model" : undefined}
                tabIndex={-1}
                className={cn("flex flex-wrap items-center gap-3 rounded-lg py-2", stt.localModelPinned && usedModel?.id === m.id && "bg-primary/5 px-2")}
              >
                <span className="min-w-0 flex-1 text-sm">
                  <bdi dir="ltr">{LOCAL_MODEL_LABELS[m.id] ?? m.id}</bdi>
                  {m.recommended && (
                    <span className="ms-2 inline-flex h-5 items-center rounded-md bg-primary/10 px-2 text-xs text-primary">
                      {t("stt.local.recommended")}
                    </span>
                  )}
                  <span className="ms-2 text-xs text-muted-foreground">
                    {formatSize(m.sizeBytes)} ·{" "}
                    {m.family === "cohere"
                      ? t("stt.local.cohereLanguages")
                      : m.family === "tinyasr"
                        ? t(`stt.local.tinyasr.${m.id}` as "stt.local.tinyasr.tinyasr-fa")
                        : m.languages.length === 1 && m.languages[0] === "fa"
                          ? t("stt.local.persianOnly")
                          : t("stt.local.whisperLanguages")}
                  </span>
                </span>
                <DownloadButton kind="model" id={m.id} installed={m.installed} />
              </div>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
      <SettingsRow
        flush
        label={t("stt.local.useEngine")}
        description={noEngine ? t("stt.local.tinyasr.noEngine") : t("stt.local.useEngineHint")}
        control={
          <>
            <Select
              value={installedEngines.some((e) => e.id === stt.localEngine) ? stt.localEngine : "__auto__"}
              onValueChange={(v) => updateSttSettings({ localEngine: v === "__auto__" ? "" : v })}
              disabled={noEngine || !installedEngines.length}
            >
              <SelectTrigger className="min-w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="__auto__">{t("stt.local.autoEngine")}</SelectItem>
                {installedEngines.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    <bdi dir="ltr">{LOCAL_ENGINE_LABELS[e.id] ?? e.id}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.local.device.label")}
        description={t("stt.local.device.hint")}
        control={
          <>
            <Select
              value={stt.localDevice}
              onValueChange={(v) => updateSttSettings({ localDevice: v as "auto" | "cpu" | "gpu" })}
              disabled={noEngine}
            >
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="auto">{t("stt.local.device.auto")}</SelectItem>
                <SelectItem value="gpu">{t("stt.local.device.gpu")}</SelectItem>
                <SelectItem value="cpu">{t("stt.local.device.cpu")}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.local.language.label")}
        description={usedModel?.family === "cohere" ? t("stt.local.language.cohereHint") : t("stt.local.language.hint")}
        control={
          <>
            <Select value={stt.localLanguage} onValueChange={(v) => updateSttSettings({ localLanguage: v })}>
              <SelectTrigger className="min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="auto">{t("stt.language.auto")}</SelectItem>
                {["fa", "ar", "en", "ur", "tr"].map((code) => (
                  <SelectItem
                    key={code}
                    value={code}
                    disabled={!languageKnown(code)}
                  >
                    {t(`stt.language.${code}` as "stt.language.fa")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      <SettingsRow
        flush
        label={t("stt.local.threads.label")}
        description={t("stt.local.threads.hint")}
        control={
          <>
            <Input
              type="number"
              min={0}
              max={64}
              value={stt.localThreads}
              onChange={(e) => updateSttSettings({ localThreads: Math.max(0, Math.min(64, Number(e.target.value) || 0)) })}
              className="w-24 text-center tabular-nums"
              dir="ltr"
            />
          </>
        }
      />
      <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
        <FolderOpen className="size-4 shrink-0" />
        <span>{t("stt.local.folder")}</span>
        <bdi dir="ltr" className="truncate font-mono select-text">
          {catalog.folder}
        </bdi>
      </div>
    </>
  );
}

const DEFAULT_DEVICE = "__default__";

function MinutesInput({ value, onChange, id }: { value: number; onChange: (v: number) => void; id: string }) {
  return (
    <Input
      id={id}
      type="number"
      min={0}
      max={600}
      value={value}
      onChange={(e) => onChange(Math.max(0, Math.min(600, Math.round(Number(e.target.value) || 0))))}
      className="w-24 text-center tabular-nums"
      dir="ltr"
    />
  );
}

/** Microphone, folder, sound clean-up and automatic stop. */
function RecordingOptions() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const [devices, setDevices] = useState<InputDevice[] | null>(null);
  const [defaultFolder, setDefaultFolder] = useState<string | null>(null);

  const loadDevices = useCallback(() => {
    if (!sttAvailable) return;
    listInputDevices()
      .then(setDevices)
      .catch((e) => {
        setDevices([]);
        toast.error(t("stt.record.devicesFailed"), { description: String(e) });
      });
  }, [t]);

  useEffect(() => {
    loadDevices();
    if (sttAvailable) defaultRecordingsFolder().then(setDefaultFolder).catch(() => setDefaultFolder(null));
  }, [loadDevices]);

  // What the folder holds, after letting go of what is past the kept period.
  const [usage, setUsage] = useState<RecordingsUsage | null>(null);
  useEffect(() => {
    if (!sttAvailable) return;
    let alive = true;
    cleanRecordings(stt.recordFolder, stt.recordKeepDays)
      .then((u) => alive && setUsage(u))
      .catch(() => alive && setUsage(null));
    return () => {
      alive = false;
    };
  }, [stt.recordFolder, stt.recordKeepDays]);

  const missing = !!stt.recordDevice && devices !== null && !devices.some((d) => d.name === stt.recordDevice);

  const chooseFolder = async () => {
    const dir = await pickDirectory();
    if (dir) updateSttSettings({ recordFolder: dir });
  };

  return (
    <>
      <Section title={t("stt.record.groups.input")}>
        <SettingsRow
          flush
          label={t("stt.record.device")}
          htmlFor="rec-device"
          description={missing ? t("stt.record.deviceMissing") : undefined}
          control={
            <>
              <Select
                value={stt.recordDevice || DEFAULT_DEVICE}
                onValueChange={(v) => updateSttSettings({ recordDevice: v === DEFAULT_DEVICE ? "" : v })}
                onOpenChange={(o) => o && loadDevices()}
              >
                <SelectTrigger id="rec-device" className="max-w-72 min-w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={DEFAULT_DEVICE}>{t("stt.record.defaultDevice")}</SelectItem>
                  {stt.recordDevice && !devices?.some((d) => d.name === stt.recordDevice) && (
                    <SelectItem value={stt.recordDevice}>
                      <bdi dir="auto">{stt.recordDevice}</bdi>
                    </SelectItem>
                  )}
                  {devices?.map((d) => (
                    <SelectItem key={d.name} value={d.name}>
                      <bdi dir="auto">{d.name}</bdi>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2 py-3 text-xs text-muted-foreground">
          <FolderOpen className="size-4 shrink-0" />
          <span>{t("stt.record.folder")}</span>
          <bdi dir="ltr" className="min-w-0 flex-1 truncate font-mono select-text">
            {stt.recordFolder || defaultFolder || "…"}
          </bdi>
          <Button type="button" variant="outline" size="sm" onClick={() => void chooseFolder()}>
            {t("stt.record.changeFolder")}
          </Button>
          {stt.recordFolder && (
            <Button type="button" variant="ghost" size="sm" onClick={() => updateSttSettings({ recordFolder: "" })}>
              {t("stt.record.defaultFolder")}
            </Button>
          )}
        </div>
        <SettingsRow
          flush
          label={t("stt.record.keep")}
          htmlFor="rec-keep"
          description={
            usage
              ? t("stt.record.keepUsage", { count: usage.count, n: fa(usage.count), size: formatSize(usage.bytes) })
              : t("stt.record.keepHint")
          }
          control={
            <>
              <Select
                value={String(stt.recordKeepDays)}
                onValueChange={(v) => updateSttSettings({ recordKeepDays: Number(v) })}
              >
                <SelectTrigger id="rec-keep" className="min-w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {RECORD_KEEP_DAYS.map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {t(`stt.record.keepDays.${d}` as "stt.record.keepDays.0")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />
      </Section>
      <SettingsDetails title={t("stt.record.groups.sound")}>
        <SettingsRow
          flush
          label={t("stt.record.denoise")}
          description={t("stt.record.denoiseHint")}
          htmlFor="rec-denoise"
          control={
            <>
              <Switch
                id="rec-denoise"
                checked={stt.recordDenoise}
                onCheckedChange={(v) => updateSttSettings({ recordDenoise: v })}
              />
            </>
          }
        />
        <SettingsRow
          flush
          label={t("stt.record.autoGain")}
          description={t("stt.record.autoGainHint")}
          htmlFor="rec-agc"
          control={
            <>
              <Switch
                id="rec-agc"
                checked={stt.recordAutoGain}
                onCheckedChange={(v) => updateSttSettings({ recordAutoGain: v })}
              />
            </>
          }
        />
      </SettingsDetails>
      <SettingsDetails title={t("stt.record.groups.autoStop")}>
        <SettingsRow
          flush
          label={t("stt.record.autoStopSilence")}
          description={t("stt.record.autoStopSilenceHint")}
          htmlFor="rec-silence"
          control={
            <>
              <MinutesInput
                id="rec-silence"
                value={stt.autoStopSilenceMin}
                onChange={(v) => updateSttSettings({ autoStopSilenceMin: v })}
              />
            </>
          }
        />
        <SettingsRow
          flush
          label={t("stt.record.autoStopMax")}
          description={t("stt.record.autoStopMaxHint")}
          htmlFor="rec-max"
          control={
            <>
              <MinutesInput
                id="rec-max"
                value={stt.autoStopMaxMin}
                onChange={(v) => updateSttSettings({ autoStopMaxMin: v })}
              />
            </>
          }
        />
      </SettingsDetails>
    </>
  );
}

function DesktopNotice() {
  const { t } = useTranslation();
  if (sttAvailable) return null;
  return (
    <Alert variant="info">
      <Info />
      <AlertDescription>{t("stt.desktopOnly")}</AlertDescription>
    </Alert>
  );
}

export function RecordingTab() {
  const { t } = useTranslation();
  return (
    <div className="@container flex flex-col gap-4">
      <PageHeader title={t("settings.tabs.record.label")} hint={t("settings.tabs.record.hint")} />
      <DesktopNotice />
      <RecordingOptions />
    </div>
  );
}

const KEY_URLS = {
  gemini: "https://aistudio.google.com/apikey",
  groq: "https://console.groq.com/keys",
  cohere: "https://dashboard.cohere.com/api-keys",
};

function ProviderOptions({ provider, keys, reload }: {
  provider: SttEngine;
  keys: KeyList;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const setSettingsTab = useApp((s) => s.setSettingsTab);
  const live = useApp((s) => geminiModel(s.settings.stt.geminiModel)?.api === "live");

  if (provider === "agy") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-40 flex-1 text-sm text-muted-foreground">{t("stt.picker.about.agy")}</p>
        <Button size="sm" variant="outline" onClick={() => setSettingsTab("model")}>{t("settings.panels.model")}</Button>
        <Button size="sm" variant="outline" onClick={() => setSettingsTab("agy")}>{t("settings.panels.agy")}</Button>
      </div>
    );
  }
  if (provider === "local") {
    if (!sttAvailable) return <p className="text-sm text-muted-foreground">{t("stt.picker.about.local")}</p>;
    return (
      <Section title={t("stt.local.title")} hint={t("stt.local.hint")}>
        <LocalOptions />
      </Section>
    );
  }

  return (
    <>
      <div className="panel divide-y divide-border px-card">
        {provider === "gemini" && <GeminiModels keyCount={keys.gemini.length} />}
        {provider === "groq" && <GroqOptions />}
        {provider === "cohere" && <CohereOptions />}
      </div>
      {provider === "gemini" && live && (
        <Section title={t("stt.gemini.live.title")}>
          <GeminiLiveOptions />
        </Section>
      )}
      <Section title={t(`stt.${provider}.title`)} hint={t(`stt.${provider}.hint`)}>
        <KeysCard provider={provider} keys={keys[provider]} reload={reload} dashboardUrl={KEY_URLS[provider]} />
        {provider !== "groq" && (
          <p className="py-3 text-xs text-muted-foreground">
            {provider === "gemini" ? t("stt.gemini.freeTierNote") : t("stt.cohere.trialNote")}
          </p>
        )}
      </Section>
      {provider === "gemini" && (
        <SettingsDetails title={t("stt.gemini.promptTitle")}>
          <GeminiPrompt />
        </SettingsDetails>
      )}
    </>
  );
}

export function SttTab() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const { keys, missing } = useSttSetup();
  const target = useApp((s) => s.setupTarget);
  // Opening a provider for setup must not change the default or carry over another provider's key draft.
  const [expanded, setExpanded] = useState<SttEngine | null>(target?.provider ?? stt.engine);
  const catalog = useLocalStt((s) => s.catalog);
  const local = catalog && selectedLocalModel(catalog, stt);
  const issue = expanded && missing[expanded];

  // Focus after the page's heading and scroll reset, including when the catalog arrives late.
  useEffect(() => {
    if (!target) return;
    if (target.provider !== expanded) {
      setExpanded(target.provider);
      return;
    }
    const { section } = target;
    if ((section === "models" || section === "engines") && sttAvailable && !catalog && !issue) return;
    const frame = requestAnimationFrame(() => {
      const id = section === "providers" ? "provider-" + stt.engine
        : section === "keys" ? "stt-key"
        : section === "options" && expanded === "gemini" ? "gemini-model"
        : section === "models" && document.getElementById("stt-selected-model") ? "stt-selected-model"
        : "stt-" + section;
      const el = document.getElementById(id) ?? document.getElementById("stt-options");
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center" });
      useApp.setState({ setupTarget: null });
    });
    return () => cancelAnimationFrame(frame);
  }, [target, expanded, catalog, issue, stt.engine]);
  const modelNames = {
    gemini: geminiModel(stt.geminiModel)?.label,
    groq: GROQ_MODELS.find((m) => m.id === stt.groqModel)?.label,
    cohere: COHERE_MODELS.find((m) => m.id === stt.cohereModel)?.label,
    local: local ? LOCAL_MODEL_LABELS[local.id] ?? local.id : t("stt.local.downloads"),
    agy: undefined,
  };

  return (
    <div className="@container flex flex-col gap-3">
      <div>
        <h2 id="stt-provider" className="text-sm font-medium">{t("stt.engine.label")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("stt.engine.hint")}</p>
      </div>
      <RadioGroup
        aria-labelledby="stt-provider"
        className="panel gap-0 divide-y divide-border"
        value={stt.engine}
        onValueChange={(value) => {
          const engine = value as SttEngine;
          updateSttSettings({ engine });
          setExpanded(engine);
        }}
      >
        {STT_ENGINES.map((provider) => {
          const active = stt.engine === provider;
          const Icon = ENGINE_ICON[provider];
          const count = provider === "local" || provider === "agy" ? 0 : keys?.[provider].length ?? 0;
          const name = t(`stt.picker.title.${provider}`);
          return (
            <div key={provider} className={cn("flex items-center gap-3 px-4 py-2", active && "bg-primary/5")}>
              <RadioGroupItem id={`provider-${provider}`} value={provider} aria-label={name} />
              <label htmlFor={`provider-${provider}`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                <span className="text-sm font-medium">{name}</span>
                {active && <span className="sr-only shrink-0 text-xs text-primary @md:not-sr-only">{t("stt.engine.inUse")}</span>}
              </label>
              {count > 0 && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <KeyRound className="size-3" />{fa(count)}
                </span>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="group min-w-0 max-w-1/2 justify-end px-2 text-muted-foreground aria-expanded:text-foreground"
                aria-label={t("stt.configure", { name })}
                aria-expanded={expanded === provider}
                aria-controls="provider-options"
                onClick={() => setExpanded(expanded === provider ? null : provider)}
              >
                <bdi dir="auto" className="truncate text-xs">{modelNames[provider] ?? t("stt.options")}</bdi>
                <ChevronDown className="transition-transform group-aria-expanded:rotate-180" />
              </Button>
            </div>
          );
        })}
      </RadioGroup>
      <div id="provider-options" hidden={!expanded}>
        {expanded && (
          <section className="flex flex-col gap-3">
            <h2 id="stt-options" tabIndex={-1} className="text-sm font-semibold">
              {t("stt.configure", { name: t(`stt.picker.title.${expanded}`) })}
            </h2>
            {expanded === "agy" && <AgyNotice inSettings />}
            {issue && <SttNotice provider={expanded} issue={issue} />}
            <ProviderOptions key={expanded} provider={expanded} keys={keys ?? EMPTY_KEYS} reload={reloadKeys} />
          </section>
        )}
      </div>
      <DesktopNotice />
    </div>
  );
}
