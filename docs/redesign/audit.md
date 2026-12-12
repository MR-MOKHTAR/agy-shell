# Redesign audit — agy-shell (phase 1)

Branch `redesign/design-system`, based on PR #16 (`claude/live-view-roomy`) so the live-view,
composer and engine-menu work from that PR is kept. Measured on commit `49a4471`.

## Stack today
- Tailwind **v4.3.5** (`@tailwindcss/vite`) — already v4, so no upgrade is needed.
- shadcn CLI 4.x, style `radix-nova`, `"rtl": true` in `components.json`, `DirectionProvider` in `App.tsx`.
- `radix-ui`, `lucide-react`, `cva`, `clsx` + `tailwind-merge` (`cn`), `sonner`, `motion`, `zustand`.
- i18n: `react-i18next` with `en` / `fa` / `ar` (1,358–1,430 keys each); `<html lang dir>` is set in `src/i18n/index.ts`.
  Only a few hard-coded strings remain (4 follow-up prompt presets in `AssistantMessage.tsx`; native language names, which are correct as literals).
- Fonts: Vazirmatn (fontsource, local) + **Geist** for Latin. Inter is not installed yet.
- Theme: own `useApplyTheme` (System/Light/Dark, `.dark` class) + **6 colour palettes** (GitHub, Dracula, Catppuccin, Nord, One, Neutral) chosen in Appearance, defined as hex values in `index.css`. `next-themes` is a dependency but unused.
- UI scale setting (85–140 %) that changes the root font size.
- No ESLint or other linter is configured; `pnpm build` runs `tsc` + Vite and passes.
- Window: 1240×800, minimum **960×620**, frameless (`WindowControls`).

## Screens and surfaces
| Area | Files |
| --- | --- |
| Title bar | `AppHeader`, `WindowControls`, `QuotaIndicator` (popover), update buttons |
| Sidebar | `Sidebar`, `sidebar/SidebarHeader`, `SidebarNav`, `ChatsSidebarSection` (search, pin, archive, colour groups), `SidebarCollapsedRail`, `SidebarGroupHeader`, `SidebarSectionHeader` |
| Chat | `ChatView` (empty state + `AgySetupCard`), `chat/UserMessage`, `chat/AssistantMessage` (markdown, diff, CLI details, quick actions, export), `LiveSessionView`, `diff-view`, `markdown` |
| Composer | `Composer`, `TaskPicker`, `LanguagePicker`, `ModelPicker`, `ModelSelect`, `SttEnginePicker`, `SttModelPicker`, `RecordBar`, `Attachments`, `Chip` |
| Settings (modal, 8 tabs) | `SettingsDialog`, `settings/ModelTab`, `SttTab`, `AgyTab`, `AppearanceTab`, `PromptsTab`, `BackupTab`, `UpdatesTab`, `AdvancedTab`, `settings/shared` |
| agy setup flows | `AgySetupDialog` (install / sign in / sign out / update), `AgyInstallPanel`, `AgyTerminal`, `AgySetupCard`, `AgyUpdateConfirmDialog`, `LogoutConfirmDialog` |
| App update | `AppUpdateDialog`, `update/UpdateParts` |
| First run | `SplashScreen`, `LanguageOnboarding`, `Backdrop` |

shadcn components present (25): alert-dialog, badge, button, card, collapsible, dialog, direction, dropdown-menu, empty, input, kbd, label, popover, scroll-area, select, separator, sheet, sonner, spinner, switch, tabs, textarea, toggle, toggle-group, tooltip.

## Inconsistencies found (counts over `src/**/*.tsx`)
- **Font sizes:** 21 different sizes. Besides `text-xs` (189) / `text-sm` (82) / `text-base` (11) there are 17 arbitrary ones: `text-[0.6875rem]` ×30, `text-[0.7rem]` ×21, `text-[0.8125rem]` ×6, `text-[0.625rem]` ×5, `text-[11px]`, `text-[0.72rem]`, `text-[0.68rem]`, `text-[1.0625rem]` … Body text is 12 px in most places instead of 14 px.
- **Weights:** 400 / 500 / 600 plus `font-bold` ×5 and `font-light` ×1.
- **Radius:** `rounded-sm/md/lg/xl/2xl/full`, `rounded-[0.5rem]` ×14, `rounded-[min(var(--radius-md),10px)]`, `…12px)` — base `--radius` is 0.85 rem (13.6 px), not 8 px.
- **Control heights:** `h-7` ×18, `h-8` ×11, `h-9` ×7, `h-10`, `h-12` — buttons and inputs differ per screen.
- **Spacing:** 276 half-step spacings (`p-1.5`, `gap-2.5`, `py-3.5` …) off the 4 px grid.
- **Arbitrary values:** 326 `[…]` classes (many are legitimate `data-[state]` variants; ~120 are sizes, colours, grid rows, radius, shadow).
- **Colours:** 59 hex/rgb literals in TSX (mostly palette swatches in `Backdrop.tsx` / `AppearanceTab`), 36 raw Tailwind palette classes (`text-emerald-500`, `bg-amber-…`) instead of semantic tokens; no `info` token; `success`/`warning` have no `-foreground`.
- **Shadows/effects:** shadows on cards and bubbles (`--card-shadow`, `shadow-sm`, `shadow-2xl`), glow shadows, `backdrop-blur`, glass surfaces.
- **Inline styles:** 31 `style={…}` (15 in `AppearanceTab`, 5 in `LanguageOnboarding`).
- **Physical direction:** 17 `left-*` / `right-*` (mostly positioned icons inside inputs) — the rest already uses logical classes.
- **Motion:** durations 100 / 150 / 160 / 200 / 300 / 320 / 400 ms; `prefers-reduced-motion` is only partly respected.
- **Icons:** sizes 3 / 3.5 / 4 / 4.5 / 5 mixed; several icon-only buttons have no tooltip or `aria-label`.
- **States:** loading/empty/error states exist for some views only (models, quota) and look different each time.

## Plan
1. **Foundation** — rewrite `index.css` tokens in OKLCH (neutral grays + teal primary, success/warning/info with foregrounds, one `--radius` = 8 px), type scale 12/14/16/18/24, control heights 32/36/40, motion 150–200 ms with reduced-motion; add Inter (fontsource, local) for Latin, keep Vazirmatn for fa/ar with taller line-height; keep System/Light/Dark and sync the Tauri window theme; `AppShell` with shadcn `Sidebar` (collapsible) and `PageHeader`; write `docs/design-system.md` and a `CLAUDE.md` with UI rules; add ESLint (there is no linter yet) with rules that block hex colours, arbitrary values and left/right classes in feature code.
2. **Component kit** — restyle the existing 25 shadcn components to the tokens, add the missing ones (sidebar, skeleton, progress, alert, radio-group, checkbox, slider, avatar, table if needed) and app components (`PageHeader`, `EmptyState`, `SettingsRow`, `SettingsSection`, `StatusBadge`, `TaskCard`, `IconButton` with tooltip, `ErrorState`, `LoadingState`); dev-only UI Kit page; **stop for screenshots**.
3. **Screens** — title bar + shell, sidebar, chat + composer, settings (as a full page inside the shell instead of a modal), setup/update dialogs, onboarding.
4. **Verify** — light/dark × LTR/RTL at 960×620, greps, lint, typecheck, build, before/after screenshots.

## Decisions taken (can be changed)
- **Colour palettes:** the 6 palettes conflict with "neutral surfaces + one teal brand colour". Default plan: the new teal theme becomes the only theme and the palette picker is removed from Appearance (System/Light/Dark stays). If the user wants to keep the palettes, they can stay as optional accent themes mapped onto the same tokens.
- **UI scale** setting stays (it scales rem-based tokens, so it fits the system).
- **Settings** move from a modal to a page inside the shell; `Ctrl+,` still opens it.
