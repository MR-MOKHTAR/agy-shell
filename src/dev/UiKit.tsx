/**
 * Dev-only UI Kit: every primitive and app component in its variants and states.
 * Open with `pnpm dev` and `/?ui-kit`. URL options: `theme=light|dark`, `lang=en|fa|ar`, `open=dialog|alert|menu|popover`.
 * Never shipped in a production build (see src/main.tsx).
 */
import {
  ArrowRight,
  AudioLines,
  Bold,
  Check,
  ChevronDown,
  CircleAlert,
  CircleStop,
  Copy,
  Cpu,
  Download,
  FileAudio,
  GitCompareArrows,
  Italic,
  Languages,
  Mic,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Underline,
  Upload,
  TextQuote,
  TriangleAlert,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AttachmentCard } from "@/components/app/AttachmentCard";
import { Chip } from "@/components/app/Chip";
import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { DiscardRecordingDialog } from "@/components/DiscardRecordingDialog";
import { LiveSessionErrorFallback } from "@/components/LiveSessionView";
import { RunDone, RunNote, RunStatus } from "@/components/chat/RunStatus";
import { SttProgressText } from "@/components/chat/SttProgressText";
import { ErrorDetails } from "@/components/app/ErrorDetails";
import { ErrorBoundary, MessageErrorCard, SectionErrorFallback } from "@/components/app/ErrorBoundary";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { IconButton } from "@/components/app/IconButton";
import { MessageAction } from "@/components/app/MessageAction";
import { NavItem } from "@/components/app/NavItem";
import { OptionRow } from "@/components/app/OptionRow";
import { PageBody, PageHeader } from "@/components/app/PageHeader";
import { SettingsDetails, SettingsRow, SettingsSection } from "@/components/app/Settings";
import { StatusBadge } from "@/components/app/StatusBadge";
import { SwatchPicker } from "@/components/app/SwatchPicker";
import { TaskCard } from "@/components/app/TaskCard";
import { VariableChip } from "@/components/app/VariableChip";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DirectionProvider } from "@/components/ui/direction";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { setUiLanguage, type UiLang, isUiLang } from "@/i18n";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

/* Sample copy for the kit only; the app's own strings live in src/i18n/locales. */
const COPY = {
  en: {
    title: "UI Kit",
    subtitle: "Every component in every variant and state.",
    colors: "Colors",
    type: "Typography",
    sample: "Turn speech into clean, readable text.",
    buttons: "Buttons",
    save: "Save changes",
    cancel: "Cancel",
    delete: "Delete chat",
    more: "More options",
    disabled: "Disabled",
    loading: "Saving",
    badges: "Badges and status",
    ready: "Ready",
    needsUpdate: "Update available",
    working: "Transcribing",
    failed: "Failed",
    draft: "Not started",
    tip: "Tip",
    forms: "Form controls",
    name: "Chat name",
    namePh: "For example: Weekly notes",
    nameHelp: "Shown in the sidebar.",
    key: "API key",
    keyError: "This key is not valid. Copy it again from Google AI Studio.",
    searchPh: "Search chats",
    notes: "Notes",
    notesPh: "Anything the model should know",
    language: "Language",
    english: "English",
    persian: "Persian",
    arabic: "Arabic",
    autoCorrect: "Correct the text after transcribing",
    style: "Transcription style",
    tidy: "Tidy",
    classic: "Classic",
    simple: "Simple",
    volume: "Microphone volume",
    toggles: "Toggles and tabs",
    general: "General",
    audio: "Audio",
    advanced: "Advanced",
    tabBody: "Tab content sits right under the tabs.",
    cards: "Cards and alerts",
    cardTitle: "Speech to text",
    cardDesc: "Gemini · Transcribe Live 1",
    cardBody: "Records from your microphone and writes the text as you speak.",
    open: "Open",
    alertInfo: "A new version of agy is ready to install.",
    alertInfoDesc: "Install it now or keep working; nothing is lost.",
    install: "Install",
    alertOk: "Your settings were saved.",
    alertWarn: "Your quota is almost used up.",
    alertWarnDesc: "About 10% is left until tomorrow.",
    alertErr: "Could not reach the server.",
    alertErrDesc: "Check your internet connection, then try again.",
    progress: "Progress",
    downloading: "Downloading the local engine",
    downloadMeta: "128 MB of 310 MB · 4.2 MB/s",
    pause: "Pause",
    installed: "Installed",
    installedDesc: "Whisper large-v3 turbo is ready to use.",
    installFailed: "Download stopped",
    installFailedDesc: "The connection dropped. Try again to resume from where it stopped.",
    retry: "Try again",
    settings: "Settings layout",
    appearance: "Appearance",
    appearanceDesc: "How Scribely Studio looks on this computer.",
    theme: "Theme",
    themeDesc: "System follows your computer's setting.",
    system: "System",
    light: "Light",
    dark: "Dark",
    closeToTray: "Keep running in the tray",
    closeToTrayDesc: "Closing the window hides it instead of quitting.",
    states: "Empty, error and loading",
    boundaries: "Error boundaries",
    crash: "Break this part",
    repair: "Render it again",
    backToChat: "Back to chat",
    emptyTitle: "No chats yet",
    emptyDesc: "Start a chat to transcribe, translate or summarize your text.",
    newChat: "New chat",
    errorDesc: "Scribely Studio could not read the file. Make sure it is an audio file, then try again.",
    overlays: "Overlays",
    openDialog: "Open dialog",
    dialogTitle: "Rename chat",
    dialogDesc: "Give this chat a name you will recognize later.",
    openAlert: "Delete chat",
    alertTitle: "Delete this chat?",
    alertDesc: "The chat and its messages are removed from this computer. This cannot be undone.",
    openMenu: "Options",
    copy: "Copy text",
    export: "Export as Word",
    pin: "Pin to top",
    openPopover: "Details",
    popTitle: "Model",
    popDesc: "Gemini 2.5 Flash answers fast and costs little.",
    showToast: "Show toast",
    toastText: "Text copied",
    patterns: "Chat and list patterns",
    chipTask: "Correct",
    chipTask2: "Translate",
    attachAudio: "Fiqh lesson 12.mp3",
    attachAudioMeta: "MP3 · 24 MB",
    attachPaste: "In the name of God, the first chapter…",
    attachPasteMeta: "Pasted · 1,240 words",
    attachRemove: "Remove",
    chipNew: "New task",
    compare: "Compare with the original",
    saveWord: "Save as Word",
    answerActions: "Actions",
    navModel: "Model",
    navUpdates: "Updates",
    varLanguage: "Language",
    varInsert: "Insert Language",
    optPersian: "Persian",
    optEnglish: "English",
    swatchLabel: "Colour",
    swatchTeal: "Teal",
    swatchAmber: "Amber",
    swatchRose: "Rose",
    misc: "Other",
    shortcut: "Shortcut",
  },
  fa: {
    title: "کیت رابط کاربری",
    subtitle: "همهٔ اجزا در همهٔ حالت‌ها.",
    colors: "رنگ‌ها",
    type: "نوشتار",
    sample: "گفتار را به متنی پاکیزه و خوانا تبدیل کنید.",
    buttons: "دکمه‌ها",
    save: "ذخیرهٔ تغییرات",
    cancel: "انصراف",
    delete: "حذف گفتگو",
    more: "گزینه‌های بیشتر",
    disabled: "غیرفعال",
    loading: "در حال ذخیره",
    badges: "نشان‌ها و وضعیت",
    ready: "آماده",
    needsUpdate: "به‌روزرسانی هست",
    working: "در حال رونویسی",
    failed: "ناموفق",
    draft: "شروع نشده",
    tip: "نکته",
    forms: "کنترل‌های فرم",
    name: "نام گفتگو",
    namePh: "مثلاً: یادداشت‌های هفتگی",
    nameHelp: "در نوار کناری نشان داده می‌شود.",
    key: "کلید API",
    keyError: "این کلید معتبر نیست. دوباره آن را از Google AI Studio کپی کنید.",
    searchPh: "جستجوی گفتگوها",
    notes: "یادداشت",
    notesPh: "هر چیزی که مدل باید بداند",
    language: "زبان",
    english: "انگلیسی",
    persian: "فارسی",
    arabic: "عربی",
    autoCorrect: "پس از رونویسی، متن تصحیح شود",
    style: "شیوهٔ رونویسی",
    tidy: "مرتب",
    classic: "کلاسیک",
    simple: "ساده",
    volume: "بلندی میکروفون",
    toggles: "دکمه‌های دوحالته و سربرگ‌ها",
    general: "عمومی",
    audio: "صدا",
    advanced: "پیشرفته",
    tabBody: "محتوای هر سربرگ درست زیر آن می‌آید.",
    cards: "کارت‌ها و هشدارها",
    cardTitle: "گفتار به نوشتار",
    cardDesc: "Gemini · Transcribe Live 1",
    cardBody: "از میکروفون ضبط می‌کند و هم‌زمان با صحبت شما متن را می‌نویسد.",
    open: "باز کردن",
    alertInfo: "نسخهٔ تازهٔ agy آمادهٔ نصب است.",
    alertInfoDesc: "همین حالا نصب کنید یا به کار ادامه دهید؛ چیزی از دست نمی‌رود.",
    install: "نصب",
    alertOk: "تنظیمات ذخیره شد.",
    alertWarn: "سهمیهٔ شما رو به پایان است.",
    alertWarnDesc: "تا فردا حدود ۱۰٪ باقی مانده است.",
    alertErr: "اتصال به سرور برقرار نشد.",
    alertErrDesc: "اتصال اینترنت را بررسی کنید و دوباره امتحان کنید.",
    progress: "پیشرفت",
    downloading: "در حال دانلود موتور محلی",
    downloadMeta: "۱۲۸ از ۳۱۰ مگابایت · ۴٫۲ مگابایت بر ثانیه",
    pause: "توقف",
    installed: "نصب شد",
    installedDesc: "Whisper large-v3 turbo آمادهٔ استفاده است.",
    installFailed: "دانلود متوقف شد",
    installFailedDesc: "اتصال قطع شد. دوباره امتحان کنید تا از همان‌جا ادامه یابد.",
    retry: "دوباره امتحان کنید",
    settings: "چیدمان تنظیمات",
    appearance: "ظاهر",
    appearanceDesc: "ظاهر Scribely Studio روی این رایانه.",
    theme: "پوسته",
    themeDesc: "«سیستم» از تنظیم رایانهٔ شما پیروی می‌کند.",
    system: "سیستم",
    light: "روشن",
    dark: "تیره",
    closeToTray: "اجرا در سینی سیستم",
    closeToTrayDesc: "بستن پنجره آن را پنهان می‌کند و برنامه بسته نمی‌شود.",
    states: "حالت خالی، خطا و بارگذاری",
    boundaries: "مرزهای خطا",
    crash: "این بخش را خراب کن",
    repair: "دوباره نمایش بده",
    backToChat: "بازگشت به گفتگو",
    emptyTitle: "هنوز گفتگویی ندارید",
    emptyDesc: "یک گفتگو شروع کنید تا متن خود را رونویسی، ترجمه یا خلاصه کنید.",
    newChat: "گفتگوی تازه",
    errorDesc: "Scribely Studio نتوانست فایل را بخواند. مطمئن شوید فایل صوتی است و دوباره امتحان کنید.",
    overlays: "لایه‌های شناور",
    openDialog: "باز کردن پنجره",
    dialogTitle: "تغییر نام گفتگو",
    dialogDesc: "نامی بگذارید که بعداً آن را بشناسید.",
    openAlert: "حذف گفتگو",
    alertTitle: "این گفتگو حذف شود؟",
    alertDesc: "گفتگو و پیام‌هایش از این رایانه پاک می‌شوند. این کار برگشت‌پذیر نیست.",
    openMenu: "گزینه‌ها",
    copy: "کپی متن",
    export: "خروجی Word",
    pin: "سنجاق به بالا",
    openPopover: "جزئیات",
    popTitle: "مدل",
    popDesc: "Gemini 2.5 Flash سریع پاسخ می‌دهد و کم‌هزینه است.",
    showToast: "نمایش اعلان",
    toastText: "متن کپی شد",
    patterns: "الگوهای گفتگو و فهرست",
    chipTask: "اصلاح",
    chipTask2: "ترجمه",
    attachAudio: "درس فقه ۱۲.mp3",
    attachAudioMeta: "MP3 · ۲۴ مگابایت",
    attachPaste: "به نام خدا، فصل نخست…",
    attachPasteMeta: "چسبانده‌شده · ۱٬۲۴۰ واژه",
    attachRemove: "حذف",
    chipNew: "کار تازه",
    compare: "مقایسه با متن اصلی",
    saveWord: "ذخیره به‌صورت Word",
    answerActions: "اقدام‌ها",
    navModel: "مدل",
    navUpdates: "به‌روزرسانی‌ها",
    varLanguage: "زبان",
    varInsert: "درج زبان",
    optPersian: "فارسی",
    optEnglish: "انگلیسی",
    swatchLabel: "رنگ",
    swatchTeal: "سبزآبی",
    swatchAmber: "کهربایی",
    swatchRose: "گلی",
    misc: "سایر",
    shortcut: "میان‌بر",
  },
  ar: {
    title: "مجموعة الواجهة",
    subtitle: "كل المكوّنات بكل أشكالها وحالاتها.",
    colors: "الألوان",
    type: "الخطوط",
    sample: "حوِّل الكلام إلى نص نظيف وسهل القراءة.",
    buttons: "الأزرار",
    save: "حفظ التغييرات",
    cancel: "إلغاء",
    delete: "حذف المحادثة",
    more: "خيارات أخرى",
    disabled: "معطّل",
    loading: "جارٍ الحفظ",
    badges: "الشارات والحالة",
    ready: "جاهز",
    needsUpdate: "يتوفر تحديث",
    working: "جارٍ النسخ",
    failed: "فشل",
    draft: "لم يبدأ",
    tip: "تلميح",
    forms: "عناصر النموذج",
    name: "اسم المحادثة",
    namePh: "مثلاً: ملاحظات الأسبوع",
    nameHelp: "يظهر في الشريط الجانبي.",
    key: "مفتاح API",
    keyError: "هذا المفتاح غير صالح. انسخه مرة أخرى من Google AI Studio.",
    searchPh: "ابحث في المحادثات",
    notes: "ملاحظات",
    notesPh: "أي شيء يجب أن يعرفه النموذج",
    language: "اللغة",
    english: "الإنجليزية",
    persian: "الفارسية",
    arabic: "العربية",
    autoCorrect: "صحِّح النص بعد النسخ",
    style: "أسلوب النسخ",
    tidy: "مرتّب",
    classic: "كلاسيكي",
    simple: "بسيط",
    volume: "مستوى الميكروفون",
    toggles: "أزرار التبديل والتبويبات",
    general: "عام",
    audio: "الصوت",
    advanced: "متقدم",
    tabBody: "يظهر محتوى التبويب أسفله مباشرة.",
    cards: "البطاقات والتنبيهات",
    cardTitle: "تحويل الكلام إلى نص",
    cardDesc: "Gemini · Transcribe Live 1",
    cardBody: "يسجّل من الميكروفون ويكتب النص أثناء حديثك.",
    open: "فتح",
    alertInfo: "إصدار جديد من agy جاهز للتثبيت.",
    alertInfoDesc: "ثبّته الآن أو تابع عملك؛ لن يضيع شيء.",
    install: "تثبيت",
    alertOk: "تم حفظ الإعدادات.",
    alertWarn: "أوشكت حصتك على النفاد.",
    alertWarnDesc: "بقي نحو ١٠٪ حتى الغد.",
    alertErr: "تعذّر الاتصال بالخادم.",
    alertErrDesc: "تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.",
    progress: "التقدّم",
    downloading: "جارٍ تنزيل المحرك المحلي",
    downloadMeta: "١٢٨ من ٣١٠ ميغابايت · ٤٫٢ ميغابايت/ث",
    pause: "إيقاف",
    installed: "تم التثبيت",
    installedDesc: "Whisper large-v3 turbo جاهز للاستخدام.",
    installFailed: "توقف التنزيل",
    installFailedDesc: "انقطع الاتصال. حاول مرة أخرى ليُستأنف من حيث توقف.",
    retry: "حاول مرة أخرى",
    settings: "تخطيط الإعدادات",
    appearance: "المظهر",
    appearanceDesc: "مظهر Scribely Studio على هذا الحاسوب.",
    theme: "السمة",
    themeDesc: "«النظام» يتبع إعداد حاسوبك.",
    system: "النظام",
    light: "فاتح",
    dark: "داكن",
    closeToTray: "التشغيل في علبة النظام",
    closeToTrayDesc: "إغلاق النافذة يخفيها بدل إنهاء البرنامج.",
    states: "الحالة الفارغة والخطأ والتحميل",
    boundaries: "حدود الأخطاء",
    crash: "عطِّل هذا الجزء",
    repair: "اعرضه من جديد",
    backToChat: "العودة إلى المحادثة",
    emptyTitle: "لا توجد محادثات بعد",
    emptyDesc: "ابدأ محادثة لنسخ نصك أو ترجمته أو تلخيصه.",
    newChat: "محادثة جديدة",
    errorDesc: "تعذّر على Scribely Studio قراءة الملف. تأكد أنه ملف صوتي ثم حاول مرة أخرى.",
    overlays: "الطبقات العائمة",
    openDialog: "فتح نافذة",
    dialogTitle: "إعادة تسمية المحادثة",
    dialogDesc: "اختر اسمًا تتعرف عليه لاحقًا.",
    openAlert: "حذف المحادثة",
    alertTitle: "هل تريد حذف هذه المحادثة؟",
    alertDesc: "ستُحذف المحادثة ورسائلها من هذا الحاسوب. لا يمكن التراجع عن ذلك.",
    openMenu: "خيارات",
    copy: "نسخ النص",
    export: "تصدير كملف Word",
    pin: "تثبيت في الأعلى",
    openPopover: "التفاصيل",
    popTitle: "النموذج",
    popDesc: "Gemini 2.5 Flash سريع ومنخفض التكلفة.",
    showToast: "إظهار إشعار",
    toastText: "تم نسخ النص",
    patterns: "أنماط المحادثة والقوائم",
    chipTask: "تصحيح",
    chipTask2: "ترجمة",
    attachAudio: "درس الفقه ١٢.mp3",
    attachAudioMeta: "MP3 · ٢٤ ميغابايت",
    attachPaste: "بسم الله، الفصل الأول…",
    attachPasteMeta: "ملصق · ١٬٢٤٠ كلمة",
    attachRemove: "إزالة",
    chipNew: "مهمة جديدة",
    compare: "المقارنة بالنص الأصلي",
    saveWord: "الحفظ بصيغة Word",
    answerActions: "إجراءات",
    navModel: "النموذج",
    navUpdates: "التحديثات",
    varLanguage: "اللغة",
    varInsert: "إدراج اللغة",
    optPersian: "الفارسية",
    optEnglish: "الإنجليزية",
    swatchLabel: "اللون",
    swatchTeal: "أزرق مخضر",
    swatchAmber: "كهرماني",
    swatchRose: "وردي",
    misc: "أخرى",
    shortcut: "اختصار",
  },
} as const;

type Copy = { [K in keyof (typeof COPY)["en"]]: string };

const params = new URLSearchParams(window.location.search);

function initialTheme(): "light" | "dark" {
  const p = params.get("theme");
  if (p === "light" || p === "dark") return p;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function initialLang(): UiLang {
  const p = params.get("lang");
  return isUiLang(p) ? p : "en";
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xs font-medium text-muted-foreground uppercase">{title}</h2>
      <div className={cn("rounded-lg border border-border bg-background p-card", className)}>{children}</div>
    </section>
  );
}

function Row({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <span className="text-xs text-muted-foreground">{label}</span>}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const SWATCHES: { name: string; className: string }[] = [
  { name: "background", className: "bg-background" },
  { name: "card", className: "bg-card" },
  { name: "muted", className: "bg-muted" },
  { name: "accent", className: "bg-accent" },
  { name: "secondary", className: "bg-secondary" },
  { name: "sidebar", className: "bg-sidebar" },
  { name: "primary", className: "bg-primary" },
  { name: "success", className: "bg-success" },
  { name: "warning", className: "bg-warning" },
  { name: "info", className: "bg-info" },
  { name: "destructive", className: "bg-destructive" },
  { name: "foreground", className: "bg-foreground" },
  { name: "muted-fg", className: "bg-muted-foreground" },
  { name: "border", className: "bg-border" },
  { name: "input", className: "bg-input" },
  { name: "ring", className: "bg-ring" },
];

function Colors() {
  return (
    <div className="grid grid-cols-4 gap-3 lg:grid-cols-8">
      {SWATCHES.map((s) => (
        <div key={s.name} className="flex flex-col gap-1">
          <div className={cn("h-10 rounded-md border border-border", s.className)} />
          <span dir="ltr" className="truncate text-start font-mono text-xs text-muted-foreground">
            {s.name}
          </span>
        </div>
      ))}
    </div>
  );
}

function Typography({ c }: { c: Copy }) {
  const sizes = [
    { cls: "text-2xl", label: "24 · 2xl" },
    { cls: "text-lg", label: "18 · lg" },
    { cls: "text-base", label: "16 · base" },
    { cls: "text-sm", label: "14 · sm" },
    { cls: "text-xs", label: "12 · xs" },
  ];
  return (
    <div className="flex flex-col gap-3">
      {sizes.map((s) => (
        <div key={s.cls} className="flex items-baseline gap-4">
          <span dir="ltr" className="w-20 shrink-0 text-start font-mono text-xs text-muted-foreground">
            {s.label}
          </span>
          <span className={cn(s.cls, "truncate")}>{c.sample}</span>
        </div>
      ))}
      <Separator />
      <div className="flex flex-wrap gap-6 text-base">
        <span className="font-normal">400 {c.sample.split(" ")[0]}</span>
        <span className="font-medium">500 {c.sample.split(" ")[0]}</span>
        <span className="font-semibold">600 {c.sample.split(" ")[0]}</span>
        <span className="text-muted-foreground">muted</span>
        <span className="font-mono text-sm">agy --version</span>
      </div>
    </div>
  );
}

function Buttons({ c }: { c: Copy }) {
  const variants = ["default", "secondary", "outline", "ghost", "destructive", "link"] as const;
  return (
    <div className="flex flex-col gap-4">
      <Row label="variant">
        {variants.map((v) => (
          <Button key={v} variant={v}>
            {v === "destructive" ? <Trash2 /> : v === "default" ? <Check /> : null}
            {v === "default" ? c.save : v === "destructive" ? c.delete : v}
          </Button>
        ))}
      </Row>
      <Row label="size: sm 32 · default 36 · lg 40">
        <Button size="sm">
          <Plus />
          {c.newChat}
        </Button>
        <Button>
          <Plus />
          {c.newChat}
        </Button>
        <Button size="lg">
          <Plus />
          {c.newChat}
        </Button>
        <Button variant="outline">
          {c.open}
          <ArrowRight data-icon="inline-end" className="rtl:rotate-180" />
        </Button>
      </Row>
      <Row label="state: disabled · loading">
        <Button disabled>
          <Check />
          {c.disabled}
        </Button>
        <Button variant="outline" disabled>
          {c.disabled}
        </Button>
        <Button loading>
          <Check />
          {c.loading}
        </Button>
        <Button variant="outline" loading>
          <Download />
          {c.loading}
        </Button>
        <Button size="icon" variant="outline" loading aria-label={c.loading}>
          <Download />
        </Button>
      </Row>
      <Row label="icon (IconButton: tooltip + aria-label)">
        <IconButton label={c.copy} size="icon-sm">
          <Copy />
        </IconButton>
        <IconButton label={c.more}>
          <Settings />
        </IconButton>
        <IconButton label={c.newChat} variant="outline" shortcut="Ctrl+N">
          <Plus />
        </IconButton>
        <IconButton label={c.save} variant="default" size="icon-lg">
          <Mic />
        </IconButton>
        <IconButton label={c.delete} variant="ghost" className="text-destructive hover:text-destructive">
          <Trash2 />
        </IconButton>
      </Row>
    </div>
  );
}

function Badges({ c }: { c: Copy }) {
  return (
    <div className="flex flex-col gap-4">
      <Row label="Badge">
        <Badge>{c.tip}</Badge>
        <Badge variant="secondary">{c.tip}</Badge>
        <Badge variant="outline">{c.tip}</Badge>
        <Badge variant="success">{c.ready}</Badge>
        <Badge variant="warning">{c.needsUpdate}</Badge>
        <Badge variant="info">{c.working}</Badge>
        <Badge variant="destructive">{c.failed}</Badge>
      </Row>
      <Row label="StatusBadge">
        <StatusBadge status="success">{c.ready}</StatusBadge>
        <StatusBadge status="warning">{c.needsUpdate}</StatusBadge>
        <StatusBadge status="running">{c.working}</StatusBadge>
        <StatusBadge status="info">{c.tip}</StatusBadge>
        <StatusBadge status="error">{c.failed}</StatusBadge>
        <StatusBadge status="neutral">{c.draft}</StatusBadge>
      </Row>
    </div>
  );
}

function Forms({ c }: { c: Copy }) {
  const [volume, setVolume] = React.useState([60]);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="flex flex-col gap-6">
        <Field>
          <FieldLabel htmlFor="kit-name">{c.name}</FieldLabel>
          <Input id="kit-name" placeholder={c.namePh} />
          <FieldDescription>{c.nameHelp}</FieldDescription>
        </Field>
        <Field data-invalid="true">
          <FieldLabel htmlFor="kit-key">{c.key}</FieldLabel>
          <Input id="kit-key" dir="ltr" defaultValue="AIza-1234" aria-invalid />
          <FieldError>{c.keyError}</FieldError>
        </Field>
        <Field>
          <FieldLabel htmlFor="kit-search">{c.searchPh}</FieldLabel>
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput id="kit-search" placeholder={c.searchPh} />
            <InputGroupAddon align="inline-end">
              <Kbd>Ctrl+K</Kbd>
            </InputGroupAddon>
          </InputGroup>
        </Field>
        <Row label="Input: sm · default · disabled">
          <Input size="sm" placeholder={c.namePh} className="w-48" />
          <Input placeholder={c.namePh} className="w-48" />
          <Input disabled placeholder={c.disabled} className="w-48" />
        </Row>
        <Field>
          <FieldLabel htmlFor="kit-notes">{c.notes}</FieldLabel>
          <Textarea id="kit-notes" placeholder={c.notesPh} />
        </Field>
      </div>
      <div className="flex flex-col gap-6">
        <Field>
          <FieldLabel>{c.language}</FieldLabel>
          <Select defaultValue="fa">
            <SelectTrigger className="w-56">
              <Languages />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">{c.english}</SelectItem>
              <SelectItem value="fa">{c.persian}</SelectItem>
              <SelectItem value="ar">{c.arabic}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field orientation="horizontal">
          <Label htmlFor="kit-auto">{c.autoCorrect}</Label>
          <Switch id="kit-auto" defaultChecked />
        </Field>
        <Row label="Switch: on · off · sm · disabled">
          <Switch defaultChecked aria-label="on" />
          <Switch aria-label="off" />
          <Switch size="sm" defaultChecked aria-label="sm" />
          <Switch disabled aria-label="disabled" />
        </Row>
        <Row label="Checkbox: on · off · mixed · disabled">
          <Label>
            <Checkbox defaultChecked />
            {c.autoCorrect}
          </Label>
          <Checkbox aria-label="off" />
          <Checkbox checked="indeterminate" aria-label="mixed" />
          <Checkbox disabled aria-label="disabled" />
        </Row>
        <Field>
          <FieldLabel>{c.style}</FieldLabel>
          <RadioGroup defaultValue="tidy" className="flex gap-4">
            {(["tidy", "classic", "simple"] as const).map((v) => (
              <Label key={v} className="font-normal">
                <RadioGroupItem value={v} />
                {c[v]}
              </Label>
            ))}
          </RadioGroup>
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>{c.volume}</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{volume[0]}%</span>
          </div>
          <Slider value={volume} onValueChange={setVolume} max={100} step={1} aria-label={c.volume} />
        </Field>
      </div>
    </div>
  );
}

function Toggles({ c }: { c: Copy }) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Row label="Toggle · ToggleGroup">
          <Toggle aria-label="bold" defaultPressed>
            <Bold />
          </Toggle>
          <ToggleGroup type="multiple" variant="outline" spacing={0} defaultValue={["italic"]}>
            <ToggleGroupItem value="bold" aria-label="bold">
              <Bold />
            </ToggleGroupItem>
            <ToggleGroupItem value="italic" aria-label="italic">
              <Italic />
            </ToggleGroupItem>
            <ToggleGroupItem value="underline" aria-label="underline">
              <Underline />
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" variant="outline" size="sm" defaultValue="system">
            <ToggleGroupItem value="system">{c.system}</ToggleGroupItem>
            <ToggleGroupItem value="light">
              <Sun />
              {c.light}
            </ToggleGroupItem>
            <ToggleGroupItem value="dark">
              <Moon />
              {c.dark}
            </ToggleGroupItem>
          </ToggleGroup>
        </Row>
        <Tabs defaultValue="general">
          <TabsList>
            <TabsTrigger value="general">{c.general}</TabsTrigger>
            <TabsTrigger value="audio">{c.audio}</TabsTrigger>
            <TabsTrigger value="advanced" disabled>
              {c.advanced}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="general" className="text-muted-foreground">
            {c.tabBody}
          </TabsContent>
        </Tabs>
      </div>
      <Tabs defaultValue="audio">
        <TabsList variant="line">
          <TabsTrigger value="general">{c.general}</TabsTrigger>
          <TabsTrigger value="audio">
            <FileAudio />
            {c.audio}
          </TabsTrigger>
          <TabsTrigger value="advanced">{c.advanced}</TabsTrigger>
        </TabsList>
        <TabsContent value="audio" className="text-muted-foreground">
          {c.tabBody}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CardsAlerts({ c }: { c: Copy }) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{c.cardTitle}</CardTitle>
          <CardDescription dir="ltr" className="text-start">
            {c.cardDesc}
          </CardDescription>
          <CardAction>
            <StatusBadge status="success">{c.ready}</StatusBadge>
          </CardAction>
        </CardHeader>
        <CardContent className="text-muted-foreground">{c.cardBody}</CardContent>
        <CardFooter className="justify-end">
          <Button variant="ghost" size="sm">
            {c.cancel}
          </Button>
          <Button size="sm">
            {c.open}
            <ArrowRight data-icon="inline-end" className="rtl:rotate-180" />
          </Button>
        </CardFooter>
      </Card>
      <div className="flex flex-col gap-3">
        <Alert variant="info">
          <Sparkles />
          <AlertTitle>{c.alertInfo}</AlertTitle>
          <AlertDescription>{c.alertInfoDesc}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline">
              {c.install}
            </Button>
          </AlertAction>
        </Alert>
        <Alert variant="success">
          <Check />
          <AlertTitle>{c.alertOk}</AlertTitle>
        </Alert>
        <Alert variant="warning">
          <Sparkles />
          <AlertTitle>{c.alertWarn}</AlertTitle>
          <AlertDescription>{c.alertWarnDesc}</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <Sparkles />
          <AlertTitle>{c.alertErr}</AlertTitle>
          <AlertDescription>{c.alertErrDesc}</AlertDescription>
        </Alert>
      </div>
    </div>
  );
}

const KIT_START = Date.now();

function ProgressKit({ c }: { c: Copy }) {
  return (
    <div className="flex flex-col gap-4">
      <Row label="Speech-to-text progress line: the model name stays whole in RTL">
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <bdi>
            <SttProgressText p={{ stage: "live", model: "Gemini Transcribe Live 1", state: "listening", percent: 0, mic: true }} />
          </bdi>
          <bdi>
            <SttProgressText
              p={{ stage: "live", model: "Gemini Transcribe Live 1", state: "listening", percent: 40, waitingSecs: 12 }}
            />
          </bdi>
          <bdi className="text-warning">
            <SttProgressText p={{ stage: "live", model: "Gemini Transcribe Live 1", state: "retrying", percent: 0, attempt: 2 }} />
          </bdi>
        </div>
      </Row>
      <Row label="RunStatus: one plain line outside the answer card, one look per step; RunDone for a moment at the end">
        <div className="flex w-full flex-col">
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "prepare" }} />
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "upload", model: "M", key: "K", percent: 42 }} />
          <RunStatus
            startedAt={KIT_START}
            writing
            progress={{ stage: "upload", model: "M", key: "K", percent: 7, part: 2, parts: 3 }}
          />
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "transcribe", model: "M" }} />
          <RunStatus startedAt={KIT_START} writing progress={{ stage: "transcribe", model: "M" }} />
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "retry", model: "M", key: "K", attempt: 2 }} />
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "wait", model: "M", until: KIT_START + 30_000 }} />
          <RunStatus startedAt={KIT_START} writing={false} progress={{ stage: "local", model: "M", percent: 65 }} />
          <RunStatus startedAt={KIT_START} writing={false} />
          <RunStatus startedAt={KIT_START} writing={false} tool="read_file" />
          <RunStatus startedAt={KIT_START} writing />
          <RunDone />
        </div>
      </Row>
      <Row label="RunNote: how a run ended (destructive, warning, muted), in the same place">
        <div className="flex w-full flex-col gap-3">
          <RunNote
            tone="destructive"
            icon={<CircleAlert />}
            title={c.failed}
            actions={<Button variant="outline" size="sm">{c.retry}</Button>}
          >
            <p className="text-muted-foreground">{c.installFailedDesc}</p>
          </RunNote>
          <RunNote tone="warning" icon={<TriangleAlert />} title={c.alertWarnDesc} />
          <RunNote icon={<CircleStop />} title={c.working} />
        </div>
      </Row>
      <Row label="Progress: 0 · 40 · 100 · unknown · tones">
        <div className="grid w-full grid-cols-2 gap-4 md:grid-cols-4">
          <Progress value={0} />
          <Progress value={40} />
          <Progress value={100} tone="success" />
          <Progress value={null} />
          <Progress value={70} tone="warning" />
          <Progress value={55} tone="destructive" />
        </div>
      </Row>
      <div className="grid gap-3 md:grid-cols-3">
        <TaskCard
          icon={<Download />}
          title={c.downloading}
          status="running"
          statusLabel={c.working}
          progress={41}
          meta={c.downloadMeta}
          actions={<Button variant="outline" size="sm">{c.pause}</Button>}
        />
        <TaskCard icon={<Check />} title={c.installed} description={c.installedDesc} status="success" statusLabel={c.ready} progress={100} />
        <TaskCard
          icon={<Upload />}
          title={c.installFailed}
          description={c.installFailedDesc}
          status="error"
          statusLabel={c.failed}
          progress={63}
          actions={<Button variant="outline" size="sm">{c.retry}</Button>}
        />
      </div>
    </div>
  );
}

function SettingsKit({ c }: { c: Copy }) {
  return (
    <div className="flex flex-col gap-3">
      <SettingsSection title={c.appearance} description={c.appearanceDesc}>
        <SettingsRow
          label={c.theme}
          description={c.themeDesc}
          control={
            <ToggleGroup type="single" variant="outline" size="sm" defaultValue="system">
              <ToggleGroupItem value="system">{c.system}</ToggleGroupItem>
              <ToggleGroupItem value="light">{c.light}</ToggleGroupItem>
              <ToggleGroupItem value="dark">{c.dark}</ToggleGroupItem>
            </ToggleGroup>
          }
        />
        <SettingsRow
          label={c.closeToTray}
          description={c.closeToTrayDesc}
          htmlFor="kit-tray"
          control={<Switch id="kit-tray" defaultChecked />}
        />
        <SettingsRow label={c.name} htmlFor="kit-name-2" stacked control={<Input id="kit-name-2" placeholder={c.namePh} />} />
        <SettingsRow label={c.disabled} description={c.closeToTrayDesc} disabled control={<Switch disabled />} />
      </SettingsSection>
      <SettingsDetails title={c.closeToTray}>
        <SettingsRow flush label={c.closeToTray} description={c.closeToTrayDesc} control={<Switch aria-label={c.closeToTray} />} />
      </SettingsDetails>
    </div>
  );
}

function States({ c }: { c: Copy }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="rounded-lg border border-dashed border-border">
        <EmptyState
          icon={<Sparkles />}
          title={c.emptyTitle}
          description={c.emptyDesc}
          action={
            <Button>
              <Plus />
              {c.newChat}
            </Button>
          }
        />
      </div>
      <div className="rounded-lg border border-dashed border-border">
        <ErrorState description={c.errorDesc} onRetry={() => toast(c.retry)} />
      </div>
      <div className="flex flex-col gap-6 rounded-lg border border-dashed border-border p-6">
        <LoadingState variant="list" rows={3} />
        <LoadingState variant="text" rows={3} />
      </div>
    </div>
  );
}

function ConfirmDemo({ c, defaultOpen }: { c: Copy; defaultOpen: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Trash2 />
        {c.openAlert}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="destructive"
        icon={<Trash2 />}
        title={c.alertTitle}
        description={c.alertDesc}
        confirmLabel={c.delete}
        cancelLabel={c.cancel}
        // Waits a moment so the kit shows the button's loading state.
        onConfirm={() => new Promise<void>((resolve) => setTimeout(resolve, 800))}
      />
    </>
  );
}

/** The question before a recording is thrown away, with a 47-minute sample. */
function DiscardRecordingDemo({ defaultOpen }: { defaultOpen: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Trash2 />
        {t("stt.record.discard")}
      </Button>
      <DiscardRecordingDialog
        open={open}
        onOpenChange={setOpen}
        seconds={47 * 60}
        onConfirm={() => new Promise<void>((resolve) => setTimeout(resolve, 800))}
      />
    </>
  );
}

function Boom(): React.ReactNode {
  throw new Error("Sample render error from the UI Kit");
}

function Boundaries({ c }: { c: Copy }) {
  const [broken, setBroken] = React.useState(false);
  const sample = { error: new Error("Sample render error from the UI Kit") };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex rounded-lg border border-dashed border-border">
        <SectionErrorFallback {...sample} onBack={() => toast(c.backToChat)} />
      </div>
      <div className="flex flex-col gap-4">
        <MessageErrorCard {...sample} />
        <div className="flex rounded-lg border border-dashed border-border">
          <LiveSessionErrorFallback {...sample} />
        </div>
        <ErrorDetails error="not_found: `agy` was not found in PATH. Install the Antigravity CLI or enter its full path in Settings." />
        <ErrorBoundary resetKeys={[broken]} fallback={(caught) => <MessageErrorCard {...caught} />}>
          {broken ? <Boom /> : null}
        </ErrorBoundary>
        <Row>
          <Button variant="outline" onClick={() => setBroken((b) => !b)}>
            {broken ? c.repair : c.crash}
          </Button>
        </Row>
      </div>
    </div>
  );
}

function Overlays({ c, open }: { c: Copy; open: string | null }) {
  return (
    <Row>
      <Dialog defaultOpen={open === "dialog"}>
        <DialogTrigger asChild>
          <Button variant="outline">{c.openDialog}</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{c.dialogTitle}</DialogTitle>
            <DialogDescription>{c.dialogDesc}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="kit-rename">{c.name}</FieldLabel>
            <Input id="kit-rename" defaultValue={c.cardTitle} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{c.cancel}</Button>
            </DialogClose>
            <Button>
              <Check />
              {c.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog defaultOpen={open === "dialog-window"}>
        <DialogTrigger asChild>
          <Button variant="outline">{c.openDialog} (window)</Button>
        </DialogTrigger>
        <DialogContent size="window">
          <DialogHeader className="h-14 shrink-0 justify-center border-b border-border px-6">
            <DialogTitle>{c.dialogTitle}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-page">
            <DialogDescription>{c.dialogDesc}</DialogDescription>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDemo c={c} defaultOpen={open === "alert"} />
      <DiscardRecordingDemo defaultOpen={open === "discard"} />

      <DropdownMenu defaultOpen={open === "menu"} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            {c.openMenu}
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          <DropdownMenuLabel>{c.cardTitle}</DropdownMenuLabel>
          <DropdownMenuItem>
            <Copy />
            {c.copy}
            <DropdownMenuShortcut>Ctrl+C</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Download />
            {c.export}
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem checked>{c.pin}</DropdownMenuCheckboxItem>
          <DropdownMenuItem disabled>{c.disabled}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">
            <Trash2 />
            {c.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Popover defaultOpen={open === "popover"}>
        <PopoverTrigger asChild>
          <Button variant="outline">{c.openPopover}</Button>
        </PopoverTrigger>
        <PopoverContent>
          <PopoverHeader>
            <PopoverTitle>{c.popTitle}</PopoverTitle>
            <PopoverDescription>{c.popDesc}</PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>

      <Tooltip defaultOpen={open === "tooltip"}>
        <TooltipTrigger asChild>
          <Button variant="ghost">{c.shortcut}</Button>
        </TooltipTrigger>
        <TooltipContent>
          {c.newChat} <Kbd>Ctrl+N</Kbd>
        </TooltipContent>
      </Tooltip>

      <Button variant="secondary" onClick={() => toast.success(c.toastText)}>
        {c.showToast}
      </Button>
    </Row>
  );
}

function Patterns({ c }: { c: Copy }) {
  const [task, setTask] = React.useState("a");
  const [compare, setCompare] = React.useState(true);
  const [nav, setNav] = React.useState("model");
  const [option, setOption] = React.useState("fa");
  const [swatch, setSwatch] = React.useState("teal");
  return (
    <div className="flex flex-col gap-4">
      <Row label="Chip (quiet, primary, outline choices)">
        <Chip>
          <Languages />
          {c.chipTask2}
        </Chip>
        <Chip tone="primary">
          <Plus />
          {c.chipNew}
        </Chip>
        <div role="tablist" className="flex gap-2">
          <Chip tone="outline" role="tab" aria-selected={task === "a"} onClick={() => setTask("a")}>
            {c.chipTask}
          </Chip>
          <Chip tone="outline" role="tab" aria-selected={task === "b"} onClick={() => setTask("b")}>
            {c.chipTask2}
          </Chip>
        </div>
      </Row>
      <Row label="AttachmentCard (above the message box text)">
        <AttachmentCard
          icon={<AudioLines />}
          title={c.attachAudio}
          meta={c.attachAudioMeta}
          onRemove={() => toast(c.attachRemove)}
          removeLabel={c.attachRemove}
        />
        <AttachmentCard
          icon={<TextQuote />}
          title={c.attachPaste}
          meta={c.attachPasteMeta}
          onOpen={() => toast(c.attachPaste)}
          openLabel={c.attachPaste}
          onRemove={() => toast(c.attachRemove)}
          removeLabel={c.attachRemove}
        />
      </Row>
      <Row label="MessageAction · Chip with a menu (the row under an answer)">
        <MessageAction label={c.copy}>
          <Copy />
        </MessageAction>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <MessageAction label={c.saveWord}>
              <Download />
            </MessageAction>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>{c.saveWord}</DropdownMenuItem>
            <DropdownMenuItem>{c.export}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Chip>
              {c.answerActions}
              <ChevronDown className="size-3" />
            </Chip>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            <DropdownMenuItem onSelect={() => setCompare((v) => !v)}>
              <GitCompareArrows />
              {c.compare}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <MessageAction label={c.compare} active={compare} onClick={() => setCompare((v) => !v)}>
          <GitCompareArrows />
        </MessageAction>
      </Row>
      <div className="grid gap-4 md:grid-cols-3">
        <Row label="NavItem">
          <nav className="flex w-48 flex-col gap-1">
            <NavItem icon={<Cpu />} active={nav === "model"} onClick={() => setNav("model")}>
              {c.navModel}
            </NavItem>
            <NavItem icon={<RefreshCw />} dot active={nav === "updates"} onClick={() => setNav("updates")}>
              {c.navUpdates}
            </NavItem>
          </nav>
        </Row>
        <Row label="OptionRow">
          <div role="radiogroup" aria-label={c.varLanguage} className="flex w-48 flex-col gap-1">
            {(["fa", "en"] as const).map((id) => (
              <OptionRow key={id} selected={option === id} onClick={() => setOption(id)}>
                <span>{id === "fa" ? c.optPersian : c.optEnglish}</span>
                {option === id && <Check className="size-4 text-primary" />}
              </OptionRow>
            ))}
          </div>
        </Row>
        <Row label="VariableChip · SwatchPicker">
          <VariableChip label={c.varLanguage} token="{{language}}" hint={c.varInsert} onInsert={() => toast(c.varInsert)} />
          <SwatchPicker
            label={c.swatchLabel}
            value={swatch}
            onChange={setSwatch}
            swatches={[
              { id: "teal", label: c.swatchTeal, className: "bg-primary" },
              { id: "amber", label: c.swatchAmber, className: "bg-warning" },
              { id: "rose", label: c.swatchRose, className: "bg-destructive" },
            ]}
          />
        </Row>
      </div>
    </div>
  );
}

function Misc({ c }: { c: Copy }) {
  return (
    <Row>
      <Kbd>Ctrl+B</Kbd>
      <Kbd>Esc</Kbd>
      <Spinner />
      <Skeleton className="h-4 w-32" />
      <Separator orientation="vertical" className="h-6" />
      <span className="text-sm text-muted-foreground">{c.shortcut}</span>
    </Row>
  );
}

export default function UiKit() {
  const [theme, setTheme] = React.useState<"light" | "dark">(initialTheme);
  const [lang, setLang] = React.useState<UiLang>(initialLang);
  const open = params.get("open");
  const c: Copy = COPY[lang];
  const dir = lang === "en" ? "ltr" : "rtl";

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    useApp.getState().updateSettings({ theme });
  }, [theme]);

  React.useEffect(() => {
    void setUiLanguage(lang);
  }, [lang]);

  return (
    <DirectionProvider dir={dir}>
      <TooltipProvider>
        <div className="flex h-full flex-col bg-background text-foreground">
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-page py-3">
            <span className="text-sm font-semibold">Scribely Studio · {c.title}</span>
            <div className="flex items-center gap-2">
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={theme}
                onValueChange={(v) => v && setTheme(v as "light" | "dark")}
              >
                <ToggleGroupItem value="light" aria-label={c.light}>
                  <Sun />
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label={c.dark}>
                  <Moon />
                </ToggleGroupItem>
              </ToggleGroup>
              <ToggleGroup type="single" variant="outline" size="sm" value={lang} onValueChange={(v) => isUiLang(v) && setLang(v)}>
                <ToggleGroupItem value="en">EN</ToggleGroupItem>
                <ToggleGroupItem value="fa">فا</ToggleGroupItem>
                <ToggleGroupItem value="ar">عر</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>
          <PageBody className="bg-sidebar">
            <PageHeader title={c.title} description={c.subtitle} />
            <Section title={c.colors}>
              <Colors />
            </Section>
            <Section title={c.type}>
              <Typography c={c} />
            </Section>
            <Section title={c.buttons}>
              <Buttons c={c} />
            </Section>
            <Section title={c.badges}>
              <Badges c={c} />
            </Section>
            <Section title={c.forms}>
              <Forms c={c} />
            </Section>
            <Section title={c.toggles}>
              <Toggles c={c} />
            </Section>
            <Section title={c.cards}>
              <CardsAlerts c={c} />
            </Section>
            <Section title={c.progress}>
              <ProgressKit c={c} />
            </Section>
            <Section title={c.settings} className="border-0 bg-transparent p-0">
              <SettingsKit c={c} />
            </Section>
            <Section title={c.states} className="p-0 border-0 bg-transparent">
              <States c={c} />
            </Section>
            <Section title={c.boundaries}>
              <Boundaries c={c} />
            </Section>
            <Section title={c.overlays}>
              <Overlays c={c} open={open} />
            </Section>
            <Section title={c.patterns}>
              <Patterns c={c} />
            </Section>
            <Section title={c.misc}>
              <Misc c={c} />
            </Section>
          </PageBody>
        </div>
        <Toaster position={dir === "rtl" ? "bottom-left" : "bottom-right"} dir={dir} />
      </TooltipProvider>
    </DirectionProvider>
  );
}
