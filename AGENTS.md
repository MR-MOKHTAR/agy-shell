# AgyShell — راهنمای ایجنت

یک اپ دسکتاپ **Tauri 2 + React 19 + Tailwind v4 + shadcn/ui** که فقط رابط گرافیکی برای
**Antigravity CLI (`agy`)** است و ظاهر و تجربه‌ی کاربری آن بر پایه‌ی سیستم طراحی **Paik** ساخته شده است.
خود `agy` جداگانه روی سیستم نصب می‌شود؛ این برنامه آن را در حالت headless اجرا و خروجی را استریم می‌کند.

## کاربردها
- تصحیح متنی که از گفتار به نوشتار تبدیل شده (با نمای مقایسه/Diff واژه‌ای سازگار با فارسی)
- رونویسی فایل صوتی
- ترجمه (با انتخاب زبان مقصد یا زبان سفارشی)
- خلاصه‌سازی + پرسش آزاد (ادامه‌ی مکالمه با `--conversation`) + وظایف سفارشی با پرامپت دلخواه

## ساختار
| مسیر | توضیح |
| --- | --- |
| `src-tauri/src/agy.rs` | اجرای `agy` با `--output-format stream-json`، پشتیبانی `--conversation`، استریم رویدادها با `tauri::ipc::Channel`، توقف (SIGINT → KILL روی process group)، `agy models`، `--version`، `get_quota` (اجرای `agy -p /usage --output-format json` بدون مصرف توکن)، `get_account_info` (خواندن صرفاً آخرین خط `applyAuthResult: email=..., authMethod=...` از تازه‌ترین لاگ محلی `agy` در `~/.gemini/antigravity-cli/log/` — حداکثر ۱۵ فایل و کمتر از ۲۰MB — بدون خواندن یا برگرداندن هیچ محتوای دیگری)، `check_agy_update` (بررسی آخرین نسخه از مانیفست رسمی `https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/<platform>.json` با تایم‌اوت ۱۰ ثانیه)، جستجوی `%LOCALAPPDATA%\agy\bin` در ویندوز و `~/.local/bin` در یونیکس، خواندن/نوشتن فایل متنی + تست‌های واحد و یکپارچه |
| `src-tauri/src/pty.rs` | ترمینال شبه‌واقعی (PTY) درون‌برنامه‌ای با `portable-pty` (`pty_start`، `pty_write`، `pty_resize`، `pty_kill`) با فرمان‌های ثابت و ایمن برای چهار جریان نصب (`install`: فقط به‌عنوان مرجع؛ رابط کاربری از `install.rs` استفاده می‌کند)، ورود (`agy acp --login`)، خروج (`logout`: اجرای TUI تعاملی `agy` بدون آرگومان در پوشه‌ی اختصاصی `~/.agyshell/logout` برای دستور `/logout`) و به‌روزرسانی (`agy update`)، به همراه فرمان `probe_account_tui` (اجرای غیرتهاجمی TUI در `~/.agyshell/probe` تا حداکثر ۱۵ ثانیه برای خواندن `<email> (<plan>)` از سرصفحه و بستن با دو بار `Ctrl+C`)، استریم UTF-8 از ترد جداگانه، و خاتمه دادن به پردازه هنگام بسته شدن یا خروج از برنامه + تست واحد |
| `src-tauri/src/install.rs` | نصب‌کنندهٔ داخلی `agy` (فرمان‌های `install_agy` با استریم رویداد از `tauri::ipc::Channel` و `install_agy_cancel`) که همان مراحل اسکریپت‌های رسمی را بدون PowerShell/bash انجام می‌دهد: خواندن مانیفست رسمی (`version`/`url`/`sha512`) → دانلود با `ureq` (rustls/ring، پروکسی از متغیرهای محیطی) با نمایش پیشرفت/سرعت، تایم‌اوت اتصال ۲۰ ثانیه، تشخیص توقف دانلود پس از ۴۵ ثانیه، ۴ تلاش خودکار با ادامهٔ دانلود از همان نقطه (`Range`) و فایل نیمه‌کاره در `~/.cache/agyshell/downloads` یا `%LOCALAPPDATA%\AgyShell\downloads` → بررسی SHA-512 → استخراج `antigravity` از `.tar.gz` (`flate2` + `tar`) → جایگزینی اتمیک در `~/.local/bin/agy` یا `%LOCALAPPDATA%\agy\bin\agy.exe` → اجرای غیرالزامی `agy install`؛ خطاها با کد (`network`، `stalled`، `http`، `checksum`، `write`، …) و نام میزبان برگردانده می‌شوند + تست‌های واحد و یکپارچه با سرور HTTP محلی (و تست `--ignored` نصب واقعی در پوشهٔ موقت) |
| `src-tauri/src/skills.rs` | جاسازی مهارت `bookish-correction` در زمان کامپایل (`include_str!`)، فرمان `ensure_skills` برای نصب/به‌روزرسانی خودکار در `~/.agents/skills/bookish-correction/` با نشانگر هش `.agyshell-managed` (بدون بازنویسی مهارت دستی کاربر) + ۴ تست واحد |
| `src-tauri/resources/skills/bookish-correction/` | فایل‌های مهارت تصحیح کتابی (`SKILL.md` + ۹ ماژول مرجع در `references/`) که از Paik گرفته شده و همراه برنامه بسته‌بندی می‌شود |
| `src-tauri/src/export/` | ماژول خروجی فایل (`mod.rs`، `docx.rs`، `pdf.rs`، `rtl.rs`): تولید مستقیم فایل Word (`.docx`) به‌صورت OOXML (پاراگراف‌ها و جدول‌های راست‌به‌چپ، فونت و اندازهٔ complex-script، تفکیک جهت در جمله‌های ترکیبی فارسی/انگلیسی)، تولید PDF با مرورگرهای خانوادهٔ Chromium در حالت headless (`--headless=new --print-to-pdf` با تایم‌اوت ۹۰ ثانیه و `CREATE_NO_WINDOW` در ویندوز؛ جستجوی خودکار Edge/Chrome در ویندوز، Chrome/Edge/Chromium در مک، و `google-chrome`/`chromium`/`microsoft-edge`/`brave-browser` روی `PATH`، `/usr/bin`، `/snap/bin` و `/opt/google/chrome/chrome` در لینوکس) همراه با جاسازی فونت‌های `Vazirmatn-Regular.ttf` و `Vazirmatn-Bold.ttf` (`src-tauri/resources/fonts/`) به‌صورت data URL و قاعدهٔ `@page`، فرمان‌های `export_docx`، `export_text` (با UTF-8 BOM و CRLF در ویندوز)، `temp_export_path` (ساخت مسیر موقت یکتا در `<temp>/AgyShell/` + پاکسازی فایل‌های قدیمی‌تر از ۷ روز در شروع برنامه با `cleanup_temp_exports`)، `export_pdf` و `pdf_browser_available` + تست‌های واحد |
| `src-tauri/src/lib.rs` | ثبت پلاگین‌ها (opener, dialog, clipboard-manager)، مدیریت وضعیت `AgyState` و `PtyState`، پاکسازی خروجی‌های موقت قدیمی هنگام راه‌اندازی (`export::cleanup_temp_exports`)، ثبت فرمان‌ها (از جمله `install_agy`، `install_agy_cancel`، `export_docx`، `export_text`، `temp_export_path`، `export_pdf`، `pdf_browser_available`، `ensure_skills`، `get_account_info`، `check_agy_update` و فرمان‌های `pty_*`) و پاکسازی نشست‌های PTY هنگام خروج از برنامه |
| `scripts/mock-agy.sh` | اسکریپت شبیه‌ساز `agy` (خروجی NDJSON) برای تست استریم، ابزارها، stdin، خطا و توقف بدون نصب واقعی |
| `public/icon.svg` | لوگوی مونوگرام «AS» برنامه (مورد استفاده در `Logo` در `src/components/TaskIcon.tsx`، اسپلش `index.html` و تولید آیکون‌های Tauri با `pnpm tauri icon public/icon.svg`) |
| `src/lib/prompts/` | قالب‌ها و دستورالعمل‌های پرامپت Paik برای ترجمه (`translate.template.md` و `translate-language-{fa,ar,ur,en}.md`)، رونویسی (`transcribe.template.md` و `transcribe-style-{tidy,classic,simple,light}.md`) و خلاصه‌سازی (`summarize.template.md`) |
| `src/lib/tasks.ts` | **پرامپت‌های پیش‌فرض** (`DEFAULT_TASKS`, `LEGACY_DEFAULT_PROMPTS`, `DEFAULT_PREAMBLE`, `FOLLOW_UP_TASK`)، موتور قالب با بخش‌های اختیاری `[[ ... ]]` و متغیرهای `{{text}} {{file}} {{file_name}} {{language}} {{translation_rules}} {{transcribe_rules}} {{date}}`، شیوه‌های رونویسی (`transcribeStyle`: `tidy`/`classic`/`simple`/`light`)، گزینهٔ تصحیح کتابی خودکار پس از رونویسی (`autoCorrect`، خاموش به‌صورت پیش‌فرض) و کمکی ترجمه‌ی متن وظیفه‌ها (`taskText`) |
| `src/lib/store.ts` | وضعیت zustand (persist در localStorage با کلید `agyshell-v2`، نسخه ۶ با مهاجرت خودکار شناسه‌های تم قدیمی به `github` و پرامپت‌های دست‌نخورده): تنظیمات (از جمله `quickTranslateLanguage` برای آخرین زبان ترجمه‌ی سریع و تنظیمات خروجی فایل `exportFont`، `exportFontSize`، `exportJustify`، `lastExportDir`، `lastExportFormat`)، ۶ تم رنگی روشن/تیره (`github`, `dracula`, `catppuccin`, `nord`, `one`, `neutral`)، وظیفه‌ها، گفتگوها و پیام‌ها (از جمله فراداده‌ی `quickAction` روی `ChatMessage`)، گروه‌های رنگی |
| `src/lib/agy.ts` | پل frontend↔Rust؛ پارس رویدادهای `init` / `step_update` / `result`، ادامه‌ی گفتگو با `--conversation`، اجرای اقدام‌های سریع «قدم بعدی» (`runQuickAction` با `fresh: true` و `quickAction` در `executeTurn` بدون بازنویسی `conversationId` گفتگو و با پشتیبانی خودکار از `autoCorrect` پس از رونویسی)، فراخوانی `ensure_skills` و افزودن پوشه‌ی مهارت به `addDirs` برای وظیفه‌ی `correct` / `bookish-correction`، فراخوانی `check_agy_update` و فرمان‌های `pty_*`؛ حالت mock برای پیش‌نمایش در مرورگر |
| `src/hooks/use-agy-status.ts` | وضعیت زنده `agy` (نسخه، مسیر، وضعیت ورود به حساب `signedIn`، اطلاعات حساب `account` شامل ایمیل و نوع ورود، نام پلن `accountPlan` از `probe_account_tui` حداکثر یک‌بار در هر نشست و پس از ورود موفق، به‌روزرسانی `update`، مدل‌ها، سهمیه و دیالوگ راه‌اندازی `setupDialogKind`) |
| `src/components/AgyTerminal.tsx` | ترمینال تعاملی مبتنی بر `@xterm/xterm` (+ `addon-fit` و `addon-web-links` با باز کردن لینک‌ها از طریق `openUrl`) با تم تیره هم‌خوان با Jade، جهت همیشگی LTR، فونت `--font-mono`، `stripAnsi` و `extractLoginUrl` (پیوستن خطوط شکستهٔ URL در PTY و باز کردن یک‌باره در مرورگر) |
| `src/components/AgyInstallPanel.tsx` | پنل نصب داخل `AgySetupDialog`: فهرست ۴مرحله‌ای (اطلاعات نسخه، دانلود، بررسی سلامت، نصب و پیکربندی)، نوار پیشرفت با حجم، سرعت و زمان باقی‌مانده، پیام اتصال کند/تلاش دوباره، متن خطای بومی‌شده بر اساس کد خطا (`installFailureText`)، فرمان نصب دستی رسمی با دکمهٔ کپی هنگام خطا و گزارش جزئیات جمع‌شونده |
| `src/components/AgySetupDialog.tsx` | مودال یکپارچه برای چهار جریان درون‌برنامه‌ای بدون نیاز به ترمینال سیستم: **نصب** (`install`: نصب‌کنندهٔ داخلی `install_agy` از طریق `AgyInstallPanel` + بررسی مجدد، مدل‌ها، سهمیه و مهارت‌ها + پیشنهاد اتصال به حساب)، **ورود به حساب** (`login`: `agy acp --login` + باز کردن خودکار مرورگر و دکمه‌های «باز کردن صفحه‌ی ورود»/«کپی لینک» + راهنمای ۳مرحله‌ای و کادر چسباندن کد/URL با دکمهٔ «چسباندن»/«تأیید» + بررسی هر ۳ ثانیه با `get_quota` و بستن خودکار پس از موفقیت، ترمینال جمع‌شده زیر «نمایش جزئیات»)، **خروج از حساب** (`logout`: اجرای TUI در `~/.agyshell/logout` + فهرست ۳مرحله‌ای + انتظار برای `? for shortcuts` پس از مرحلهٔ «Signing in...» + دو بار `ESC` برای بستن پنل‌ها + ارسال `/logout` و `Enter` + پاسخ به تأیید احتمالی + تشخیص موفقیت از خروجی یا نظرسنجی ۲ثانیه‌ای `get_quota` پس از ارسال دستور + دو بار `Ctrl+C` و دکمهٔ «ورود به حساب دیگر» در همان دیالوگ + تایم‌اوت ۶۰ ثانیه با باز شدن خودکار ترمینال) و **به‌روزرسانی** (`update`: `agy update` + بررسی مجدد نسخه و پنهان کردن نشان) |
| `src/components/LogoutConfirmDialog.tsx` | دیالوگ تأیید (`AlertDialog`) برای «خروج از حساب» (فراخوانی‌شده از صفحه‌ی «اتصال به agy» و پاپ‌اور سهمیه) |
| `src/components/AgySetupCard.tsx` | کارت اقدام نصب/اتصال به حساب برای نمایش در صفحه‌ی خالی گفتگو و صفحه‌ی تنظیمات «اتصال به agy» (در پیش‌نمایش مرورگر به‌عنوان خطا نمایش داده نمی‌شود) |
| `src/lib/quota.ts` | تایپ‌ها و توابع کمکی سهمیه‌ی مصرف، نگاشت مدل به گروه سهمیه و محاسبه‌ی زمان ریست |
| `src/lib/theme.ts` | اعمال تم روشن/تیره/سیستم و مقیاس متن (`uiScale`) بدون `next-themes` |
| `src/lib/rtl.ts` | تبدیل اعداد فارسی (`fa`)، تشخیص جهت، قالب‌بندی حجم و زمان |
| `src/lib/io.ts` | دیالوگ فایل، کلیپ‌بورد (`copyText`، `readClipboardText`)، ذخیره و ورود/صدور JSON |
| `src/lib/export/` | مدل بلوکی خنثی از DOM رندرشدهٔ پاسخ (`docmodel.ts`: `readDocument`، `toText`، `toPrintHtml` با سرصفحه‌ی عنوان و تاریخ، جهت خودکار `lang`/`dir` و جای‌نگهدار `/*AGY_FONTS*/`) و منطق ذخیره/خروجی پاسخ (`exporting.ts`: ذخیره به‌صورت `.docx`/`.pdf`/`.txt`/`.md` با دیالوگ ذخیره، «باز کردن در Word» از طریق فایل موقت `<temp>/AgyShell/` با توست و اقدام «ذخیره‌ی دائمی…»، توست موفقیت با دکمه‌های «باز کردن» و «نمایش در پوشه»، تشخیص خطای قفل‌بودن فایل، و جایگزین پنجره‌ی چاپ سیستم از طریق `iframe` پنهان با فونت‌های `woff2` بسته‌بندی‌شدهٔ Vazirmatn یا چاپ مستقیم وب‌ویو با `@media print` در نبود مرورگر Chromium یا در پیش‌نمایش مرورگر) |
| `src/components/Backdrop.tsx` | فهرست ۶ تم رسمی با نسخه‌های روشن و تیره و پالت‌های مات و خوانا در `src/index.css` (`github` پیش‌فرض، `dracula`، `catppuccin`، `nord`، `one`، `neutral`) و همگام‌سازی صفت `data-backdrop` |
| `src/components/AppHeader.tsx` | نوار عنوان بدون حاشیه (`WindowControls`)، وضعیت `agy`، قرص سهمیه‌ی مصرف، تغییر تم و دکمه‌ی تنظیمات با آیکون چرخ‌دنده |
| `src/components/QuotaIndicator.tsx` | قرص سهمیه‌ی مصرف و پاپ‌اور جزئیات در هدر؛ به‌روزرسانی فقط بر پایه‌ی رویدادها (شروع برنامه، پس از هر اجرا، تغییر مدل، زمان ریست بعدی و به‌روزرسانی دستی) |
| `src/components/Sidebar.tsx` | نوار کناری جمع‌شونده (`Ctrl+B`) با نمایش صرفاً لوگو در سرصفحه، آرشیو گفتگوها، جستجو، فیلتر، سنجاق و گروه‌های رنگی |
| `src/components/ChatView.tsx` | فضای گفتگو با اسکرول هوشمند، ناوبری نقاط پیام‌ها، و `Composer` جمع‌شونده |
| `src/components/Composer.tsx` | کادر نوشتن با `TaskPicker`، `LanguagePicker`، `ModelPicker` (مدل + سطح تفکر) و پیوست صوت |
| `src/components/chat/*` | `UserMessage` (از جمله برچسب تک‌خطی فشرده برای اقدام‌های سریع با پرش به پاسخ مرجع و دکمه‌ی «نمایش متن») و `AssistantMessage` (کارت پاسخ خوانا، Markdown، Diff واژه‌ای فارسی، دکمه‌ی دوتکهٔ ذخیره/خروجی `.docx`/`.pdf`/`.txt`/`.md` + «باز کردن در Word» و میانبر `Ctrl+S`، کشوی جزئیات CLI، ردیف اقدام‌های سریع «قدم بعدی» با دکمه‌ی دوتکهٔ ترجمه و پیشنهادهای پیگیری) |
| `src/components/SettingsDialog.tsx` | پوسته‌ی دیالوگ تنظیمات با نوار ناوبری کناری ۶ صفحه‌ای (مدل و پاسخ `model`، اتصال به agy `agy`، ظاهر `appearance`، وظیفه‌ها `prompts`، پشتیبان‌گیری `backup`، پیشرفته `advanced`) |
| `src/components/settings/*` | صفحات تنظیمات (`ModelTab.tsx`، `AgyTab.tsx`، `AppearanceTab.tsx` شامل کارت «خروجی فایل» با کومبوباکس فونت Word، اندازهٔ فونت و ترازبندی دوطرفه، `PromptsTab.tsx`، `BackupTab.tsx`، `AdvancedTab.tsx`) و کامپوننت‌های مشترک (`shared.tsx`) |
| `src/components/ui/*` | کامپوننت‌های shadcn با سطوح مات و مجزا (`surface-dialog` / `surface-floating`) (RTL) |

## قراردادها
- رابط کاربری **فارسی و RTL** است (`<html dir="rtl">` + `DirectionProvider`).
- پنجره بدون حاشیه (`decorations: false`) با کنترل‌های سفارشی در `AppHeader`.
- برای ورودی/خروجی متنی همیشه `dir="auto"` و برای عبارات انگلیسی/پرچم‌ها `<bdi dir="ltr">` بگذارید.
- کلاس‌های منطقی Tailwind (`ms-*`, `ps-*`, `start-*`, `end-*`) به‌جای چپ/راست.
- پرامپت‌های بیش از ۹۶KB از طریق stdin (`--input-format stream-json`) فرستاده می‌شوند.

## فرمان‌ها
```bash
pnpm install
pnpm tauri dev      # اجرای برنامه‌ی دسکتاپ
pnpm dev            # فقط پیش‌نمایش UI در مرورگر (agy شبیه‌سازی می‌شود)
pnpm build          # بررسی TypeScript و ساخت باندل با code-splitting
pnpm tauri build    # ساخت بسته‌ی نهایی
cd src-tauri && cargo test
```
