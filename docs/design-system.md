# Scribely Studio design system

The single source of truth for how Scribely Studio looks. Read this before you change any UI.

- Tokens live in `src/styles/tokens.css` (CSS variables + Tailwind `@theme inline`).
- Primitives live in `src/components/ui` (shadcn/ui, style `radix-nova`, `rtl: true`).
- App building blocks live in `src/components/app` (AppShell, PageHeader, EmptyState, SettingsRow, StatusBadge, TaskCard …).
- Screens are built **only** from those two folders. Anything used twice becomes a component.
- `pnpm lint` runs `scripts/check-ui.mjs`, which fails on the patterns forbidden below.

## Principles

Minimal and calm, in the spirit of Linear and Raycast. Users are not technical, so every screen has one clear primary action, plain wording and visible feedback.

- Neutral gray surfaces, 1px borders, little color.
- Teal is the only brand color, used sparingly: the primary action, focus ring, active nav item, progress.
- Shadows only on floating layers (popover, menu, dialog, toast). Cards use a border.
- No gradients, glass, glow or decorative blur.

## Color tokens

All colors are OKLCH CSS variables defined for `:root` (light) and `.dark`. Use them through Tailwind utilities (`bg-card`, `text-muted-foreground`, `border-border` …), never as raw values.

| Token | Use |
| --- | --- |
| `background` / `foreground` | App canvas and body text |
| `card` / `card-foreground` | Bordered panels |
| `popover` / `popover-foreground` | Menus, popovers, dialogs |
| `primary` / `primary-foreground` | The one main action, active states |
| `secondary` / `secondary-foreground` | Secondary buttons |
| `muted` / `muted-foreground` | Quiet fills, helper text |
| `accent` / `accent-foreground` | Hover and selected rows |
| `destructive` / `destructive-foreground` | Delete, errors |
| `success`, `warning`, `info` (+ `-foreground`) | Status badges, alerts, toasts |
| `border`, `input`, `ring` | Lines, field borders, focus ring |
| `sidebar-*` | Sidebar surface, its accent and border |
| `chart-1…5` | Charts only |
| `tag-indigo`, `tag-emerald`, `tag-amber`, `tag-rose`, `tag-sky`, `tag-violet` | The colour dot of a chat folder, nothing else |
| `terminal`, `terminal-foreground`, `terminal-border` (+ `--terminal-*` ANSI colours) | The sign-in terminal, which stays dark in both themes. `AgyTerminal` reads the `--terminal-*` variables for xterm |

Brand teal (`--primary`):

| Theme | Value | On-primary text | Contrast |
| --- | --- | --- | --- |
| Light | `oklch(0.52 0.1 182)` | white | 5.17 : 1 |
| Dark | `oklch(0.75 0.12 180)` | `oklch(0.18 0.03 182)` | 8.86 : 1 |

Every text pair (foreground on its surface, muted text, status colors) passes WCAG AA (≥ 4.5 : 1). Field borders are intentionally quieter than 3 : 1; the focus ring is the strong signal.

## Typography

- Latin: **Inter** (variable). Persian and Arabic: **Vazirmatn** (variable). Code: Geist Mono. All bundled through `@fontsource`, no CDN.
- `--font-ui` puts Inter first in LTR and Vazirmatn first in RTL (`:root[dir=rtl]`).
- RTL text gets a slightly taller line-height (the `--lh-*` variables).
- To set one script's font whatever the UI language (the first-run language cards), use `font-latin` (Inter) or `font-arabic` (Vazirmatn), never an inline `fontFamily`.

| Class | Size | Use |
| --- | --- | --- |
| `text-xs` | 12px | Captions, badges, shortcuts |
| `text-sm` | 14px | Body text, controls (default) |
| `text-base` | 16px | Section titles, emphasised body |
| `text-lg` | 18px | Page and dialog titles |
| `text-2xl` | 24px | Large display text only (welcome screen, big numbers) |

Weights: `font-normal` 400, `font-medium` 500, `font-semibold` 600. No other sizes or weights exist; the defaults were reset so `text-xl`, `font-bold` and friends do nothing.

## Spacing and sizing

4px grid (Tailwind's default spacing scale). Named roles:

| Utility | Value | Use |
| --- | --- | --- |
| `p-page` | 24px | Page padding |
| `gap-section` | 24px | Between sections |
| `p-card` | 16px | Inside a card |
| `gap-2` | 8px | Between related controls |
| `h-control-sm` | 32px | Small control |
| `h-control` | 36px | Default control |
| `h-control-lg` | 40px | Large control |

Avoid half steps (`gap-1.5`, `py-2.5`) in feature code.

## Radius, elevation, motion

- One `--radius` (8px). `rounded-sm`/`md`/`lg`/`xl` derive from it; `rounded-lg` is the default for cards and controls, `rounded-full` for pills and avatars.
- `shadow-overlay` is the only shadow, for floating layers.
- `panel` is the bordered card surface (radius, 1px border, `bg-card`) for settings groups and boxed content. Prefer `SettingsSection` or `Card` where they fit.
- Motion: 150–200ms with `ease-out`. The global `prefers-reduced-motion` rule turns animation off; keep heavy motion behind `motion-safe:`.

## Theme

- System / Light / Dark, chosen in Settings → General → Appearance and saved between launches (`settings.theme` in the store).
- `src/lib/theme.ts` sets the `.dark` class on `<html>` and calls `getCurrentWindow().setTheme()` so the native window follows.
- Dark mode uses the `.dark` class (`@custom-variant dark`), never `prefers-color-scheme` in components.

## Direction and language

- English (LTR), Persian and Arabic (RTL) through react-i18next (`src/i18n/locales/{en,fa,ar}.json`, with English as the fallback language). Every UI string goes through `t()`.
- `<html lang dir>` follows the current language; `DirectionProvider` feeds Radix.
- Use logical utilities only: `ms-* me-* ps-* pe-* start-* end-* text-start text-end border-s border-e rounded-s rounded-e`. Never `ml- mr- pl- pr- left- right- text-left text-right`.
- Icons that point somewhere (chevrons, arrows, "back", panel toggles) get `rtl:rotate-180`.
- The window controls stay physically on the right (`TitleBar`, `dir="ltr"` on the outer bar only).

## Components

Primitives (`src/components/ui`) follow shadcn's API with our tokens: `Button` sizes `sm` 32 / `default` 36 / `lg` 40 and matching `icon-*` sizes, variants `default` (primary), `secondary`, `outline`, `ghost`, `destructive`, `link`, and a `loading` prop. `DialogContent` takes `size`: `default` (448px), `lg` (672px), `xl` (768px) or `window` (1024×736px, fixed height, no padding: a header over parts that scroll on their own, as in Settings). `Progress` takes `tone` (`primary`, `success`, `warning`, `destructive`, `muted`) and `value={null}` for unknown length.

App components (`src/components/app`):

| Component | Purpose |
| --- | --- |
| `AppShell` | Title bar + collapsible sidebar + content area |
| `TitleBar` | Draggable frameless window bar with start / center / end slots |
| `PageHeader`, `PageBody` | Page title, description, actions; padded page body |
| `EmptyState`, `ErrorState`, `LoadingState` | The three non-data states of any data view |
| `SettingsSection`, `SettingsRow` | Settings layout: label + description + control. The row is container-aware: side by side when the section is wide, stacked when it is narrow. `stacked` always stacks (wide controls such as a textarea), `flush` drops the row padding inside a card that already has it |
| `SettingsDetails` | Expandable group for secondary settings. Set `defaultOpen` to show existing overrides. |
| `StatusBadge` | success / warning / info / error / neutral pill with icon |
| `TaskCard` | A long-running task with progress, status and actions |
| `IconButton` | Icon-only button that always has a tooltip and aria-label |
| `Chip` | Quiet toolbar button that reads as text until hovered (the pickers under the message box); `tone="primary"`, `tone="outline"` (a bordered chip that shows `aria-selected`/`aria-pressed`), `shape="icon"` |
| `ConfirmDialog` | The one "are you sure?" dialog: title, description, a verb on the confirm button, `tone="destructive"` for deleting, optional `secondaryAction` ("Save" in "Discard changes?"). Cancel has focus first. An async `onConfirm` keeps it open with a spinner; throwing keeps it open |
| `ErrorBoundary` | Catches a render error in its subtree. Fallbacks: `ErrorFallback` (whole app), `SectionErrorFallback` (a page or panel), `DialogErrorFallback` (inside a dialog, with Back), `MessageErrorCard` (one chat message). Each offers Try again and Copy details; pass `resetKeys` to retry when the data changes |
| `ErrorDetails` | A collapsible "Details" block under an error message, for the raw text a user can copy for a bug report |
| `MessageAction` | Icon button in a message's action row (copy, retry, edit): ghost, 32px, tooltip on top, `active` for a toggled state |
| `AnswerActions` (`src/components/chat`) | The row under an answer: Copy, Save (a menu of formats) and one Actions menu. New answer actions go into that menu, not into the row; only a view that is on (comparison, CLI details) shows its button there, to turn it off |
| `RunStatus`, `RunDone`, `RunNote` (`src/components/chat`) | The state of a run, as plain text outside the answer card. `RunStatus` is one line that changes with each step (icon, short sentence, and one detail: a bar with a percent, a countdown, or the elapsed time). `RunDone` is a tick that goes away after a moment. `RunNote` says in the same place how a run ended otherwise (error, stop, missing text). The card holds the answer only |
| `NavItem` | A row in a side list such as the Settings sections; `active` sets `aria-current="page"` |
| `OptionRow` | A selectable row in a list of choices (`role="radio"` or `"option"`), such as the language list or the Gemini models |
| `VariableChip` | A `{{variable}}` button with a tooltip that inserts it into a prompt |
| `SwatchPicker` | A radio group of colour swatches (group colours) |

Settings is a large dialog (`SettingsDialog`, `size="window"`) over the chat while `settingsOpen` is true; the chat stays as it was behind it. Esc, the close button, Ctrl+, or a click outside closes it, after asking about unsaved changes. The window buttons (`data-window-chrome`) and toasts stay usable over an open dialog and do not dismiss it.

Its side list groups related destinations. Models & providers contains Text & chat, Transcription and the agy connection. Selecting a transcription provider sets the default. Its arrow opens the provider’s settings independently. Recording has its own page. General contains Appearance, Documents and Advanced. The Updates link sits next to the version at the bottom of the list. Use `openSettings(tab)` for direct links to a specific panel.

The message box (`Composer`) is one row (+, text, microphone, Send) while the text fits beside the buttons. Longer text, or a second line, gets rows of its own above them. Cards of attached files sit above the text in both layouts.

Utilities in `styles/base.css` and `styles/motion.css`: `no-scrollbar`, `scrollbar-thin`, `scroll-gutter-stable`, `bidi-isolate`, `expand-rows` (open and close a block by its grid row; set `data-open`), `quota-ring-arc`.

The dev-only **UI Kit** page (`?ui-kit` in development builds) shows every component in every variant and state, in both themes and directions. Add anything new there.

## States checklist

- Interactive elements: hover, `focus-visible` ring, active, disabled, loading (spinner + disabled).
- Data views: loading (Skeleton), empty (EmptyState with one action), error (ErrorState that says what to do next).
- Icon-only buttons: `IconButton` (tooltip + aria-label). Everything reachable by keyboard.
- Long tasks: progress (Progress or TaskCard; `RunStatus` for an answer in the chat). Results: a sonner toast.

## Writing

Plain and friendly. Buttons are a verb plus an object ("Install update"), with an icon. Errors say what happened and what to do next. One primary action per screen.

## Forbidden in feature code

`pnpm lint` fails on these outside `src/components/ui` and `src/styles`. `src/lib/export` is skipped too: its colours belong to the exported Word and PDF documents, not to the screen.

- Hex, `rgb()`, `hsl()` or `oklch()` color literals.
- Arbitrary values: `[13px]`, `[#…]`, `w-[…]` and similar.
- Inline `style={{…}}` (except dynamic values that have no utility, such as a progress width, with a comment).
- Physical direction classes: `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`, `border-l`, `border-r`, `rounded-l`, `rounded-r`.
- Raw palette colors (`bg-gray-100`, `text-emerald-500` …) instead of semantic tokens.
- Half steps of the spacing scale (`p-1.5`, `gap-0.5`, `mt-2.5` …): use a whole 4px step.
- Icon sizes off the scale (`size-3.5`, `size-4.5` …): use `size-3`, `size-4` or `size-5`.
- 28px controls (`h-7`, `size-7`): use `h-control-sm` (32px) or `h-control`.
- Shadows on surfaces that do not float (`shadow`, `shadow-sm` …): use a border; floating layers use `shadow-overlay`.
- Radius off the scale (`rounded`, `rounded-xl` …): use `rounded-sm`, `rounded-md`, `rounded-lg` or `rounded-full`.
- Raw `<button>` (`src/components/app` may use one to build a kit component): use `Button`, `IconButton`, `Chip` or a kit component.
- A native `title=` tooltip on an element: use `Tooltip`.

Comment and import lines and `*.test.tsx` files are not checked. A line that must break a rule on purpose (an OS caption button, a path shown in full on hover) carries a `ui-lint-allow: <reason>` comment on the same line or the line before.
