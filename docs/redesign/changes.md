# Redesign: what changed

Branch `redesign/design-system`, built on `claude/live-view-roomy`. UI only: no Tauri command and no backend logic changed. The only change outside `src/` is one window permission (see the end).

## Checks (phase 5)

| Check | Result |
| --- | --- |
| `pnpm lint` (hex/rgb colours, arbitrary values, inline styles, raw palette colours, left/right classes) | No problems in feature code |
| `pnpm typecheck` | Passes |
| `pnpm build` | Passes. One warning remains, as before: the main chunk is a little over 500 kB |
| Buttons without a focus style | None left |
| Icon-only buttons | Kit IconButton (tooltip + label) in redesigned screens; three sidebar buttons that had only a label got tooltips |

Screenshots: this environment has no browser, so the light/dark × LTR/RTL and minimum-size screenshots could not be taken here. To take them, run `pnpm dev`, open `http://localhost:1420/` for the app and `http://localhost:1420/?ui-kit` for every component; the kit's toolbar and the `theme`/`lang` URL parameters switch theme and direction. The app's minimum window is 960×620.

## Foundation

- OKLCH tokens for light and dark (`src/styles/tokens.css`), brand teal only, WCAG AA text pairs. Success, warning and info tokens with foregrounds.
- Type scale 12/14/16/18/24 and weights 400/500/600 only. Inter for Latin, Vazirmatn for Persian and Arabic, bundled locally; RTL gets a slightly taller line height.
- Spacing roles: `p-page` 24, `gap-section` 24, `p-card` 16; control heights 32/36/40; one 8px radius; `shadow-overlay` only on floating layers; motion 150–200ms ease-out with reduced-motion support.
- Theme: System/Light/Dark in Settings, saved, `.dark` class, and the native window follows.
- `docs/design-system.md` and the UI rules in `CLAUDE.md` describe all of it; `pnpm lint` enforces it.

## Kit

- shadcn primitives restyled on the tokens, plus Progress, Alert, Checkbox, RadioGroup, Slider, InputGroup and Field. Button has a `loading` state; DialogContent has `size`.
- App components: AppShell, TitleBar, PageHeader/PageBody, IconButton, Chip, StatusBadge, EmptyState/ErrorState/LoadingState, SettingsSection/SettingsRow, TaskCard.
- Dev-only UI Kit page (`?ui-kit`), not included in release builds.

## Screens

- **Title bar:** rebuilt on TitleBar with start, centre and end slots; quota, agy status, update and settings buttons all use kit buttons with tooltips. The settings button now toggles the settings page.
- **Sidebar:** shadcn sidebar; folder colours come from six `tag-*` tokens; small icon buttons have tooltips and focus rings.
- **Chat:** standard page padding, plain answer and message cards with borders instead of shadows and gradients, the warning notice is an Alert, the jump-to-bottom and other small controls are kit buttons, no glow on the welcome logo.
- **Message box:** one bordered field with a focus ring; Send/Stop are IconButtons with shortcuts in the tooltip; the pickers under it (task, language, model, speech engine) are Chips; the record bar uses Progress and kit buttons.
- **Live transcription view:** kit buttons, Progress for the level meter, a bordered card for the text.
- **Settings:** now a page inside the window instead of a large modal. Its section list sits beside the content, with a Back button (Esc also works). Opening a chat or a new chat closes it. Groups are bordered panels; language and theme are segmented toggles; progress bars use Progress.
- **Dialogs:** sizes come from DialogContent; the update and agy dialogs use Progress for downloads.
- **Sign-in terminal:** colours moved to `--terminal-*` tokens.
- **First-run language picker:** no inline fonts (uses `font-latin` and `font-arabic`), no glow, kit spacing and focus ring.
- **Splash screen:** colours match the background tokens; smaller, flatter logo.

## Removed

- `legacy.css` and every old surface class (glass, composer, answer-card, settings-card and others), the gradient sheen on download bars, the old `xs`/`icon-xs` button sizes, the unused `useMediaQuery` hook, and the unused background-picture strings in the three languages.

## Permission change

`src-tauri/capabilities/default.json` gains `core:window:allow-set-theme`, so the native window can follow the chosen theme. This is the only change outside the web UI.

## Not changed on purpose

- The follow-up suggestion prompts in `AssistantMessage.tsx` stay as written: they are text sent to the model, not interface text, and the feature is switched off.
- Colours in `src/lib/export` belong to the exported Word and PDF files, so lint skips that folder.
