import { ChevronDown, Copy, Eye, Plus, RotateCcw, Save, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { setLeaveGuard } from "@/lib/leaveGuard";
import { NONE, PageHeader } from "@/components/settings/shared";
import { TASK_ICON_LIST, TaskIcon } from "@/components/TaskIcon";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { EFFORT_LIST, effortLabelFa } from "@/lib/models";
import { useApp } from "@/lib/store";
import {
  DEFAULT_TASKS,
  LANGUAGE_CODE_BY_VALUE,
  LANGUAGES,
  TEMPLATE_VARIABLES,
  TRANSCRIBE_STYLES,
  buildPrompt,
  newCustomTask,
  taskText,
  type TaskPreset,
  type TranscribeStyle,
  usesBookishSkill,
} from "@/lib/tasks";
import { cn } from "@/lib/utils";

const VAR_LABEL_KEYS: Record<
  string,
  `settings.prompts.variables.${"text" | "file" | "file_name" | "language" | "translation_rules" | "transcribe_rules" | "date" | "skill_dir"}`
> = {
  text: "settings.prompts.variables.text",
  file: "settings.prompts.variables.file",
  file_name: "settings.prompts.variables.file_name",
  language: "settings.prompts.variables.language",
  translation_rules: "settings.prompts.variables.translation_rules",
  transcribe_rules: "settings.prompts.variables.transcribe_rules",
  date: "settings.prompts.variables.date",
  skill_dir: "settings.prompts.variables.skill_dir",
};

function tasksEqual(a: TaskPreset, b: TaskPreset): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.icon === b.icon &&
    a.input === b.input &&
    a.prompt === b.prompt &&
    !!a.useLanguage === !!b.useLanguage &&
    (a.defaultLanguage ?? "") === (b.defaultLanguage ?? "") &&
    (a.transcribeStyle ?? "tidy") === (b.transcribeStyle ?? "tidy") &&
    !!a.autoCorrect === !!b.autoCorrect &&
    !!a.showDiff === !!b.showDiff &&
    (a.model ?? "") === (b.model ?? "") &&
    (a.effort ?? "") === (b.effort ?? "")
  );
}

export function PromptsTab() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const preamble = useApp((s) => s.settings.preamble);
  const editingTaskId = useApp((s) => s.editingTaskId);
  const setApp = useApp((s) => s.set);
  const upsertTask = useApp((s) => s.upsertTask);
  const deleteTask = useApp((s) => s.deleteTask);
  const resetTask = useApp((s) => s.resetTask);
  const models = useAgyStatus((s) => s.models);
  const skillsDir = useAgyStatus((s) => s.skillsDir);

  const [selectedId, setSelectedId] = useState<string>(() =>
    editingTaskId && tasks.some((t) => t.id === editingTaskId) ? editingTaskId : (tasks[0]?.id ?? ""),
  );

  useEffect(() => {
    if (editingTaskId && tasks.some((t) => t.id === editingTaskId)) {
      setSelectedId(editingTaskId);
      setApp({ editingTaskId: null });
    }
  }, [editingTaskId, tasks, setApp]);

  const selected = tasks.find((t) => t.id === selectedId) ?? tasks[0];

  const [form, setForm] = useState<TaskPreset | null>(selected ?? null);
  const [preview, setPreview] = useState(false);
  const [iconPopoverOpen, setIconPopoverOpen] = useState(false);
  const [modelSectionOpen, setModelSectionOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setForm(selected ? { ...selected } : null);
    setPreview(false);
    setIconPopoverOpen(false);
    setModelSectionOpen(false);
  }, [selected]);

  const patchForm = (patch: Partial<TaskPreset>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const dirty = !!form && !!selected && !tasksEqual(form, selected);

  // While there are unsaved edits, leaving them (another task, another section, closing Settings,
  // a new or other chat) waits for the user to save or discard them first.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!dirty) return;
    return setLeaveGuard((proceed) => {
      setPendingLeave(() => proceed);
      return true;
    });
  }, [dirty]);
  const guarded = (action: () => void) => {
    if (dirty) setPendingLeave(() => action);
    else action();
  };
  const builtInDef = form ? DEFAULT_TASKS.find((d) => d.id === form.id) : undefined;

  const insertVar = (key: string) => {
    if (!form) return;
    const token = `{{${key}}}`;
    if (preview) {
      setPreview(false);
      patchForm({
        prompt: `${form.prompt}${form.prompt.endsWith(" ") || form.prompt.endsWith("\n") || !form.prompt ? "" : " "}${token}`,
      });
      return;
    }
    const el = promptRef.current;
    if (!el) {
      patchForm({ prompt: form.prompt + token });
      return;
    }
    const start = el.selectionStart ?? form.prompt.length;
    const end = el.selectionEnd ?? start;
    const next = form.prompt.slice(0, start) + token + form.prompt.slice(end);
    patchForm({ prompt: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleCreateTask = () => guarded(createTask);
  const createTask = () => {
    const created = newCustomTask();
    upsertTask(created);
    setSelectedId(created.id);
    setForm({ ...created });
    setPreview(false);
    toast.success(t("settings.prompts.toasts.created"));
  };

  /** Saves the form; returns false when a required field is empty. */
  const handleSaveTask = (): boolean => {
    if (!form) return false;
    const name = form.name.trim();
    if (!name) {
      toast.error(t("settings.prompts.toasts.nameRequired"));
      return false;
    }
    if (!form.prompt.trim()) {
      toast.error(t("settings.prompts.toasts.promptRequired"));
      return false;
    }
    upsertTask({ ...form, name });
    toast.success(t("settings.prompts.toasts.saved"));
    return true;
  };

  const leave = (keep: boolean) => {
    const proceed = pendingLeave;
    if (keep) {
      // A failed save keeps the dialog open; the toast says which field is missing.
      if (!handleSaveTask()) throw new Error("save failed");
    } else if (selected) {
      setForm({ ...selected });
    }
    setPendingLeave(null);
    proceed?.();
  };

  const handleDuplicate = () => {
    if (!form) return;
    const copy: TaskPreset = {
      ...form,
      id: `custom-${Date.now().toString(36)}`,
      name: t("settings.prompts.copyName", { name: taskText(form, "name").trim() || t("settings.prompts.taskFallback") }),
      builtin: false,
    };
    upsertTask(copy);
    setSelectedId(copy.id);
    toast.success(t("settings.prompts.toasts.duplicated"));
  };

  const handleResetOne = () => {
    if (!form || !builtInDef) return;
    resetTask(form.id);
    setForm({ ...builtInDef });
    toast.success(t("settings.prompts.toasts.reset"));
  };

  const handleDelete = () => {
    if (!form) return;
    const remaining = tasks.filter((item) => item.id !== form.id);
    deleteTask(form.id);
    setSelectedId(remaining[0]?.id ?? "");
    setConfirmDeleteOpen(false);
    toast.success(t("settings.prompts.toasts.deleted"));
  };

  const samplePrompt = form
    ? buildPrompt(preamble, form.prompt, {
        text: t("settings.prompts.sampleInput"),
        file: "/home/user/voice/sample.m4a",
        language: form.defaultLanguage || LANGUAGES[0],
        transcribeStyle: form.transcribeStyle,
        skillDir: usesBookishSkill(form) ? (skillsDir ?? "~/.agents/skills/bookish-correction") : undefined,
      })
    : "";

  const chosenModelLabel = form?.model
    ? (models.find((m) => m.slug === form.model)?.label ?? form.model)
    : "";
  const chosenEffortLabel = form?.effort ? effortLabelFa(form.effort) : "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-4">
          <PageHeader title={t("settings.prompts.title")} hint={t("settings.prompts.hint")} />

          {/* Task selector chips + new custom task */}
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("settings.prompts.listAria")}>
            {tasks.map((item) => {
              const isSelected = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => !isSelected && guarded(() => setSelectedId(item.id))}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-2 py-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground",
                  )}
                >
                  <TaskIcon icon={item.icon} id={item.id} className="size-4" />
                  <span>{taskText(item, "name")}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={handleCreateTask}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-primary/50 bg-primary/10 px-2 py-2 text-xs font-medium text-primary transition-colors outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-4" />
              <span>{t("settings.prompts.newTask")}</span>
            </button>
          </div>

          {form && (
            <div className="flex flex-col gap-4">
              {/* a. Prompt text (most important — comes first) */}
              <section className="panel flex flex-col gap-3 p-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Label htmlFor="task-prompt" className="text-sm font-semibold">
                      {t("settings.prompts.promptCard.label")}
                    </Label>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("settings.prompts.promptCard.hint", {
                        name: taskText(form, "name") || t("settings.prompts.unnamed"),
                      })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPreview((p) => !p)}
                  >
                    <Eye data-icon="inline-start" />
                    {preview
                      ? t("settings.prompts.promptCard.editPrompt")
                      : t("settings.prompts.promptCard.finalPreview")}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-xs text-muted-foreground">
                    {t("settings.prompts.promptCard.variablesLabel")}
                  </span>
                  {TEMPLATE_VARIABLES.map((v) => {
                    const labelKey = VAR_LABEL_KEYS[v.key];
                    const varLabel = labelKey ? t(labelKey) : v.label;
                    return (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => insertVar(v.key)}
                        title={t("settings.prompts.promptCard.insertVariableTitle", { label: varLabel })}
                        className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs transition-colors hover:bg-primary/20 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="text-muted-foreground">{varLabel}</span>
                        <code dir="ltr" className="font-mono text-primary bidi-isolate">
                          {`{{${v.key}}}`}
                        </code>
                      </button>
                    );
                  })}
                </div>

                {preview ? (
                  <pre
                    dir="auto"
                    className="max-h-72 min-h-40 overflow-y-auto rounded-lg border border-border bg-background p-3 font-sans text-xs leading-6 whitespace-pre-wrap"
                  >
                    {samplePrompt}
                  </pre>
                ) : (
                  <textarea
                    id="task-prompt"
                    ref={promptRef}
                    value={form.prompt}
                    onChange={(e) => patchForm({ prompt: e.target.value })}
                    dir="auto"
                    rows={7}
                    className="min-h-40 w-full resize-y rounded-lg border border-input bg-background p-3 text-xs leading-6 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
                  />
                )}
              </section>

              {/* b. Details (name, short description, compact icon popover) */}
              <section className="panel flex flex-col gap-3 p-card">
                <div>
                  <h3 className="text-sm font-semibold">{t("settings.prompts.details.title")}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("settings.prompts.details.hint")}
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="shrink-0 space-y-2">
                    <Label htmlFor="task-icon-trigger" className="text-xs">
                      {t("settings.prompts.details.iconLabel")}
                    </Label>
                    <Popover open={iconPopoverOpen} onOpenChange={setIconPopoverOpen}>
                      <PopoverTrigger asChild>
                        <button
                          id="task-icon-trigger"
                          type="button"
                          aria-label={t("settings.prompts.details.iconTriggerAria")}
                          className="inline-flex h-8 items-center gap-2 rounded-lg border border-input bg-background px-2 text-foreground transition-colors outline-none hover:border-ring hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
                        >
                          <TaskIcon icon={form.icon} id={form.id} className="size-4 text-primary" />
                          <ChevronDown className="size-4 text-muted-foreground" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-64 p-3">
                        <div className="text-xs font-medium text-muted-foreground">
                          {t("settings.prompts.details.iconPickerTitle")}
                        </div>
                        <div className="grid grid-cols-6 gap-2">
                          {TASK_ICON_LIST.map((iconName) => {
                            const active = form.icon === iconName;
                            return (
                              <button
                                key={iconName}
                                type="button"
                                aria-label={iconName}
                                aria-pressed={active}
                                onClick={() => {
                                  patchForm({ icon: iconName });
                                  setIconPopoverOpen(false);
                                }}
                                className={cn(
                                  "grid size-8 place-items-center rounded-lg border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                                )}
                              >
                                <TaskIcon icon={iconName} className="size-4" />
                              </button>
                            );
                          })}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <Label htmlFor="task-name" className="text-xs">
                      {t("settings.prompts.details.nameLabel")}
                    </Label>
                    <Input
                      id="task-name"
                      value={taskText(form, "name")}
                      onChange={(e) => patchForm({ name: e.target.value })}
                      dir="auto"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <Label htmlFor="task-description" className="text-xs">
                      {t("settings.prompts.details.descriptionLabel")}
                    </Label>
                    <Input
                      id="task-description"
                      value={taskText(form, "description")}
                      onChange={(e) => patchForm({ description: e.target.value })}
                      dir="auto"
                    />
                  </div>
                </div>
              </section>

              {/* c. Behavior (input type, target language, Diff toggle) */}
              <section className="panel flex flex-col gap-3 p-card">
                <div>
                  <h3 className="text-sm font-semibold">{t("settings.prompts.behavior.title")}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("settings.prompts.behavior.hint")}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                  <div>
                    <div className="text-xs font-medium">{t("settings.prompts.behavior.inputTypeLabel")}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {t("settings.prompts.behavior.inputTypeHint")}
                    </div>
                  </div>
                  <div
                    className="inline-grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-0.5"
                    role="radiogroup"
                    aria-label={t("settings.prompts.behavior.inputTypeLabel")}
                  >
                    {(
                      [
                        { id: "text", label: t("settings.prompts.behavior.inputText") },
                        { id: "audio", label: t("settings.prompts.behavior.inputAudio") },
                      ] as const
                    ).map((opt) => {
                      const active = form.input === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => patchForm({ input: opt.id })}
                          className={cn(
                            "rounded-lg px-3 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{t("settings.prompts.behavior.targetLanguageTitle")}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.prompts.behavior.variablePrefix")}{" "}
                        <code dir="ltr" className="font-mono text-primary bidi-isolate">
                          {"{{language}}"}
                        </code>
                      </div>
                    </div>
                    <Switch
                      checked={!!form.useLanguage}
                      onCheckedChange={(v) =>
                        patchForm({
                          useLanguage: v,
                          ...(v && !form.defaultLanguage ? { defaultLanguage: LANGUAGES[0] } : {}),
                        })
                      }
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{t("settings.prompts.behavior.showDiffTitle")}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {t("settings.prompts.behavior.showDiffHint")}
                      </div>
                    </div>
                    <Switch checked={!!form.showDiff} onCheckedChange={(v) => patchForm({ showDiff: v })} />
                  </label>
                </div>

                {form.input === "audio" && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <Label htmlFor="task-transcribe-style" className="text-xs">
                          {t("settings.prompts.behavior.transcribeStyleLabel")}
                        </Label>
                        <div className="mt-0.5 text-xs leading-4 text-muted-foreground">
                          {t(`settings.prompts.behavior.transcribeStyles.${form.transcribeStyle ?? "tidy"}.hint`)}
                        </div>
                      </div>
                      <Select
                        value={form.transcribeStyle ?? "tidy"}
                        onValueChange={(v) => patchForm({ transcribeStyle: v as TranscribeStyle })}
                      >
                        <SelectTrigger id="task-transcribe-style" className="w-44">
                          <SelectValue>
                            {t(`settings.prompts.behavior.transcribeStyles.${form.transcribeStyle ?? "tidy"}.label`)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent position="popper" className="max-w-80">
                          {TRANSCRIBE_STYLES.map((style) => (
                            <SelectItem key={style} value={style} className="items-start py-2">
                              <div className="flex flex-col gap-0.5 text-start">
                                <span className="font-medium">
                                  {t(`settings.prompts.behavior.transcribeStyles.${style}.label`)}
                                </span>
                                <span className="text-xs leading-4 whitespace-normal text-muted-foreground">
                                  {t(`settings.prompts.behavior.transcribeStyles.${style}.hint`)}
                                </span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium">{t("settings.prompts.behavior.autoCorrectTitle")}</div>
                        <div className="mt-0.5 text-xs leading-4 text-muted-foreground">
                          {t("settings.prompts.behavior.autoCorrectHint")}
                        </div>
                      </div>
                      <Switch
                        checked={!!form.autoCorrect}
                        onCheckedChange={(v) => patchForm({ autoCorrect: v })}
                      />
                    </label>
                  </>
                )}

                {form.useLanguage && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                    <Label htmlFor="task-default-language" className="text-xs">
                      {t("settings.prompts.behavior.defaultLanguageLabel")}
                    </Label>
                    <Select
                      value={form.defaultLanguage || LANGUAGES[0]}
                      onValueChange={(v) => patchForm({ defaultLanguage: v })}
                    >
                      <SelectTrigger id="task-default-language" className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {LANGUAGES.map((l) => {
                          const code = LANGUAGE_CODE_BY_VALUE[l];
                          return (
                            <SelectItem key={l} value={l}>
                              {code ? t(`languages.${code}`) : l}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </section>

              {/* d. Task model override (collapsible, collapsed by default) */}
              <Collapsible open={modelSectionOpen} onOpenChange={setModelSectionOpen} asChild>
                <section className="panel overflow-hidden">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 p-4 text-start transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{t("settings.prompts.modelOverride.title")}</div>
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {!chosenModelLabel && !chosenEffortLabel ? (
                            t("settings.prompts.modelOverride.sameAsMain")
                          ) : (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              {chosenModelLabel ? (
                                <bdi dir="ltr" className="font-medium text-foreground">
                                  {chosenModelLabel}
                                </bdi>
                              ) : (
                                <span>{t("settings.prompts.modelOverride.mainSettingsModel")}</span>
                              )}
                              {chosenEffortLabel && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {t("settings.prompts.modelOverride.effortSummary", { effort: chosenEffortLabel })}
                                  </span>
                                </>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                          modelSectionOpen && "rotate-180",
                        )}
                      />
                    </button>
                  </CollapsibleTrigger>

                  <CollapsibleContent>
                    <div className="flex flex-col gap-3 border-t border-border p-4 pt-4">
                      <p className="text-xs leading-5 text-muted-foreground">
                        {t("settings.prompts.modelOverride.hint")}
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="task-model" className="text-xs">
                            {t("settings.prompts.modelOverride.modelLabel")}
                          </Label>
                          <Select
                            value={form.model || NONE}
                            onValueChange={(v) => patchForm({ model: v === NONE ? "" : v })}
                          >
                            <SelectTrigger id="task-model" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper">
                              <SelectItem value={NONE}>{t("settings.prompts.modelOverride.sameAsMain")}</SelectItem>
                              {form.model && !models.some((m) => m.slug === form.model) && (
                                <SelectItem value={form.model}>
                                  <bdi dir="ltr">{form.model}</bdi>
                                </SelectItem>
                              )}
                              {models.map((m) => (
                                <SelectItem key={m.slug} value={m.slug}>
                                  <bdi dir="ltr">{m.label}</bdi>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="task-effort" className="text-xs">
                            {t("settings.prompts.modelOverride.effortLabel")}
                          </Label>
                          <Select
                            value={form.effort || NONE}
                            onValueChange={(v) => patchForm({ effort: v === NONE ? "" : v })}
                          >
                            <SelectTrigger id="task-effort" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper">
                              <SelectItem value={NONE}>{t("settings.prompts.modelOverride.sameAsMain")}</SelectItem>
                              {EFFORT_LIST.map((e) => {
                                const label = e.fa;
                                return (
                                  <SelectItem key={e.key} value={e.key}>
                                    <span>{label}</span>
                                    {label !== e.en && (
                                      <bdi dir="ltr" className="text-xs text-muted-foreground">
                                        {e.en}
                                      </bdi>
                                    )}
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  </CollapsibleContent>
                </section>
              </Collapsible>
            </div>
          )}
        </div>
      </div>

      {/* Sticky footer bar */}
      {form && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-sidebar px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!dirty || !form.name.trim() || !form.prompt.trim()}
              onClick={handleSaveTask}
            >
              <Save data-icon="inline-start" />
              {t("settings.prompts.actions.save")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleDuplicate}>
              <Copy data-icon="inline-start" />
              {t("settings.prompts.actions.duplicate")}
            </Button>
          </div>

          <div>
            {builtInDef ? (
              <Button type="button" size="sm" variant="outline" onClick={handleResetOne}>
                <RotateCcw data-icon="inline-start" />
                {t("settings.prompts.actions.resetDefault")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 data-icon="inline-start" />
                {t("settings.prompts.actions.delete")}
              </Button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        icon={<Trash2 />}
        tone="destructive"
        title={t("settings.prompts.deleteDialog.title", { name: form ? taskText(form, "name") : "" })}
        description={t("settings.prompts.deleteDialog.description")}
        confirmLabel={t("settings.prompts.deleteDialog.confirm")}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={pendingLeave !== null}
        onOpenChange={(open) => !open && setPendingLeave(null)}
        icon={<TriangleAlert />}
        tone="destructive"
        title={t("settings.prompts.discardDialog.title")}
        description={t("settings.prompts.discardDialog.description", {
          name: form ? taskText(form, "name").trim() || t("settings.prompts.taskFallback") : "",
        })}
        confirmLabel={t("settings.prompts.discardDialog.discard")}
        onConfirm={() => leave(false)}
        secondaryAction={{ label: t("settings.prompts.discardDialog.save"), onSelect: () => leave(true) }}
      />
    </div>
  );
}
