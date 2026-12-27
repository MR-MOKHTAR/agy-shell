# Scribely Studio

The full project guide (structure, Tauri commands, conventions, commands) is in @AGENTS.md (Persian).
Backend logic and Tauri commands are not part of UI work: do not change them when you change the UI.

## UI rules

The design system is documented in [docs/design-system.md](docs/design-system.md). Read it before touching any UI.

- Build screens only from `src/components/ui` (shadcn) and `src/components/app`. Anything used twice becomes a component.
- Colors, sizes, spacing, radius, shadows and motion come from the tokens in `src/styles/tokens.css`. No hex/rgb, no arbitrary values like `[13px]`, no inline styles in feature code.
- Type scale is 12/14/16/18/24px (`text-xs sm base lg 2xl`), weights 400/500/600 only. Controls are 32/36/40px tall, radius 8px.
- Logical direction classes only (`ms- me- ps- pe- start- end- text-start border-s`); directional icons get `rtl:rotate-180`.
- Every UI string goes through i18next (`src/i18n/locales/{en,fa,ar}.json`; English is the fallback language).
- Every interactive element has hover, focus-visible, active, disabled and loading states; every data view has loading, empty and error states; icon-only buttons have a tooltip and an aria-label.
- New components go on the dev-only UI Kit page (`pnpm dev`, then open `/?ui-kit`).
- Ask before anything destructive with `ConfirmDialog` (`src/components/app/ConfirmDialog.tsx`); never `window.confirm`.
- Before you finish: `pnpm lint` (UI guard), `pnpm typecheck`, `pnpm test`, `pnpm build`; after Rust changes, `cd src-tauri && cargo test`.
