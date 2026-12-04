import i18n from "@/i18n";
import type { ModelInfo } from "./agy";
import type { Settings } from "./store";
import { FOLLOW_UP_TASK, type TaskPreset } from "./tasks";

export type EffortKey = "low" | "medium" | "high" | "xhigh" | "max";

export interface EffortMeta {
  key: EffortKey;
  fa: string;
  en: string;
  hint: string;
  rank: number;
}

const EFFORT_SPECS: { key: EffortKey; en: string; rank: number }[] = [
  { key: "low", en: "Low", rank: 1 },
  { key: "medium", en: "Medium", rank: 2 },
  { key: "high", en: "High", rank: 3 },
  { key: "xhigh", en: "Extra High", rank: 4 },
  { key: "max", en: "Max", rank: 5 },
];

export const EFFORT_LIST: EffortMeta[] = EFFORT_SPECS.map((spec) => ({
  key: spec.key,
  en: spec.en,
  rank: spec.rank,
  get fa() {
    return i18n.t(`models.effort.${spec.key}.label`);
  },
  get hint() {
    return i18n.t(`models.effort.${spec.key}.hint`);
  },
}));

const EFFORT_BY_KEY = new Map<string, EffortMeta>(EFFORT_LIST.map((e) => [e.key, e]));

export function normalizeEffort(raw?: string | null): EffortKey | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (s === "low") return "low";
  if (s === "medium" || s === "med") return "medium";
  if (s === "high") return "high";
  if (s === "xhigh" || s === "extra-high" || s === "extrahigh") return "xhigh";
  if (s === "max") return "max";
  return null;
}

export function effortMeta(raw?: string | null): EffortMeta | undefined {
  const k = normalizeEffort(raw);
  return k ? EFFORT_BY_KEY.get(k) : undefined;
}

export function effortLabelFa(raw?: string | null): string {
  if (!raw) return "";
  return effortMeta(raw)?.fa ?? raw;
}

export interface ModelVariant {
  /** Exact agy --model slug to pass on the CLI. */
  slug: string;
  /** Optional explicit --effort to pass (only used when slug does NOT embed effort). */
  cliEffort?: EffortKey;
  /** Normalized effort level if this variant represents a thinking effort. */
  effortKey?: EffortKey;
  /** Persian display label for this variant/effort (e.g. "متوسط"). */
  labelFa: string;
  /** Secondary English/original label (e.g. "Medium" or "Neon"). */
  labelEn: string;
  /** Sort rank (1..5 for effort levels, 100+ for named variants). */
  rank: number;
  /** Original full label from `agy models`. */
  rawLabel: string;
}

export interface ModelFamily {
  id: string;
  name: string;
  variants: ModelVariant[];
  /** True when the submenu represents thinking effort levels; false for named variants like Orchestrator. */
  isEffortGroup: boolean;
  /** True when variants correspond to distinct agy slugs (e.g. gemini-4-neon-high). */
  embeddedEffort: boolean;
  /** True if this looks like a router/orchestrator rather than a direct model. */
  isOrchestrator: boolean;
}

function parseModelEntry(m: ModelInfo): {
  familyName: string;
  familyId: string;
  effortKey?: EffortKey;
  variantLabel?: string;
} {
  const label = (m.label || m.slug).trim();
  const slug = m.slug.trim();

  // 1. Check parenthesized suffix in label, e.g. "Gemini 4 Neon (XHigh)" or "Orchestrator (Neon)"
  const paren = label.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (paren) {
    const baseName = paren[1].trim();
    const inside = paren[2].trim();
    const effort = normalizeEffort(inside);
    const slugBase = slug.replace(/-(low|medium|high|xhigh|extra-high|max)$/i, "");
    const familyId = baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || slugBase.toLowerCase();
    return {
      familyName: baseName,
      familyId,
      effortKey: effort ?? undefined,
      variantLabel: effort ? undefined : inside,
    };
  }

  // 2. Check effort suffix in slug, e.g. "gemini-4-neon-high" without parens
  const slugEffort = slug.match(/^(.+?)-(low|medium|high|xhigh|extra-high|max)$/i);
  if (slugEffort) {
    const effort = normalizeEffort(slugEffort[2]);
    if (effort) {
      const cleanName = label.replace(/\s+(low|medium|high|xhigh|extra\s+high|max)$/i, "").trim();
      const familyId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || slugEffort[1].toLowerCase();
      return { familyName: cleanName || slugEffort[1], familyId, effortKey: effort };
    }
  }

  return {
    familyName: label,
    familyId: label.toLowerCase().replace(/[^a-z0-9]+/g, "-") || slug.toLowerCase(),
  };
}

/**
 * Groups flat `agy models` entries into clean model families with cascading
 * thinking-effort (or named) sub-options.
 */
export function groupModels(models: ModelInfo[]): ModelFamily[] {
  const order: string[] = [];
  const map = new Map<string, ModelFamily>();

  for (const m of models) {
    const parsed = parseModelEntry(m);
    let fam = map.get(parsed.familyId);
    if (!fam) {
      fam = {
        id: parsed.familyId,
        name: parsed.familyName,
        variants: [],
        isEffortGroup: !!parsed.effortKey,
        embeddedEffort: !!parsed.effortKey,
        isOrchestrator: /orchestrator/i.test(parsed.familyName) || /orchestrator/i.test(m.slug),
      };
      map.set(parsed.familyId, fam);
      order.push(parsed.familyId);
    }

    if (parsed.effortKey) {
      const meta = EFFORT_BY_KEY.get(parsed.effortKey)!;
      fam.isEffortGroup = true;
      fam.embeddedEffort = true;
      if (!fam.variants.some((v) => v.slug === m.slug)) {
        fam.variants.push({
          slug: m.slug,
          effortKey: parsed.effortKey,
          labelFa: meta.fa,
          labelEn: meta.en,
          rank: meta.rank,
          rawLabel: m.label || m.slug,
        });
      }
    } else if (parsed.variantLabel) {
      if (!fam.variants.some((v) => v.slug === m.slug)) {
        fam.variants.push({
          slug: m.slug,
          labelFa: parsed.variantLabel,
          labelEn: parsed.variantLabel,
          rank: 100 + fam.variants.length,
          rawLabel: m.label || m.slug,
        });
      }
    } else {
      if (!fam.variants.some((v) => v.slug === m.slug)) {
        fam.variants.push({
          slug: m.slug,
          labelFa: i18n.t("common.default"),
          labelEn: "Default",
          rank: 50,
          rawLabel: m.label || m.slug,
        });
      }
    }
  }

  return order.map((id) => {
    const fam = map.get(id)!;
    // Sort effort variants Low -> Medium -> High -> Extra High -> Max
    if (fam.isEffortGroup) {
      fam.variants.sort((a, b) => a.rank - b.rank);
    } else if (fam.variants.length === 1 && !fam.isOrchestrator && fam.variants[0].rank === 50) {
      // Bare model slug with no embedded effort variants: offer --effort submenu options!
      const baseSlug = fam.variants[0].slug;
      const baseLabel = fam.variants[0].rawLabel;
      fam.isEffortGroup = true;
      fam.embeddedEffort = false;
      fam.variants = EFFORT_LIST.slice(0, 3).map((e) => ({
        slug: baseSlug,
        cliEffort: e.key,
        effortKey: e.key,
        labelFa: e.fa,
        labelEn: e.en,
        rank: e.rank,
        rawLabel: baseLabel,
      }));
    }
    return fam;
  });
}

// ---------------------------------------------------------------------------
// Smart per-task auto-selection (adapts to available models on paid vs free)
// ---------------------------------------------------------------------------

export interface TaskModelProfile {
  /** Ordered substrings matched against family id/name (strongest/best fit first). */
  familyPriority: string[];
  /** Ordered effort preference (picks first available in chosen family). */
  effortPriority: EffortKey[];
  /** Friendly Persian explanation for beginners. */
  reason: string;
}

type ProfileReasonKey = "correct" | "transcribe" | "translate" | "summarize" | "free" | "default";

function makeProfile(
  familyPriority: string[],
  effortPriority: EffortKey[],
  reasonKey: ProfileReasonKey,
): TaskModelProfile {
  return {
    familyPriority,
    effortPriority,
    get reason() {
      return i18n.t(`models.profiles.${reasonKey}`);
    },
  };
}

const TASK_PROFILES: Record<string, TaskModelProfile> = {
  correct: makeProfile(
    ["neon", "carbon", "opus", "3.1-pro", "pro", "sonnet", "argon", "hydrogen", "flash"],
    ["high", "medium", "xhigh", "low"],
    "correct",
  ),
  transcribe: makeProfile(
    ["carbon", "neon", "3.1-pro", "pro", "hydrogen", "flash", "argon"],
    ["medium", "high", "low"],
    "transcribe",
  ),
  translate: makeProfile(
    ["carbon", "hydrogen", "sonnet", "neon", "pro", "flash", "argon"],
    ["medium", "high", "low"],
    "translate",
  ),
  summarize: makeProfile(
    ["hydrogen", "carbon", "flash", "sonnet", "neon", "pro"],
    ["medium", "low", "high"],
    "summarize",
  ),
  [FOLLOW_UP_TASK]: makeProfile(
    ["hydrogen", "flash", "argon", "carbon", "sonnet", "neon", "pro"],
    ["low", "medium", "high"],
    "free",
  ),
};

const DEFAULT_PROFILE: TaskModelProfile = makeProfile(
  ["carbon", "hydrogen", "sonnet", "neon", "flash", "pro"],
  ["medium", "low", "high"],
  "default",
);

export function profileForTask(taskId?: string): TaskModelProfile {
  return (taskId && TASK_PROFILES[taskId]) || DEFAULT_PROFILE;
}

export interface ResolvedModel {
  /** Exact `--model` slug to pass to `agy`, or undefined to let agy decide. */
  cliModel?: string;
  /** Exact `--effort` flag to pass to `agy`, or undefined when effort is already encoded in `cliModel`. */
  cliEffort?: string;
  /** Family ID if matched in `models`. */
  familyId?: string;
  /** Clean family name for display (e.g. "Gemini 4 Neon"). */
  displayFamily: string;
  /** Persian effort / variant label for display (e.g. "زیاد", "متوسط", "کم"). */
  displayEffort: string;
  /** Normalized effort key if known. */
  effortKey?: EffortKey;
  /** Where this choice came from. */
  source: "task" | "global" | "auto";
  /** Tooltip / helper hint for the user. */
  reason: string;
}

function pickVariantForFamily(fam: ModelFamily, effortPriority: EffortKey[]): ModelVariant {
  for (const eff of effortPriority) {
    const found = fam.variants.find((v) => v.effortKey === eff);
    if (found) return found;
  }
  return fam.variants[Math.floor(fam.variants.length / 2)] ?? fam.variants[0];
}

function matchExplicit(
  slug: string,
  effort: string,
  families: ModelFamily[],
  source: "task" | "global",
): ResolvedModel {
  const cleanSlug = slug.trim();
  const cleanEffort = effort.trim();
  const normEff = normalizeEffort(cleanEffort);

  const reason =
    source === "task" ? i18n.t("models.reasons.manualTask") : i18n.t("models.reasons.globalDefault");

  for (const fam of families) {
    const v = fam.variants.find(
      (x) =>
        x.slug === cleanSlug &&
        (!fam.embeddedEffort ? (x.cliEffort ?? "") === (normEff ?? "") : true),
    );
    if (v) {
      return {
        cliModel: v.slug,
        cliEffort: fam.embeddedEffort ? undefined : (v.cliEffort ?? (cleanEffort || undefined)),
        familyId: fam.id,
        displayFamily: fam.name,
        displayEffort: v.labelFa,
        effortKey: v.effortKey ?? normEff ?? undefined,
        source,
        reason,
      };
    }
    const bySlugOnly = fam.variants.find((x) => x.slug === cleanSlug);
    if (bySlugOnly) {
      return {
        cliModel: bySlugOnly.slug,
        cliEffort: fam.embeddedEffort ? undefined : (cleanEffort || bySlugOnly.cliEffort),
        familyId: fam.id,
        displayFamily: fam.name,
        displayEffort: cleanEffort ? effortLabelFa(cleanEffort) : bySlugOnly.labelFa,
        effortKey: normEff ?? bySlugOnly.effortKey,
        source,
        reason,
      };
    }
  }

  // Fallback for custom slugs or when `models` hasn't loaded yet
  const parsed = parseModelEntry({ slug: cleanSlug, label: cleanSlug });
  const eff = normEff ?? parsed.effortKey;
  return {
    cliModel: cleanSlug || undefined,
    cliEffort: parsed.effortKey ? undefined : cleanEffort || undefined,
    familyId: cleanSlug ? parsed.familyId : undefined,
    displayFamily: cleanSlug ? parsed.familyName : i18n.t("models.agyDefault"),
    displayEffort: eff ? effortLabelFa(eff) : parsed.variantLabel ?? "",
    effortKey: eff ?? undefined,
    source,
    reason,
  };
}

/**
 * Resolves the active model & effort for a task:
 * 1. Explicit per-task override (`task.model`)
 * 2. Explicit global override (`settings.model`)
 * 3. Smart automatic selection based on task type & actually available `agy models`
 *    (prefers Neon/Carbon on paid plans for correction, Medium for translation,
 *    Hydrogen Low for Q&A, gracefully falling back on free plans).
 */
export function resolveTaskModel(
  task: TaskPreset | undefined,
  settings: Pick<Settings, "model" | "effort">,
  models: ModelInfo[],
): ResolvedModel {
  const families = groupModels(models);

  const taskModel = task?.model?.trim() ?? "";
  const taskEffort = task?.effort?.trim() ?? "";
  if (taskModel) {
    return matchExplicit(taskModel, taskEffort, families, "task");
  }

  const globalModel = settings.model.trim();
  const globalEffort = settings.effort.trim();
  if (globalModel) {
    return matchExplicit(globalModel, taskEffort || globalEffort, families, "global");
  }

  const profile = profileForTask(task?.id);
  const directFamilies = families.filter((f) => !f.isOrchestrator);
  const pool = directFamilies.length > 0 ? directFamilies : families;

  if (pool.length > 0) {
    let chosen: ModelFamily | undefined;
    for (const token of profile.familyPriority) {
      chosen = pool.find((f) => f.id.includes(token) || f.name.toLowerCase().includes(token));
      if (chosen) break;
    }
    chosen ??= pool[0];

    const preferredEfforts: EffortKey[] =
      normalizeEffort(taskEffort || globalEffort)
        ? [normalizeEffort(taskEffort || globalEffort)!, ...profile.effortPriority]
        : profile.effortPriority;

    const variant = pickVariantForFamily(chosen, preferredEfforts);
    return {
      cliModel: variant.slug,
      cliEffort: chosen.embeddedEffort ? undefined : variant.cliEffort,
      familyId: chosen.id,
      displayFamily: chosen.name,
      displayEffort: variant.labelFa,
      effortKey: variant.effortKey,
      source: "auto",
      reason: profile.reason,
    };
  }

  // Models list not loaded yet: let `agy` pick its default model, passing preferred effort.
  const eff = normalizeEffort(taskEffort || globalEffort) ?? profile.effortPriority[0];
  return {
    cliModel: undefined,
    cliEffort: eff,
    displayFamily: i18n.t("models.smart"),
    displayEffort: effortLabelFa(eff),
    effortKey: eff,
    source: "auto",
    reason: profile.reason,
  };
}

/** Picks the best variant inside a family when a user clicks the family row directly. */
export function pickDefaultVariant(
  fam: ModelFamily,
  taskId: string | undefined,
  currentEffort?: EffortKey,
): ModelVariant {
  const profile = profileForTask(taskId);
  const priority: EffortKey[] = currentEffort ? [currentEffort, ...profile.effortPriority] : profile.effortPriority;
  return pickVariantForFamily(fam, priority);
}

/**
 * Picks the default variant to select when clicking a model family's name directly:
 * - Non-effort families (named variants like "Orchestrator (Neon)") delegate to `pickDefaultVariant`.
 * - In normal chat mode (`FOLLOW_UP_TASK`), prefers `low` effort.
 * - In every other mode, uses the task profile's preferred efforts above `low` (falling back to
 *   `medium`, `high`, then the closest effort above `low`), only falling back to `low` if no other
 *   variant exists.
 */
export function defaultEffortVariantForTask(
  fam: ModelFamily,
  taskId: string | undefined,
): ModelVariant {
  if (!fam.isEffortGroup) {
    return pickDefaultVariant(fam, taskId);
  }

  if (taskId === FOLLOW_UP_TASK) {
    return pickVariantForFamily(fam, ["low", "medium", "high", "xhigh", "max"]);
  }

  const profile = profileForTask(taskId);
  const nonLowPriority: EffortKey[] = [
    ...profile.effortPriority.filter((e) => e !== "low"),
    "medium",
    "high",
    "xhigh",
    "max",
  ];
  for (const eff of nonLowPriority) {
    const found = fam.variants.find((v) => v.effortKey === eff);
    if (found) return found;
  }

  return fam.variants.find((v) => v.effortKey !== "low") ?? fam.variants[0];
}

/**
 * Resolves a controlled `{ model, effort }` pair (empty `model` means smart auto for `taskId`,
 * independent of global default settings).
 */
export function resolveControlledModel(
  taskId: string | undefined,
  value: { model?: string; effort?: string },
  models: ModelInfo[],
): ResolvedModel {
  const families = groupModels(models);
  const cleanModel = value.model?.trim() ?? "";
  const cleanEffort = value.effort?.trim() ?? "";
  if (cleanModel) {
    return matchExplicit(cleanModel, cleanEffort, families, "task");
  }
  return resolveTaskModel(
    taskId ? ({ id: taskId, model: "", effort: cleanEffort } as TaskPreset) : undefined,
    { model: "", effort: "" },
    models,
  );
}

/**
 * Resolves the effective CLI model & effort for a batch job:
 * uses `override.model` / `override.effort` when explicitly set on the job,
 * otherwise falls back to `resolveTaskModel(task, settings, models)`.
 */
export function resolveJobModel(
  task: TaskPreset | undefined,
  settings: Pick<Settings, "model" | "effort">,
  models: ModelInfo[],
  override?: { model?: string; effort?: string },
): ResolvedModel {
  const ovModel = override?.model?.trim() ?? "";
  const ovEffort = override?.effort?.trim() ?? "";
  if (ovModel) {
    return matchExplicit(ovModel, ovEffort, groupModels(models), "task");
  }
  if (ovEffort) {
    const base = resolveTaskModel(task, settings, models);
    if (base.cliModel) {
      return matchExplicit(
        base.cliModel,
        ovEffort,
        groupModels(models),
        base.source === "auto" ? "task" : base.source,
      );
    }
    return {
      ...base,
      cliEffort: ovEffort,
      displayEffort: effortLabelFa(ovEffort),
      effortKey: normalizeEffort(ovEffort) ?? base.effortKey,
    };
  }
  return resolveTaskModel(task, settings, models);
}

/**
 * Returns the initial `{ model, effort }` value matching what the composer currently uses
 * for `task` (`{ model: "", effort: "" }` when smart auto is active).
 */
export function initialModelValueForTask(
  task: TaskPreset | undefined,
  settings: Pick<Settings, "model" | "effort">,
): { model: string; effort: string } {
  const taskModel = task?.model?.trim() ?? "";
  const taskEffort = task?.effort?.trim() ?? "";
  if (taskModel) {
    return { model: taskModel, effort: taskEffort };
  }
  const globalModel = settings.model.trim();
  const globalEffort = settings.effort.trim();
  if (globalModel) {
    return { model: globalModel, effort: taskEffort || globalEffort };
  }
  return { model: "", effort: "" };
}

/** Formats a resolved model as a compact label (`Model Family · Effort`). */
export function formatResolvedModelLabel(resolved: Pick<ResolvedModel, "displayFamily" | "displayEffort">): string {
  return [resolved.displayFamily, resolved.displayEffort].filter(Boolean).join(" · ");
}
