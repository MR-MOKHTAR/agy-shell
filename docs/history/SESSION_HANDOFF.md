# گزارش جلسه و ادامه‌ی کار

> این فایل برای ادامه‌ی کار در یک جلسه‌ی جدید نوشته شده است. در جلسه‌ی جدید (با workspace
> `/home/mtr/tauri-apps/AgyShell`) کافی است بگویید:
> **«فایل docs/SESSION_HANDOFF.md و AGENTS.md را بخوان و کار را ادامه بده.»**
>
> رونوشت کامل گفتگوی قبلی در `.agy-session/transcript.jsonl` است (در git نادیده گرفته می‌شود).

## درخواست اصلی کاربر
ساخت یک اپ با Tauri + React + Tailwind + shadcn/ui با ظاهر و تجربه‌ی کاربری مشابه اپ دسکتاپ **Paik** (`/home/mtr/Paik/desktop`) که Antigravity CLI (`agy`) را اجرا کند تا: متن تبدیل‌شده از صوت را تصحیح کند، صوت را رونویسی کند، متن را ترجمه و خلاصه کند و مکالمه‌ی پیوسته داشته باشد. `agy` جداگانه نصب می‌شود و برنامه فقط آن را اجرا می‌کند و خروجی را نمایش می‌دهد؛ پرامپت‌ها و تنظیمات کاملاً قابل ویرایش و جایگزینی هستند.

## انجام‌شده ✅
- **بک‌اند Rust (`src-tauri/src/agy.rs`)**:
  - `detect_agy`, `list_models`, `run_agy` (`spawn_run` با `Sink` تست‌پذیر، خواندن خطی بایت‌محور، مهلت تخلیه برای pipeها، پشتیبانی `--conversation` برای ادامه‌ی گفتگو), `cancel_agy`, `read_text_file`, `write_text_file`, `file_info`.
  - اسکریپت شبیه‌ساز [scripts/mock-agy.sh](file:///home/mtr/tauri-apps/AgyShell/scripts/mock-agy.sh) و **۱۳ تست خودکار Rust** (`cargo test` همگی پاس): نسخه/مدل، استریم، ابزارها، خطا، کرش، خطوط غیر-JSON، پرامپت بزرگ از stdin، توقف با SIGINT و fallback به KILL.
  - تنظیمات پنجره‌ی بدون حاشیه (`decorations: false`) و مجوزهای پنجره در `tauri.conf.json` و `capabilities/default.json`.
- **طراحی مجدد کامل فرانت‌اند با ظاهر دقیق Paik**:
  - سیستم ۶ پالت OKLCH و ۶ پس‌زمینه‌ی علمی/هنری (`شفق`, `کاغذی`, `فیروزه`, `زمردی`, `شب پرستاره`, `ساده`)، سطوح شیشه‌ای، SplashScreen و مدیریت تم بدون `next-themes` (۰ خطای کنسول).
  - هدر بدون حاشیه (`AppHeader` + `WindowControls`)، سایدبار جمع‌شونده (`Sidebar`) با آرشیو گفتگوها، جستجو، فیلتر، سنجاق و گروه‌های رنگی.
  - فضای گفتگوی متمرکز (`ChatView`)، کامپوزر جمع‌شونده (`Composer`)، `TaskPicker`، `LanguagePicker`، `ModelPicker` (مدل‌های `agy` + ۶ سطح تفکر با میله‌های سیگنال)، پیوست صوت و drag & drop.
  - کارت‌های پیام (`UserMessage` + `AssistantMessage`) با Markdown زنده (باز کردن لینک‌ها در Tauri با `opener`)، Diff واژه‌ای سازگار با حروف فارسی (بدون شکستن اتصالات حروف)، کشوی جزئیات CLI (فرمان، توکن‌ها، ابزارها، پرامپت، stderr) و پیشنهادهای پیگیری.
  - دیالوگ تنظیمات دو‌ستونه (`SettingsDialog`): اتصال و اجرای `agy`، گالری ۶ پس‌زمینه و ظاهر، ویرایشگر کامل پرامپت‌ها + پیش‌متن عمومی + صدور/ورود JSON.
- **آیکون سفارشی**: طراحی [public/icon.svg](file:///home/mtr/tauri-apps/AgyShell/public/icon.svg) و تولید همه‌ی آیکون‌های پلتفرم در `src-tauri/icons` با `pnpm tauri icon`.
- **بهینه‌سازی بیلد**: code-splitting و lazy loading برای `SettingsDialog`، `Markdown` و `DiffView` (باندل اصلی ۲۴۲KB، بدون هیچ خطا یا هشداری در `pnpm build`).
- **تست ظاهری کامل در مرورگر**: بررسی حالت روشن/تیره، تعویض زنده پس‌زمینه‌ها، استریم، Diff فارسی، جزئیات CLI، انتخابگر مدل و تنظیمات با **۰ خطای کنسول**.

## کارهای باقی‌مانده ⏭️
1. **وقتی `agy` واقعی روی سیستم نصب و احراز هویت شد**:
   - اجرای `pnpm tauri dev` و تست واقعی تصحیح، ترجمه، ادامه‌ی گفتگو (`--conversation`) و **رونویسی صوت** (بررسی اینکه `agy` فایل صوتی را با ابزار خواندن فایل می‌پذیرد و تنظیم پرامپت رونویسی یا `--add-dir`/مجوزها در صورت نیاز).
   - تست عملی با اسکریپت `scripts/mock-agy.sh` در حالت دسکتاپ (قرار دادن مسیر کامل آن در فیلد «مسیر فایل اجرایی agy» در تنظیمات).
2. (اختیاری) ساخت بسته‌ی نهایی با `pnpm tauri build` و بررسی آن روی سیستم هدف.

## نکات فنی مهم دربارهٔ agy headless
- اجرا: `agy -p "<prompt>" --output-format stream-json [--model] [--effort] [--mode] [--print-timeout] [--conversation] [--add-dir]`
- رویدادها: `init` → `step_update` (با `text_delta` برای `agent_response`، و `tool_info` برای ابزارها) → `result` (`status`: SUCCESS/ERROR/CANCELED/INTERRUPTED…، `response`، `usage`، `duration_seconds`).
- مجوزها در headless خودکار soft-deny می‌شوند مگر `--dangerously-skip-permissions` یا قوانین `permissions.allow` در `~/.gemini/antigravity-cli/settings.json`.
- قبل از استفاده باید یک بار `agy` تعاملی اجرا و احراز هویت شود.
