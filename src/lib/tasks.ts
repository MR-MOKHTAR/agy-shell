/**
 * Default task presets and prompt template engine for Scribely Studio.
 *
 * ✏️  این فایل محل پرامپت‌های پیش‌فرض است. کاربر می‌تواند داخل برنامه
 *     (بخش تنظیمات → وظیفه‌ها) همه را ویرایش، بازگردانی یا جایگزین کند.
 *
 * Template variables available in every prompt:
 *   {{text}}               متن ورودی
 *   {{file}}               مسیر کامل فایل انتخاب‌شده (برای صوت)
 *   {{file_name}}          نام فایل
 *   {{language}}           زبان مقصد انتخاب‌شده
 *   {{translation_rules}}  دستورالعمل ترجمه بر اساس زبان مقصد
 *   {{transcribe_rules}}   دستورالعمل رونویسی بر اساس شیوهٔ انتخاب‌شده
 *   {{date}}               تاریخ امروز
 *   {{skill_dir}}          پوشهٔ نصب مهارت تصحیح کتابی (bookish-correction)
 *
 * Optional sections:
 *   [[ ... ]]              فقط در صورتی ارسال می‌شود که همهٔ متغیرهای {{...}} داخل آن غیرخالی باشند.
 */

import i18n from "@/i18n";

import summarizeTemplateMd from "./prompts/summarize.template.md?raw";
import transcribeStyleClassicMd from "./prompts/transcribe-style-classic.md?raw";
import transcribeStyleLightMd from "./prompts/transcribe-style-light.md?raw";
import transcribeStyleSimpleMd from "./prompts/transcribe-style-simple.md?raw";
import transcribeStyleTidyMd from "./prompts/transcribe-style-tidy.md?raw";
import transcribeTemplateMd from "./prompts/transcribe.template.md?raw";
import translateLangArMd from "./prompts/translate-language-ar.md?raw";
import translateLangEnMd from "./prompts/translate-language-en.md?raw";
import translateLangFaMd from "./prompts/translate-language-fa.md?raw";
import translateLangUrMd from "./prompts/translate-language-ur.md?raw";
import translateTemplateMd from "./prompts/translate.template.md?raw";

/** Normalize line endings so prompts are identical on every platform (Windows checkouts may use CRLF). */
const lf = (raw: string) => raw.replace(/\r\n?/g, "\n");

const summarizeTemplateRaw = lf(summarizeTemplateMd);
const transcribeStyleClassic = lf(transcribeStyleClassicMd);
const transcribeStyleLight = lf(transcribeStyleLightMd);
const transcribeStyleSimple = lf(transcribeStyleSimpleMd);
const transcribeStyleTidy = lf(transcribeStyleTidyMd);
const transcribeTemplateRaw = lf(transcribeTemplateMd);
const translateLangAr = lf(translateLangArMd);
const translateLangEn = lf(translateLangEnMd);
const translateLangFa = lf(translateLangFaMd);
const translateLangUr = lf(translateLangUrMd);
const translateTemplateRaw = lf(translateTemplateMd);

/** Name of the bundled Agent Skill used by the bookish-correction task. */
export const BOOKISH_SKILL = "bookish-correction";

export type InputKind = "text" | "audio";

export type TranscribeStyle = "tidy" | "classic" | "simple" | "light";

export const TRANSCRIBE_STYLES: TranscribeStyle[] = ["tidy", "classic", "simple", "light"];

export type BuiltinTaskId = "correct" | "transcribe" | "translate" | "summarize" | "free";
export type TaskTextField = "name" | "description" | "placeholder";

export type TaskIconName =
  | "spell-check"
  | "audio-lines"
  | "languages"
  | "scroll-text"
  | "message-circle"
  | "sparkles"
  | "pen-line"
  | "file-text"
  | "list-checks"
  | "mic"
  | "book-open"
  | "brain"
  | "lightbulb"
  | "mail"
  | "notebook-pen"
  | "scale";

export interface TaskPreset {
  id: string;
  name: string;
  description: string;
  icon: TaskIconName | string;
  input: InputKind;
  prompt: string;
  placeholder?: string;
  /** Show the target-language picker for this task. */
  useLanguage?: boolean;
  defaultLanguage?: string;
  /** Transcription style for audio tasks (defaults to "tidy"). */
  transcribeStyle?: TranscribeStyle;
  /** Automatically run bookish correction after a successful audio transcription. */
  autoCorrect?: boolean;
  /** Show the original ↔ result diff toggle. */
  showDiff?: boolean;
  /** Per-task model override (agy model slug). Empty = use global setting. */
  model?: string;
  /** Per-task effort override. Empty = use global setting. */
  effort?: string;
  /** Built-in tasks can be reset to their default, but not deleted. */
  builtin?: boolean;
}

export const FOLLOW_UP_TASK = "free";

export const LANGUAGES = [
  "فارسی",
  "دری",
  "پشتو",
  "English",
  "العربية",
  "Türkçe",
  "اردو",
  "Русский",
  "Deutsch",
  "Français",
  "Español",
  "中文",
];

export type TargetLanguageCode =
  | "fa"
  | "prs"
  | "ps"
  | "en"
  | "ar"
  | "tr"
  | "ur"
  | "ru"
  | "de"
  | "fr"
  | "es"
  | "zh";

export const LANGUAGE_CODE_BY_VALUE: Record<string, TargetLanguageCode> = {
  "فارسی": "fa",
  "دری": "prs",
  "پشتو": "ps",
  English: "en",
  "العربية": "ar",
  "Türkçe": "tr",
  "اردو": "ur",
  "Русский": "ru",
  Deutsch: "de",
  "Français": "fr",
  "Español": "es",
  "中文": "zh",
};

const LANGUAGE_ENGLISH_NAME: Record<TargetLanguageCode, string> = {
  fa: "Persian",
  prs: "Dari",
  ps: "Pashto",
  en: "English",
  ar: "Arabic",
  tr: "Turkish",
  ur: "Urdu",
  ru: "Russian",
  de: "German",
  fr: "French",
  es: "Spanish",
  zh: "Chinese",
};

/**
 * Instructions sent before every task prompt. Written in English like the task
 * templates, so the model never sees a second instruction language that could pull
 * its output towards Persian (e.g. an Arabic lesson transcribed or corrected in Persian).
 */
export const DEFAULT_PREAMBLE = `You are a text-processing assistant called from a desktop app.
- Do not create, edit or delete any file, and do not run any command. Read a file only when the task below tells you to (for example an audio file to transcribe, or the files of a skill).
- Return only the final output: no preface, no explanation, no closing remark.
- Write the output in the language the task below calls for, never in the language of these instructions.`;

/** Earlier default preambles: a stored preamble equal to one of these is upgraded to the current default. */
export const LEGACY_PREAMBLES: string[] = [
  `تو یک دستیار پردازش متن هستی که از طریق یک برنامه‌ی دسکتاپ فراخوانی می‌شوی.
- هیچ فایلی ایجاد، ویرایش یا حذف نکن و هیچ فرمانی اجرا نکن، مگر این که وظیفه صراحتاً خواندن یک فایل را بخواهد.
- فقط خروجی نهایی را برگردان؛ بدون مقدمه، توضیح اضافه یا جمله‌هایی مثل «این هم متن اصلاح‌شده».`,
];

const DEFAULT_CORRECT_PROMPT = `Use the \`bookish-correction\` skill to turn this raw speech-to-text lesson transcript into publication-ready تقريرات / تقریرات (تصحیح کتابی), written in the lesson's own language. Load the skill's SKILL.md and read ALL nine reference modules in its references/ folder before writing. Follow every rule of the skill and its reference modules. Return ONLY the corrected text, with no preface, no explanation, and no code block.
[[
The skill is installed in this folder: {{skill_dir}}
Read {{skill_dir}}/SKILL.md and every file in {{skill_dir}}/references/ from there.
]]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
THE TRANSCRIPT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

{{text}}`;

const DEFAULT_TRANSCRIBE_PROMPT = transcribeTemplateRaw
  .trim()
  .replace(
    "{style}",
    "{{transcribe_rules}}\n\nThe recording is the audio file at this path: {{file}} — open it with your file-reading tool (do not ask for it to be attached).",
  )
  .replace("{text}", "{{text}}")
  .replace("The recording is attached.", "The recording is the audio file at the path above.");

const DEFAULT_TRANSLATE_PROMPT = translateTemplateRaw
  .trim()
  .replace("{language}", "{{translation_rules}}")
  .replace("{text}", "{{text}}");

const DEFAULT_SUMMARIZE_PROMPT = summarizeTemplateRaw.trim().replace("{text}", "{{text}}");

/** Bookish-correction prompt shipped before the skill folder was named in the prompt. */
const PREVIOUS_CORRECT_PROMPT = `Use the \`bookish-correction\` skill to turn this raw speech-to-text lesson transcript into publication-ready تقريرات in فصحى علمية / لحن کتابی (تصحیح کتابی). Load the skill's SKILL.md and read ALL nine reference modules in its references/ folder before writing. Follow every rule of the skill and its reference modules. Return ONLY the corrected text, with no preface, no explanation, and no code block.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
THE TRANSCRIPT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

{{text}}`;

/**
 * Earlier built-in default prompts. A stored built-in task whose prompt still equals one of
 * these was never edited by the user, so it is upgraded to the current default on load.
 * When a default prompt changes, append the old text here.
 */
export const LEGACY_DEFAULT_PROMPTS: Partial<Record<BuiltinTaskId, string[]>> = {
  correct: [
    `متن زیر به‌صورت خودکار از گفتار به نوشتار تبدیل شده و ممکن است خطا داشته باشد.
آن را با دقت تصحیح کن:
- غلط‌های املایی و کلماتی که اشتباه شنیده شده‌اند را بر اساس بافت جمله درست کن.
- نشانه‌گذاری (نقطه، ویرگول، علامت سؤال) و پاراگراف‌بندی مناسب اضافه کن.
- تکرارها و کلمات پرکننده‌ی بی‌معنا (مثل «اِ»، «یعنی یعنی») را حذف کن.
- معنا، لحن و زبان گوینده را تغییر نده و چیزی از خودت اضافه نکن.
- نیم‌فاصله را در فارسی رعایت کن.

متن:
"""
{{text}}
"""`,
    PREVIOUS_CORRECT_PROMPT,
  ],
  transcribe: [
    `فایل صوتی موجود در مسیر زیر را بخوان و گفتار داخل آن را کامل و دقیق رونویسی کن.
مسیر فایل: {{file}}

- متن را به همان زبانی که صحبت شده بنویس.
- نشانه‌گذاری و پاراگراف‌بندی مناسب داشته باش.
- اگر چند گوینده وجود دارد، هر بخش را با «گوینده ۱:»، «گوینده ۲:» و ... مشخص کن.
- بخش‌های نامفهوم را با [نامفهوم] علامت بزن.
- فقط متن رونویسی را برگردان.`,
  ],
  translate: [
    `متن زیر را به زبان «{{language}}» ترجمه کن.
- ترجمه روان، طبیعی و وفادار به معنای اصلی باشد.
- اصطلاحات تخصصی و نام‌های خاص را درست منتقل کن.
- قالب‌بندی (پاراگراف‌ها، فهرست‌ها) را حفظ کن.
- فقط متن ترجمه‌شده را برگردان.

متن:
"""
{{text}}
"""`,
  ],
  summarize: [
    `متن زیر را خلاصه کن:
- یک پاراگراف کوتاه به‌عنوان چکیده.
- سپس نکات کلیدی به صورت فهرست گلوله‌ای.
- به همان زبان متن اصلی بنویس.

متن:
"""
{{text}}
"""`,
  ],
};

const LEGACY_DEFAULT_TEXTS: Partial<Record<BuiltinTaskId, Partial<Record<TaskTextField, string>>>> = {
  correct: {
    description: "اصلاح متنی که از گفتار به نوشتار تبدیل شده است",
    placeholder: "متن تبدیل‌شده از گفتار را اینجا بنویسید یا بچسبانید…",
  },
};

/**
 * The built-in tasks, in the order the task menu shows them (and Ctrl+1…5 picks them): the steps
 * of a lesson, from its audio to questions about it.
 */
export const DEFAULT_TASKS: TaskPreset[] = [
  {
    id: "transcribe",
    name: "رونویسی صوت",
    description: "تبدیل فایل صوتی به متن نوشتاری دقیق",
    placeholder: "توضیحات یا زمینه‌ی اختیاری (مثلاً نام‌های خاص یا موضوع گفتگو)…",
    icon: "audio-lines",
    input: "audio",
    transcribeStyle: "tidy",
    builtin: true,
    prompt: DEFAULT_TRANSCRIBE_PROMPT,
  },
  {
    id: "correct",
    name: "تصحیح متن صوتی",
    description: "تبدیل متن پیاده‌شدهٔ درس و گفتار به تقریرات کتابی (فصیح، مرتب و کامل)",
    placeholder: "متن پیاده‌شدهٔ درس یا گفتار را اینجا بچسبانید…",
    icon: "notebook-pen",
    input: "text",
    showDiff: true,
    builtin: true,
    prompt: DEFAULT_CORRECT_PROMPT,
  },
  {
    id: "translate",
    name: "ترجمه",
    description: "ترجمه‌ی روان و دقیق متن به زبان دلخواه",
    placeholder: "متن مورد نظر برای ترجمه را اینجا بنویسید یا بچسبانید…",
    icon: "languages",
    input: "text",
    useLanguage: true,
    defaultLanguage: "فارسی",
    builtin: true,
    prompt: DEFAULT_TRANSLATE_PROMPT,
  },
  {
    id: "summarize",
    name: "خلاصه‌سازی",
    description: "خلاصه‌ی ساختاریافته از نکات اصلی متن",
    placeholder: "متن طولانی را اینجا قرار دهید تا خلاصه شود…",
    icon: "scroll-text",
    input: "text",
    builtin: true,
    prompt: DEFAULT_SUMMARIZE_PROMPT,
  },
  {
    id: FOLLOW_UP_TASK,
    name: "پرسش آزاد",
    description: "گفتگو یا ادامه‌ی مستقیم پیام بدون قالب ثابت",
    placeholder: "پیام یا پرسش خود را بنویسید…",
    icon: "message-circle",
    input: "text",
    builtin: true,
    prompt: `{{text}}`,
  },
];

export function isBuiltinTaskId(id: string): id is BuiltinTaskId {
  return id === "correct" || id === "transcribe" || id === "translate" || id === "summarize" || id === "free";
}

const sameText = (a: string, b: string) => lf(a).trim() === lf(b).trim();

/** True when a stored preamble is an earlier default the user never edited. */
export function isLegacyPreamble(preamble: string | undefined): boolean {
  if (preamble === undefined) return false;
  return LEGACY_PREAMBLES.some((old) => sameText(old, preamble));
}

/**
 * Bring a stored built-in task up to date: add fields introduced by newer versions and,
 * when its prompt is still an earlier default (i.e. never edited), switch it to the
 * current default prompt so each built-in task carries exactly one, current prompt.
 * Custom tasks are returned unchanged.
 */
export function upgradeBuiltinTask(task: TaskPreset): TaskPreset {
  if (!isBuiltinTaskId(task.id)) return task.builtin ? { ...task, builtin: false } : task;
  const def = DEFAULT_TASKS.find((d) => d.id === task.id);
  if (!def) return task;
  const merged: TaskPreset = { ...def, ...task, builtin: true };
  const legacy = LEGACY_DEFAULT_PROMPTS[task.id] ?? [];
  if (typeof task.prompt !== "string" || !task.prompt.trim() || legacy.some((old) => sameText(old, task.prompt))) {
    merged.prompt = def.prompt;
  }
  return merged;
}

/**
 * Keep every built-in task in the list (they cannot be deleted) and drop duplicate ids.
 * Missing built-ins are restored at their default position.
 */
export function withBuiltinTasks(tasks: TaskPreset[]): TaskPreset[] {
  const seen = new Set<string>();
  const unique = tasks.filter((t) => {
    if (!t || typeof t.id !== "string" || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
  const byId = new Map(unique.map((t) => [t.id, t]));
  // Built-in tasks always come first, in the order of DEFAULT_TASKS (tasks can't be reordered by
  // hand), and the user's own tasks follow in the order they were made.
  const builtins = DEFAULT_TASKS.map((def) => {
    const stored = byId.get(def.id);
    return stored ? upgradeBuiltinTask(stored) : def;
  });
  const custom = unique.filter((t) => !isBuiltinTaskId(t.id));
  return [...builtins, ...custom];
}

/** Whether the prompt of this task needs the bundled bookish-correction skill. */
export function usesBookishSkill(task: Pick<TaskPreset, "id" | "prompt">): boolean {
  return task.id === "correct" || task.prompt.includes(BOOKISH_SKILL);
}

/**
 * Return the localized display text for a built-in task when its stored value
 * still matches the original Persian default; otherwise return the user's own text.
 */
export function taskText(task: TaskPreset, field: TaskTextField): string {
  const stored = task[field] ?? "";
  if (!isBuiltinTaskId(task.id)) return stored;
  const def = DEFAULT_TASKS.find((d) => d.id === task.id);
  if (!def) return stored;
  const currentDefault = def[field] ?? "";
  const legacyDefault = LEGACY_DEFAULT_TEXTS[task.id]?.[field];
  if (stored === currentDefault || (legacyDefault !== undefined && stored === legacyDefault)) {
    return i18n.t(`tasks.${task.id}.${field}`);
  }
  return stored;
}

/** Whether two tasks match in every field the task form edits. */
export function tasksEqual(a: TaskPreset, b: TaskPreset): boolean {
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

/**
 * Whether a built-in task differs from the default the app ships, i.e. whether restoring it would
 * change anything. Always false for the user's own tasks, which have no default.
 */
export function isBuiltinModified(task: TaskPreset): boolean {
  const def = DEFAULT_TASKS.find((d) => d.id === task.id);
  if (!def) return false;
  // Compare the texts as shown, so an untouched text saved by an older version is not an edit.
  const shown = (t: TaskPreset) => ({ ...t, name: taskText(t, "name"), description: taskText(t, "description") });
  return !tasksEqual(shown(task), shown(def));
}

/** Resolve the displayed task title for a stored chat message in the active UI language. */
export function taskTitleForMessage(
  taskId: string | undefined,
  storedTitle: string | undefined,
  tasks: TaskPreset[],
): string {
  if (taskId && isBuiltinTaskId(taskId)) {
    const def = DEFAULT_TASKS.find((d) => d.id === taskId);
    const task = tasks.find((t) => t.id === taskId);
    if (task && (!storedTitle || (def && storedTitle === def.name))) {
      return taskText(task, "name");
    }
    if (!task && def && storedTitle === def.name) {
      return i18n.t(`tasks.${taskId}.name`);
    }
  }
  return storedTitle ?? "";
}

export function newCustomTask(): TaskPreset {
  return {
    id: `custom-${Date.now().toString(36)}`,
    name: i18n.t("settings.prompts.newTask"),
    description: i18n.t("settings.prompts.newTaskDescription"),
    placeholder: i18n.t("settings.prompts.newTaskPlaceholder"),
    icon: "sparkles",
    input: "text",
    // Prompts are written in English by design (see DEFAULT_PREAMBLE); the user edits this skeleton.
    prompt: `Write your instructions here.

Text:
"""
{{text}}
"""`,
  };
}

export const TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: "text", label: "متن ورودی" },
  { key: "file", label: "مسیر فایل" },
  { key: "file_name", label: "نام فایل" },
  { key: "language", label: "زبان مقصد" },
  { key: "translation_rules", label: "قواعد ترجمه" },
  { key: "transcribe_rules", label: "قواعد رونویسی" },
  { key: "date", label: "تاریخ" },
  { key: "skill_dir", label: "پوشهٔ مهارت تصحیح" },
];

export interface TemplateVars {
  text?: string;
  file?: string;
  language?: string;
  transcribeStyle?: TranscribeStyle;
  /** Folder of the installed bookish-correction skill (empty when unknown). */
  skillDir?: string;
}

export function resolveTranslationRules(language?: string): string {
  const raw = (language ?? "").trim();
  if (!raw) return translateLangFa.trim();

  const lower = raw.toLowerCase();
  const code = LANGUAGE_CODE_BY_VALUE[raw];

  if (
    code === "fa" ||
    code === "prs" ||
    lower === "fa" ||
    lower === "prs" ||
    lower === "persian" ||
    lower === "farsi" ||
    lower === "dari" ||
    raw === "فارسی" ||
    raw === "دری"
  ) {
    return translateLangFa.trim();
  }
  if (
    code === "ar" ||
    lower === "ar" ||
    lower === "arabic" ||
    raw === "العربية" ||
    raw === "عربی" ||
    raw === "عربي"
  ) {
    return translateLangAr.trim();
  }
  if (code === "ur" || lower === "ur" || lower === "urdu" || raw === "اردو") {
    return translateLangUr.trim();
  }
  if (
    code === "en" ||
    lower === "en" ||
    lower === "english" ||
    raw === "انگلیسی" ||
    raw === "الإنجليزية"
  ) {
    return translateLangEn.trim();
  }

  const targetName =
    (code && LANGUAGE_ENGLISH_NAME[code]) ||
    (lower in LANGUAGE_ENGLISH_NAME ? LANGUAGE_ENGLISH_NAME[lower as TargetLanguageCode] : raw);

  return `TARGET LANGUAGE: ${targetName} — wherever these rules say English, read ${targetName}.\n\n${translateLangEn.trim()}`;
}

export function resolveTranscribeRules(style?: TranscribeStyle): string {
  switch (style) {
    case "classic":
      return transcribeStyleClassic.trim();
    case "simple":
      return transcribeStyleSimple.trim();
    case "light":
      return transcribeStyleLight.trim();
    case "tidy":
    default:
      return transcribeStyleTidy.trim();
  }
}

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/gi;
const OPTIONAL_SECTION_RE = /\[\[([\s\S]*?)\]\]/g;

export function renderTemplate(template: string, vars: TemplateVars): string {
  const fileName = vars.file ? vars.file.split(/[\\/]/).pop() ?? "" : "";
  const values: Record<string, string> = {
    text: vars.text ?? "",
    file: vars.file ?? "",
    file_name: fileName,
    language: vars.language ?? "",
    translation_rules: resolveTranslationRules(vars.language),
    transcribe_rules: resolveTranscribeRules(vars.transcribeStyle),
    date: new Date().toLocaleDateString("fa-IR"),
    skill_dir: vars.skillDir ?? "",
  };

  // Resolve Paik-style optional sections [[ ... ]] before variable substitution
  // so user input containing [[ ... ]] is never re-interpreted.
  const withOptional = template.replace(OPTIONAL_SECTION_RE, (_match, inner: string) => {
    const matches = Array.from(inner.matchAll(VAR_RE));
    const keep = matches.every((m) => {
      const key = m[1].toLowerCase();
      return key in values && values[key].trim().length > 0;
    });
    return keep ? inner : "";
  });

  return withOptional.replace(VAR_RE, (m, key: string) =>
    key.toLowerCase() in values ? values[key.toLowerCase()] : m,
  );
}

export function buildPrompt(preamble: string, template: string, vars: TemplateVars) {
  const body = renderTemplate(template, vars).trim();
  const pre = preamble.trim();
  return pre ? `${pre}\n\n---\n\n${body}` : body;
}

/**
 * Whether running this task needs agy. An audio task can go to Gemini, Groq or the local engine
 * instead; it still needs agy when bookish correction runs after the transcript.
 */
export function taskUsesAgy(
  task: Pick<TaskPreset, "input" | "autoCorrect"> | undefined,
  sttEngine: string,
): boolean {
  if (!task || task.input !== "audio") return true;
  return sttEngine === "agy" || !!task.autoCorrect;
}
