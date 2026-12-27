# Scribely Studio

Scribely Studio یک برنامهٔ دسکتاپ (Tauri 2 + React 19 + Tailwind v4 + shadcn/ui) برای کار با متن و صوت فارسی، عربی و انگلیسی است. کارهای متنی را با **Antigravity CLI (`agy`)** انجام می‌دهد و برای تبدیل صوت به متن چند موتور دارد. رابط کاربری انگلیسی، فارسی و عربی است و در تنظیمات عوض می‌شود.

## کارهایی که می‌کند

- **تصحیح متن** گفتار به نوشتار (از جمله تصحیح کتابی درس‌های حوزوی)، با نمای مقایسهٔ واژه به واژه.
- **رونویسی صوت** از فایل یا میکروفون، با `agy`، کلیدهای Gemini (از جمله Gemini Transcribe Live 1 برای نوشتن همزمان)، Whisper روی Groq یا مدل محلی بدون اینترنت (Whisper، Cohere Transcribe یا مدل‌های سبک TinyASR برای فارسی، عربی و انگلیسی).
- **ترجمه** و **خلاصه‌سازی**، پرسش آزاد دربارهٔ پاسخ‌ها و وظیفه‌های سفارشی با پرامپت دلخواه.
- **خروجی** پاسخ‌ها به Word (`.docx`)، PDF، متن و Markdown با پشتیبانی کامل راست‌به‌چپ.

## نصب

1. آخرین نسخه را از [صفحهٔ Releases](https://github.com/MR-MOKHTAR/agy-shell/releases) بگیرید: لینوکس `.deb`، `.rpm` یا `.AppImage` و ویندوز `.exe` یا `.msi`. برنامه پس از نصب خودش را به‌روز می‌کند.
   تا نسخهٔ 0.6.8 نام برنامه AgyShell بود. اگر آن را دارید، از داخل خودش به‌روز کنید یا نسخهٔ تازه را روی آن نصب کنید؛ نسخهٔ تازه جای آن می‌نشیند و گفتگوها، تنظیمات، کلیدها و مدل‌های دانلودشده سر جایشان می‌مانند.
2. اگر `agy` نصب نیست، برنامه در صفحهٔ «اتصال به agy» آن را دانلود و نصب می‌کند و ورود به حساب را هم از همان‌جا انجام می‌دهد. تبدیل صوت با Gemini، Groq یا موتور محلی به `agy` نیازی ندارد.

## توسعه

پیش‌نیازها: Node 22، pnpm و Rust (stable). روی لینوکس کتابخانه‌های Tauri هم لازم است:

```bash
sudo apt-get install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev libxdo-dev libasound2-dev
```

```bash
pnpm install
pnpm dev            # فقط رابط کاربری در مرورگر؛ agy شبیه‌سازی می‌شود (صفحهٔ UI Kit: /?ui-kit)
pnpm tauri dev      # برنامهٔ دسکتاپ کامل
pnpm tauri build    # ساخت بستهٔ نصب
```

## آزمون‌ها و بررسی‌ها

```bash
pnpm lint           # نگهبان سیستم طراحی (scripts/check-ui.mjs)
pnpm typecheck
pnpm test           # آزمون‌های Vitest
pnpm build
cd src-tauri && cargo test
```

همین بررسی‌ها در GitHub Actions (`.github/workflows/ci.yml`) روی هر push و pull request اجرا می‌شوند. انتشار نسخه فقط از `build.yml` و با push به `main` است.

## مستندات

- [`AGENTS.md`](AGENTS.md): ساختار پروژه، فرمان‌های Tauri و قراردادها (فارسی).
- [`docs/design-system.md`](docs/design-system.md): سیستم طراحی و قواعد رابط کاربری.
- پرامپت‌های پیش‌فرض: [`src/lib/tasks.ts`](src/lib/tasks.ts) و [`src/lib/prompts/`](src/lib/prompts/).

## مجوز

Copyright (C) 2026 Mokhtar Mohammadi

Scribely Studio نرم‌افزار آزاد است و با مجوز [GNU General Public License نسخهٔ ۳ یا جدیدتر](LICENSE) (`GPL-3.0-or-later`) منتشر می‌شود؛ می‌توانید آن را با همین مجوز پخش کنید یا تغییر دهید. برنامه **بدون هیچ ضمانتی** عرضه می‌شود. تا نسخهٔ 0.6.7 مجوز برنامه MIT بود و آن نسخه‌ها همچنان با MIT در دسترس‌اند؛ دلیل تغییر، کتابخانهٔ [TinyASR](https://github.com/dkaraush/tinyasr) است که با GPL-3.0-or-later منتشر شده.

مجوز مدل‌های دانلودی، موتورها، فونت‌ها و کتابخانه‌ها در [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) آمده است.
