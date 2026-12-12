# Task: fix the bugs and UI inconsistencies found in the AgyShell audit

You are working on **AgyShell** (`MR-MOKHTAR/agy-shell`). It is a desktop app built with Tauri 2, React 19, Tailwind v4 and shadcn/ui, and it is a graphical front end for the Antigravity CLI (`agy`).

- Users are non-technical.
- The UI is in three languages: English (LTR), Persian and Arabic (RTL).
- A design-system redesign was just finished on `redesign/design-system`. An audit of that branch found the problems below. Fix them.

## Read first

- `CLAUDE.md` (UI rules) and `docs/design-system.md` (tokens, components, forbidden patterns). Follow them in every change.
- `AGENTS.md` (in Persian) is the project map. Parts of it are out of date (see item 6.1).
- Each item below gives where the problem is, the evidence, the fix and how to check it. If the code differs from the description, fix the underlying problem in the way that fits the current code, and say so in the PR.

## Ground rules

- **Branch and PR:** create `fix/audit-2026-12` from `redesign/design-system`. Open ONE pull request into `redesign/design-system`, not `main`: a push to `main` publishes a release. Make at least one commit per phase, with English commit messages.
- **Never:**
  - push to `main` or merge anything;
  - bump versions (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`);
  - touch the updater `pubkey`, the signing secrets or the release logic in `.github/workflows/build.yml`.
- **Do not change:** these are kept in step with other projects.
  - the prompt texts (`src/lib/prompts/**`, and the default prompts in `src/lib/tasks.ts`);
  - the bundled skill (`src-tauri/resources/skills/**`);
  - the live transcription core (`src-tauri/src/stt/live_core.rs` and its tests);
  - the STT policies (`src/lib/stt/geminiPolicy.ts`, `groqPolicy.ts`, `repetition.ts`).
- **Rust changes:** only where an item asks for them. Keep Tauri command names and argument shapes unless the item says otherwise, and change callers and tests together.
- **UI conventions:**
  - Every new UI string goes into `src/i18n/locales/{en,fa,ar}.json`, with real Persian and Arabic, not copies of the English.
  - Use logical direction classes and design tokens only.
  - New reusable components go into `src/components/app` and onto the UI Kit page (`src/dev/UiKit.tsx`).
- **After each phase:** run `pnpm lint && pnpm typecheck && pnpm build`, plus `pnpm test` once it exists (item 0.1). After any Rust change, run `cd src-tauri && cargo test`. On Linux that needs these packages: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev libxdo-dev libasound2-dev`.
- **Desktop-only behaviour:** if you cannot verify something in your environment, put it in its own commit and list it in the PR under "Needs manual testing in the desktop app".

## Phase 0: Safety net

**0.1 Test runner.**
- Add Vitest, `@testing-library/react` and `jsdom` as dev dependencies.
- Add a `pnpm test` script and `src/test/setup.ts`.
- Put each test next to the code it tests (`*.test.ts(x)`).

**0.2 Error boundary.**
- Today any render error unmounts the whole tree and leaves a blank window. The desktop build disables F5 and Ctrl+R (`src/main.tsx`), so the user can only kill the app.
- Add `src/components/app/ErrorBoundary.tsx` with a friendly fallback: a short explanation of what happened, a **Reload** button (`location.reload()`) and a **Copy details** button. Strings go in en, fa and ar.
- Wrap these parts:
  - the root in `main.tsx`;
  - the lazy `SettingsPage` and the dialogs in `App.tsx`, with a local fallback that offers "Back to chat";
  - each message in `ChatView`'s `Messages`, so a broken message shows a small inline error card instead of taking down the chat.
- Add the fallback to the UI Kit.

**0.3 Loading fallback.** The lazy `SettingsPage` uses `<Suspense fallback={null}>`, so the first open shows a blank page for a moment. Use `LoadingState` from `src/components/app/states.tsx` as the fallback.

## Phase 1: Crashes and data loss (highest priority)

**1.1 Every confirm dialog crashes the app.**
- **Cause:** in `src/components/ui/button.tsx`, a `Button` with `asChild` still renders `{loading && !asChild && <Spinner/>}{children}` inside `Slot.Root`. Slot therefore receives `[false, child]`, and radix-ui 1.8.1 throws "Slot failed to slot onto its children". The result is a blank window.
- **Affected:** `AlertDialogAction` and `AlertDialogCancel` (`src/components/ui/alert-dialog.tsx`) use `<Button asChild>`. These dialogs crash as soon as they open:
  - the sign-out confirmation (`LogoutConfirmDialog.tsx`);
  - the agy update confirmation (`AgyUpdateConfirmDialog.tsx`), opened from the "update available" toast and from the header button;
  - deleting a custom task from the task picker (`TaskPicker.tsx`).
- **Reproduce:** run `pnpm dev`, then go to Settings → Connect to agy → Sign out.
- **Fix:** with `asChild`, pass `children` as the only child. If a spinner is ever needed together with `asChild`, use `Slot.Slottable`. Search every `Slot`/`asChild` wrapper in `src/components/ui` and `src/components/app` for the same pattern (other elements next to `children`).
- **Tests:**
  - `<Button asChild><a href="#">x</a></Button>` renders without throwing;
  - each of the three dialogs opens and closes without throwing.

**1.2 One `ConfirmDialog`.**
- Confirmations are built three different ways today:
  - `AlertDialog`, in the three files above;
  - a plain `Dialog` with its own footer in `PromptsTab.tsx` (`sm:max-w-sm`, `sm:justify-start`), in `BackupTab.tsx` and in the sidebar's "clear all chats".
- Add `src/components/app/ConfirmDialog.tsx`, built on `AlertDialog`, with: title, description, confirm label, `tone` (`"destructive"` or `"default"`), `loading`, and an async `onConfirm`.
- Use it for every confirmation and add it to the UI Kit.

**1.3 Saving chat history can freeze or break the app.**
- **Today:**
  - `src/lib/store.ts` saves every chat to localStorage through zustand `persist`, with no throttling: up to 150 chats, including `prompt`, `sourceText`, `stderr` (up to 400 lines) and `steps`.
  - `executeTurn` in `src/lib/agy.ts` calls `patchMessage` for every streamed `text_delta`. Each token therefore serialises the whole history again and writes it synchronously.
  - A correction turn stores the input text three times: the user's `text`, the assistant's `prompt` and `sourceText`.
- **Failure mode:**
  - WebView2 and WebKitGTK give localStorage about 5–10 MB. Once that is full, `setItem` throws inside `set()`.
  - The exception escapes the IPC `Channel` handler, so `finish()` may never clear `running`.
  - The app then stays "busy" until it is restarted.
- **Fix:**
  - (a) Give `persist` a custom storage that:
    - catches errors;
    - debounces writes to about one every 750 ms;
    - flushes on `pagehide`, on `visibilitychange` and when a run finishes;
    - on a quota error, shows one i18n toast suggesting the user delete old chats, and keeps running.
  - (b) In `executeTurn`, buffer `text_delta` and write it to the store at most every ~80 ms. Also flush on `result`, `exit` and cancel.
  - (c) Save less, through `partialize`:
    - drop `prompt`, `stderr` and `steps` except on the newest ~20 assistant messages;
    - stop storing `sourceText` on new messages and take it from the preceding user message instead (still read `sourceText` from old messages).
  - (d) Change eviction in `upsertSession`:
    - never drop pinned chats or the running chat;
    - evict the oldest `updatedAt` first, not the last position in the array.
- **Tests:**
  - for (a): when `setItem` throws, no exception escapes;
  - for (d): pinned chats survive creating more than 150 chats.

**1.4 Deleting chats.**
- **Today,** in `ChatsSidebarSection.tsx`:
  - pressing Delete on a focused chat, or choosing the menu item, deletes it at once with no confirmation and no undo;
  - `deleteSession` does not stop a run in that chat. The agy process keeps running, `running` stays set, and the composer shows "busy in another chat" until the run ends.
- **Fix:**
  - if the chat is running, cancel the run first (`cancelActiveRun`);
  - after the delete, show a toast "Chat deleted" with **Undo**, which puts the chat back at its old position, for about 6 seconds;
  - apply the same rule to `deleteExchange` (the answer's "…" menu), and hide that menu item while that answer is running.

## Phase 2: Functional bugs

**2.1 Edit and resend on an earlier message.**
- **Today:**
  - `UserMessage.tsx` offers "Edit and resend" on every user message.
  - `editAndResend` (`src/lib/agy.ts`) drops all later messages without asking.
  - It also keeps `session.conversationId`, so agy's own conversation still contains the turns that were removed.
- **Fix:**
  - If later messages exist, ask first with `ConfirmDialog` ("This removes N later messages").
  - When messages that agy has already seen are removed, clear the chat's `conversationId`.
  - Generalise the existing `context` option of `executeTurn`, which `sendFollowUp` already uses for STT answers. When a turn goes into a chat that has earlier messages but no `conversationId`, pass a bounded transcript of recent messages (for example the last 8 messages, at most 20k characters) as `context`.

**2.2 Composer text can be lost, and a turn can start twice.**
- **Today:**
  - `runFromComposer` clears the composer before calling `executeTurn`.
  - `executeTurn` can still return early ("already running", for example after awaiting `ensureSkills`), and the text is then lost.
  - Two quick sends can both pass the `running` check during that await.
- **Fix:**
  - set a synchronous start lock before any `await`;
  - clear the input only once the turn has been accepted, or restore it when the turn returns early.

**2.3 Global shortcuts act inside Settings.**
- **Today,** `useShortcuts` (`src/App.tsx`) ignores `settingsOpen`:
  - Ctrl+Enter starts a run with the hidden composer text while you edit a prompt;
  - Ctrl+1…9 switches the composer's task;
  - Ctrl+N closes Settings.
- **Fix:** while Settings is open, only Ctrl+, , Esc and Ctrl+B do anything. Ctrl+Enter, Ctrl+1–9, Ctrl+S and Ctrl+Shift+C are ignored there.

**2.4 Unsaved prompt edits are thrown away silently.**
- **Today:**
  - `PromptsTab.tsx` resets `form` whenever `selected` changes, and `dirty` only enables the Save button.
  - Switching tasks, leaving the Tasks section, closing Settings or pressing Ctrl+N loses the edits.
- **Fix:** when `dirty`, ask "Discard changes?" with Save / Discard / Cancel before any of those actions.

**2.5 Settings opens on different sections.**
- **Today:** Ctrl+, opens "agy" while the other entry points open "model", and `openSettings()` always resets the section.
- **Fix:** `openSettings()` with no argument reopens the last section used (default "model"), and Ctrl+, uses it.

**2.6 Answers show the raw model slug.**
- **Today:** the meta line in `AssistantMessage.tsx` prints `msg.model` (for example `gemini-4-hydrogen-medium`), while the composer shows friendly names.
- **Fix:**
  - show the label from the loaded model list (`useAgyStatus().models`, `ModelInfo.label`; see `groupModels` in `src/lib/models.ts`), falling back to the slug;
  - keep the slug in the CLI details drawer.

**2.7 A new custom task is Persian-only.**
- **Today:** `newCustomTask()` in `src/lib/tasks.ts` hard-codes a Persian description, placeholder and prompt.
- **Fix:** take the name, description and placeholder from i18n. Use an English prompt skeleton, since prompts are English by design (see `DEFAULT_PREAMBLE`).

**2.8 Date labels.**
- **Today:** `dayLabel` in `ChatView.tsx` uses `Intl.DateTimeFormat("fa-IR", {weekday, day, month, year})`. In Chromium this renders "۱۴۰۵ آذر ۱۱, چهارشنبه": the order is wrong and the comma is Latin.
- **Fix:**
  - add one date helper (for example in `src/lib/rtl.ts`) that uses `dateStyle`, or `formatToParts` with the locale's separator ("، " for fa and ar);
  - use it for the day separator and every other date the user sees: the sidebar, the quota popover and the export header in `src/lib/export/docmodel.ts`;
  - unit-test the fa, ar and en output.

**2.9 Errors from Rust are Persian-only.**
- **Today:**
  - About 25 user-facing error strings in `src-tauri/src/agy.rs` and `src-tauri/src/pty.rs` are in Persian. One of them is "agy not found in PATH", which new users see on first run.
  - `AppHeader.tsx` (the status popover) and `AgyTab.tsx` show these strings as they are.
- **Fix:**
  - Return English messages that start with a stable code, for example `not_found:`, `timeout:`, `cwd_missing:`, `spawn_failed:`, `pty_failed:`, `api_key_mode:`, `quota_failed:`.
  - In the frontend, map each code to an i18n key, and keep the raw text in a collapsible "Details".
  - Keep the matchers in `src/lib/quota.ts` working. `API_KEY_MODE_RE` currently matches the Persian "کلید API".
  - Update the Rust tests that check these strings.
- **Also fix `read_text_file`:**
  - check the file size from its metadata before reading it;
  - strip a UTF-8 BOM;
  - decode UTF-16 LE/BE files that start with a BOM (common from Windows Notepad);
  - add tests.

**2.10 Window title and startup flash.**
- **Title:** in `tauri.conf.json` the window title is Persian-only ("AgyShell — دستیار هوشمند متن و گفتار") whatever the language. Use "AgyShell".
- **Startup flash:** `backgroundColor` is `#0d1117`, the old GitHub dark colour, so light-theme users see a dark flash at startup. Match it to the dark `--background`. The splash in `index.html` already follows the saved theme.

## Phase 3: Layout and visual consistency (seen in the live preview)

**3.1 Settings rows squeeze the label down to one word per line.**
- **Where:** at 960×620, for example "agy executable path", "Working folder", "Word font" and "Default speech engine".
- **Cause:**
  - `src/components/settings/shared.tsx` `Row` uses `flex flex-wrap`, with the label set to `flex-1` (basis 0) and the control set to `shrink-0`. The label can shrink to nothing, so the row never wraps.
  - `SettingsRow` in `src/components/app/Settings.tsx` has the same problem, with no wrap at all.
- **Fix:**
  - keep one row component, `SettingsRow`; move every `Row` user to it and delete `Row`;
  - give the label a real minimum width and let the control shrink, or use a container query that puts the label above the control when the row is narrow;
  - use `stacked` for text and path fields.

**3.2 Three columns at the minimum window size.**
- **Today:** the chat sidebar, the settings section list (`w-56`) and the content sit side by side, which leaves about 450px for the content.
- **Fix:**
  - while Settings is open and the window is narrower than about 1100px, show the chat sidebar as its icon rail (`collapsible="icon"` already exists) without changing the saved `sidebarOpen`;
  - narrow the settings section list to `w-48`.

**3.3 A tooltip covers the page title when Settings opens.**
- **Cause:** `SettingsPage.tsx` focuses the Back button when it mounts, and the button's Radix tooltip opens on focus. "Close Esc" then covers the heading, in Persian and in English.
- **Fix:** focus the page heading instead (`tabIndex={-1}`).

**3.4 The speech-to-text tabs wrap.** In `SttTab.tsx`, the Gemini / Groq / Local / Recording tabs break onto two rows at 960×620. Keep them on one row: an equal-width grid or horizontal scrolling.

**3.5 The shell ignores Settings.**
- **Today,** while Settings is open:
  - the title bar still shows the chat's title;
  - the chat stays highlighted in the sidebar;
  - the sidebar's "Settings" item is not marked active.
- **Fix:** show "Settings" in the title bar, mark the sidebar item active, and stop highlighting the chat.

**3.6 Nested landmarks.**
- **Today:** `SidebarInset` renders a `<main>`, and `ChatView` renders another `<main>` inside it.
- **Fix:** make `ChatView`'s root a `div` or `section`, and give the chat view a visually hidden `h1`.

**3.7 The account card wraps the plan name.** In `AgyTab.tsx`, "Google AI Pro" breaks across lines around the email. Put the plan in a `Badge` (`<bdi dir="ltr">`, no wrapping) on its own line.

**3.8 Monospace text with Persian characters.** Paths shown in `font-mono` that contain Persian characters fall back badly, because Geist Mono has no Arabic glyphs. Add Vazirmatn to the `--font-mono` fallback stack in `src/styles/tokens.css`.

**3.9 Leftover wording and visuals.**
- The Appearance hint still mentions a "color theme", although the palettes were removed. Fix it in all three locales.
- The browser-preview notice in the speech-to-text tab is red destructive text. Use an `Alert` with the info tone.
- The engine chip in `SttEnginePicker.tsx` uses the same AudioLines icon as the Transcribe task chip next to it. Give each engine its own icon.
- The chat jump dots (`UserMessagesNav` in `ChatView.tsx`) sit on top of the scrollbar and the card edge at 960px in RTL. Reserve padding at the end, or hide the dots below a certain width.
- `scrollToMessage` runs a scale animation with `element.animate` even when reduced motion is on. Skip it in that case.

**3.10 Drift from the design system that the lint does not catch.** All of this is in feature code, outside `src/components/ui`.
- 81 half-step spacings (`py-0.5`, `gap-0.5`, `px-1.5` …). Most are in `AssistantMessage.tsx`, `PromptsTab.tsx`, `UpdatesTab.tsx`, `AgyTab.tsx`, `AppUpdateDialog.tsx` and `SttTab.tsx`.
- 49 raw `<button>` elements, for example 8 in `ChatsSidebarSection.tsx`, 7 in `PromptsTab.tsx`, 6 in `AssistantMessage.tsx`, 4 in `UserMessage.tsx`, 3 in `SidebarSectionHeader.tsx` and 2 in `SettingsPage.tsx`. Replace them with `Button`, `IconButton` or `Chip`, or with a new kit component where a pattern repeats (settings nav item, prompt-variable chip, message action button).
- 31 native `title=` tooltips, 13 of them in `SttTab.tsx`. Use the kit `Tooltip`; keep a native `title` only on truncated text such as chat titles.
- Values off the scale: `h-7` (28px) controls; icon sizes `size-1.5`, `2.5`, `3.5`, `4.5` and `5.5`; `shadow`/`shadow-sm` on elements that do not float; `rounded-xl`, `rounded-xs` and bare `rounded`.
- `text-xs` appears 218 times and `text-sm` 105 times. Body copy, helper text and row descriptions must be `text-sm`. Keep `text-xs` for captions, badges, shortcuts and metadata.
- Then extend `scripts/check-ui.mjs` with rules for:
  - half-step spacing;
  - shadows outside floating layers;
  - radius off the scale;
  - `h-7`;
  - raw `<button` and `title=` in feature code.
- Keep the `ui-lint-allow:` escape for lines that need it.

## Phase 4: i18n and wording

**4.1 Untranslated values.** `stt.engine.short.local` is "Local" in Persian and Arabic; translate it. Review the other fa/ar values that are identical to the English (`stt.picker.title.*`, `stt.panes.*`, `models.effort.*.label`): keep brand names and the English effort labels, which are intentional, and translate the rest.

**4.2 Hard-coded label.** `LanguageOnboarding.tsx:117` has `aria-label="Language selection"` hard-coded in English. Make it trilingual.

**4.3 Fallback language.** The i18next `fallbackLng` in `src/i18n/index.ts` is "fa". Make it "en".

**4.4 Unused keys.**
- About 160 keys look unused, for example `sidebar.timeGroups.last7Days`, `setup.install.title`, `header.status.readyTitle` and `settings.agy.binHint`.
- Some are only reached through dynamic prefixes (`settings.tabs.`, `stt.engine.`, `tasks.`, `languages.` …) or through `<Trans i18nKey>`.
- Check each with grep, then delete the dead ones from all three files.

**4.5 Stale preview string.** In the browser preview, `detectAgy` stores a path string that is already translated, so it does not change when the language changes. Translate it when it is rendered instead.

## Phase 5: CI, dependencies and hardening

**5.1 CI.**
- **Today:** `.github/workflows/build.yml` only builds, on `main`, `claude/**` and tags. It runs no checks, and pull requests and branches such as `redesign/**` or `fix/**` get nothing.
- **Add** `.github/workflows/ci.yml`, triggered on `pull_request` and on `push` to any branch:
  - a Node 22 + pnpm job (same versions as `build.yml`) that runs `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`;
  - an Ubuntu Rust job with the same apt packages that runs `cargo test --locked`.
- **Clippy:** also run `cargo clippy --locked` and fix the warnings that are cheap to fix. Do not make CI fail on clippy if that would need large refactors.
- **Leave the release logic** in `build.yml` as it is.

**5.2 Cargo.lock.** The committed `src-tauri/Cargo.lock` is missing packages that `Cargo.toml` requires: `cpal`, `nnnoiseless`, `rustls`, `symphonia`, `tungstenite`, `webpki-roots`. If it is still out of date on the branch, regenerate it with `cargo check` (not `cargo update`) and commit it, so that `--locked` works.

**5.3 Dependencies.** Remove the unused `next-themes`. Move `shadcn` to devDependencies if the build still passes.

**5.4 Opener scope.**
- **Today:** `src-tauri/capabilities/default.json` grants `opener:allow-open-path` for `**`, so the webview can open any file. On Windows, opening a program runs it.
- **Fix:**
  - add a small Rust command that opens or reveals only an existing file with an allowed extension (`.docx .pdf .txt .md .wav`) or one of the app's own recordings;
  - use it from `src/lib/export/exporting.ts` and from the recordings UI;
  - then remove the broad permission.
- This needs manual testing in the desktop app.

**5.5 Content Security Policy.**
- `tauri.conf.json` sets `csp` to `null`.
- **Only if you can run the desktop app:** add a CSP that allows what the app uses: self, the bundled fonts, `data:` and `blob:` for print and export, the inline styles used by xterm and motion, and the Tauri IPC. Verify every flow: chat, Settings, the sign-in terminal, export and print, and the update dialog.
- **Otherwise:** list it as a follow-up in the PR. Do not guess.

## Phase 6: Docs and dead code

**6.1 `AGENTS.md`.** Update the parts that are out of date. Keep it in Persian.
- It still describes the removed palette themes (`Backdrop.tsx`, `dracula` …) and `surface-dialog`/`surface-floating`.
- It names `src/components/Sidebar.tsx`, `SidebarHeader`, `SidebarNav` and `SidebarCollapsedRail`; the sidebar is now `sidebar/AppSidebar.tsx`.
- It mentions the "Jade" terminal theme.
- Add the new pieces: ErrorBoundary, ConfirmDialog and the reworked settings rows.

**6.2 Wrong locale path.**
- `CLAUDE.md` and `docs/design-system.md` say the locales are in `src/locales`; they are in `src/i18n/locales`. Fix the skip list in `scripts/check-ui.mjs` the same way.
- Document ConfirmDialog, ErrorBoundary and the new lint rules in `docs/design-system.md`.

**6.3 Dead code and old docs.**
- Remove the dead state in `store.ts`: `settings.background`, `BackgroundId` and `coerceBackgroundId`. Settings saved with those values must still load.
- Delete `docs/SESSION_HANDOFF.md`, which is obsolete, or move it to `docs/history/`.
- Expand `README.md`: what the app does, how to install it, `pnpm dev` / `pnpm tauri dev`, and the tests.

## Verification (before you open the PR)

1. `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass, and `cd src-tauri && cargo test --locked` passes.
2. Run `pnpm dev` and open http://localhost:1420 (agy is mocked there). Check each of the following at 960×620 and at 1240×800, in English, Persian and Arabic, in light and dark:
   - Open every Settings section: no squeezed labels, no tab row that wraps, no tooltip over the title.
   - Settings → Connect to agy → Sign out: the dialog opens, and both Cancel and confirm work (the mock signs out).
   - Open the agy update confirmation (`useAgyStatus.getState().requestUpdate()` in the console, or from the UI Kit) and the task-picker delete for a custom task.
   - Send a mock correction and a mock translation, and stop a run.
   - Delete the running chat: the run stops and Undo brings the chat back. Press Delete on a focused chat: the Undo toast appears.
   - Edit an earlier message: a confirmation appears, the later messages are removed, and the next send starts a new agy conversation with context.
   - Edit a prompt in Settings → Tasks and switch to another task: "Discard changes?" appears. Ctrl+Enter inside Settings does nothing.
   - Throw an error on purpose in a component: the error boundary fallback appears and Reload works. Remove the throw afterwards.
   - `/?ui-kit` shows ConfirmDialog, the ErrorBoundary fallback and the reworked SettingsRow.
3. If you have a browser, attach before and after screenshots of Settings (Connect to agy, Advanced, Speech to text) at 960×620 in Persian and in English to the PR.

## Deliverable

A PR from `fix/audit-2026-12` into `redesign/design-system` containing:
- a table with every item, 0.1 to 6.3, marked Fixed, Partly fixed or Skipped, with a reason for anything not fully fixed;
- the test evidence: the commands you ran and their results;
- a "Needs manual testing in the desktop app" list, with at least 2.9, 2.10 and 5.4, and 5.5 if you did it;
- anything you noticed but did not fix.
