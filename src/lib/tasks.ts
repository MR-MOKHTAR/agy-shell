/**
 * Default task presets and prompt template engine for AgyShell.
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
 *
 * Optional sections:
 *   [[ ... ]]              فقط در صورتی ارسال می‌شود که همهٔ متغیرهای {{...}} داخل آن غیرخالی باشند.
 */

import i18n from "@/i18n";

import summarizeTemplateRaw from "./prompts/summarize.template.md?raw";
import transcribeStyleClassic from "./prompts/transcribe-style-classic.md?raw";
import transcribeStyleLight from "./prompts/transcribe-style-light.md?raw";
import transcribeStyleSimple from "./prompts/transcribe-style-simple.md?raw";
import transcribeStyleTidy from "./prompts/transcribe-style-tidy.md?raw";
import transcribeTemplateRaw from "./prompts/transcribe.template.md?raw";
import translateLangAr from "./prompts/translate-language-ar.md?raw";
import translateLangEn from "./prompts/translate-language-en.md?raw";
import translateLangFa from "./prompts/translate-language-fa.md?raw";
import translateLangUr from "./prompts/translate-language-ur.md?raw";
import translateTemplateRaw from "./prompts/translate.template.md?raw";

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

export const DEFAULT_PREAMBLE = `تو یک دستیار پردازش متن هستی که از طریق یک برنامه‌ی دسکتاپ فراخوانی می‌شوی.
- هیچ فایلی ایجاد، ویرایش یا حذف نکن و هیچ فرمانی اجرا نکن، مگر این که وظیفه صراحتاً خواندن یک فایل را بخواهد.
- فقط خروجی نهایی را برگردان؛ بدون مقدمه، توضیح اضافه یا جمله‌هایی مثل «این هم متن اصلاح‌شده».`;

const DEFAULT_CORRECT_PROMPT = `Use the \`bookish-correction\` skill to turn this raw speech-to-text lesson transcript into publication-ready تقريرات in فصحى علمية / لحن کتابی (تصحیح کتابی). Load the skill's SKILL.md and read ALL nine reference modules in its references/ folder before writing. Follow every rule of the skill and its reference modules. Return ONLY the corrected text, with no preface, no explanation, and no code block.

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

/** Previous built-in default prompts, used to migrate unmodified stored tasks to the new Paik defaults. */
export const LEGACY_DEFAULT_PROMPTS: Partial<Record<BuiltinTaskId, string>> = {
  correct: `متن زیر به‌صورت خودکار از گفتار به نوشتار تبدیل شده و ممکن است خطا داشته باشد.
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
  transcribe: `فایل صوتی موجود در مسیر زیر را بخوان و گفتار داخل آن را کامل و دقیق رونویسی کن.
مسیر فایل: {{file}}

- متن را به همان زبانی که صحبت شده بنویس.
- نشانه‌گذاری و پاراگراف‌بندی مناسب داشته باش.
- اگر چند گوینده وجود دارد، هر بخش را با «گوینده ۱:»، «گوینده ۲:» و ... مشخص کن.
- بخش‌های نامفهوم را با [نامفهوم] علامت بزن.
- فقط متن رونویسی را برگردان.`,
  translate: `متن زیر را به زبان «{{language}}» ترجمه کن.
- ترجمه روان، طبیعی و وفادار به معنای اصلی باشد.
- اصطلاحات تخصصی و نام‌های خاص را درست منتقل کن.
- قالب‌بندی (پاراگراف‌ها، فهرست‌ها) را حفظ کن.
- فقط متن ترجمه‌شده را برگردان.

متن:
"""
{{text}}
"""`,
  summarize: `متن زیر را خلاصه کن:
- یک پاراگراف کوتاه به‌عنوان چکیده.
- سپس نکات کلیدی به صورت فهرست گلوله‌ای.
- به همان زبان متن اصلی بنویس.

متن:
"""
{{text}}
"""`,
};

const LEGACY_DEFAULT_TEXTS: Partial<Record<BuiltinTaskId, Partial<Record<TaskTextField, string>>>> = {
  correct: {
    description: "اصلاح متنی که از گفتار به نوشتار تبدیل شده است",
    placeholder: "متن تبدیل‌شده از گفتار را اینجا بنویسید یا بچسبانید…",
  },
};

export const DEFAULT_TASKS: TaskPreset[] = [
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
    description: "پرامپت سفارشی شما",
    placeholder: "متن خود را اینجا بنویسید…",
    icon: "sparkles",
    input: "text",
    prompt: `دستور خود را این‌جا بنویسید.

متن:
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
];

export interface TemplateVars {
  text?: string;
  file?: string;
  language?: string;
  transcribeStyle?: TranscribeStyle;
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
