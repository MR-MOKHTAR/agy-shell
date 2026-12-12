# Task: make Gemini Transcribe Live (live recording to text) reliable and practical

You are working on **AgyShell** (`MR-MOKHTAR/agy-shell`), a desktop app built with Tauri 2, React 19 and Tailwind v4. Its UI is in English, Persian and Arabic. This task covers **only** the live transcription feature:
- the microphone is recorded and its words are written into the chat while the user speaks, using `gemini-transcribe-live-1` over the Gemini Live API WebSocket;
- the same model also transcribes audio files by streaming them at a chosen pace.

An audit found the problems below. Fix them as described.

## Read first

- `CLAUDE.md` (UI rules), `docs/design-system.md`, and the live parts of `AGENTS.md` (in Persian).
- Google's docs:
  - https://ai.google.dev/gemini-api/docs/live-api/live-transcribe (it redirects to aistudio.google.com/docs/live-api/live-transcribe);
  - the model page for `gemini-transcribe-live-1`;
  - the Live API reference https://ai.google.dev/api/live.
- These facts from the docs matter here:
  - A session lasts at most 10 minutes; reconnect to continue.
  - `inputAudioTranscription` takes `languageCodes`, `customVocabulary` (up to 1,000 terms), `mode` (`VERBATIM`, the default, or `SMART`) and `sourceText` (SMART only).
  - In **VERBATIM**, each `inputTranscription` is a finished segment that the client **appends**.
  - In **SMART**, it is the **cumulative** cleaned transcript of the session, which the client must **replace**; appending duplicates it.
  - `interimInputTranscription` is a speculative partial for the current speech.
  - The Live API gives no timestamp offsets.
  - `voiceActivity` is a top-level message.
  - The server closes a session after 120 s with no client message, using code **1008**.
  - On the free tier, input is limited to 50,000 tokens per minute (TPM), with no published RPM or RPD limit. Audio counts at about 25 tokens per second.
  - Arabic is listed only as `ar-EG`; Persian is `fa-IR`; with no hint, the model detects the language itself and handles code-switching.

## Where the feature lives

**Frontend**
- `src/lib/agy.ts`:
  - `startRecordingFromComposer` starts the recording and the live turn;
  - `stopRecordingFromComposer`;
  - `discardRecordingFromComposer`;
  - `transcribeLiveTurn`;
  - `cancelActiveRun`;
  - the STT branch of `executeTurn`.
- `src/lib/stt/gemini.ts`: `runLive`, `liveRecordingReady`, `transcribeRecordingLive`.
- `src/lib/stt/api.ts`: `geminiLive` and the `LiveEvent` type.
- `src/lib/stt/recorder.ts`: the `useRecorder` store.
- `src/lib/stt/catalog.ts`: `GEMINI_MODELS`, `LIVE_LANGUAGE_CODES`, `LIVE_PACES`, `SttSettings`.
- `src/lib/stt/usage.ts`: `availability`, `markInvalid`, `coolDown`.

**UI**
- `src/components/LiveSessionView.tsx`: the full screen shown while recording live.
- `src/components/RecordBar.tsx`.
- `src/components/ChatView.tsx` (`useLiveMicMessage`).
- `src/components/chat/AssistantMessage.tsx` (`sttProgressText`).
- `src/components/settings/SttTab.tsx` (`GeminiPrompt`, `GeminiLiveOptions`).

**Rust**
- `src-tauri/src/stt/live.rs`: `setup_message`, `connect`, `classify_text`, `classify_close`, `server_msgs`, the file feeder, `transcribe_stream`.
- `src-tauri/src/stt/live_core.rs`: the core, with its tests in `live_core/tests.rs`.
- `src-tauri/src/stt/record.rs`: `run_worker`, `open_stream`, `Chain`, `is_speech`.
- `src-tauri/src/stt/mod.rs`: `stt_gemini_live`, `record_start`, `record_stop`, `record_discard`.

## Ground rules

- **Branch and PR:**
  - Create `fix/live-transcription`.
  - If PR #17 (`fix/audit-2026-12`) has been merged, branch from `redesign/design-system` and open the PR into it.
  - If PR #17 is still open, branch from `fix/audit-2026-12` and open the PR into `fix/audit-2026-12`.
  - Never push to `main` or merge; a push to `main` publishes a release.
  - Make one commit per phase, with English commit messages.
- **Do not bump versions, and do not touch:**
  - the updater key or the release workflow;
  - the prompt texts;
  - the bundled skill;
  - the STT policies (`geminiPolicy.ts`, `groqPolicy.ts`, `repetition.ts`).
- **The core (`live_core.rs`):**
  - Change it only where an item says so.
  - Every change there needs new tests in `live_core/tests.rs`, and all of the existing tests must still pass.
  - Keep the rule that each audio block goes to one session, once.
- **Rust commands:** keep the Tauri command names. New arguments must be optional (`Option<…>` or `#[serde(default)]`), so old callers keep working.
- **UI conventions:**
  - UI strings go in `src/i18n/locales/{en,fa,ar}.json`, with real Persian and Arabic.
  - Use tokens and logical direction classes, and build from kit components (`ConfirmDialog`, `IconButton`, `Alert` …).
  - Put new components on the UI Kit page.
- **Checks:**
  - After each phase: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
  - After any Rust change: `cd src-tauri && cargo test --locked`. On Linux that needs `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev libxdo-dev libasound2-dev`.
- **Untested behaviour:** anything you can't test without a microphone, a network or a real key goes on the PR's "Needs manual testing" list.

## Phase 1: Bugs that ruin a transcript or destroy work

**1.1 "Clean" style duplicates the live transcript.**
- **Today:**
  - `GeminiPrompt` in `SttTab.tsx` always shows "Gemini Transcribe 1 and Live style: Verbatim / Clean" (`stt.gemini.mode.*`).
  - `runLive` sends `mode: settings.transcribeMode === "smart" ? "SMART" : "VERBATIM"`, and `live.rs` `setup_message` passes it through.
  - In SMART mode, Google sends the cumulative transcript, but `runLive` and the core append every final.
  - SMART also has an 8,192-token output cap per turn.
- **Fix:**
  - The live model always uses VERBATIM. Have `runLive` send `"VERBATIM"`, and have `stt_gemini_live` force VERBATIM whatever it receives.
  - In `SttTab`, the style select applies to Gemini Transcribe 1 only:
    - label it "Gemini Transcribe 1 style";
    - when the live model is picked, hide it or show it disabled with a one-line note that Live writes word for word, and that "Bookish correction" cleans the text afterwards.
- **Tests:**
  - Rust: `setup_message` never contains SMART for the live command.
  - Vitest: `runLive` sends VERBATIM even when `transcribeMode` is `"smart"`.

**1.2 One click deletes the whole recording.**
- **Today:**
  - The trash button sits next to Stop in `LiveSessionView` and in `RecordBar`.
  - It calls `discardRecordingFromComposer()` with no confirmation. That deletes the WAV from disk (`record_discard`) and removes the turn.
- **Fix:**
  - Ask first with `ConfirmDialog`: destructive tone, the recorded length in the text ("Delete this 47-minute recording and its text? This can't be undone."), Cancel focused by default.
  - Offer no undo for this case, because the file is gone.

**1.3 A dead microphone fails silently.**
- **Today:**
  - cpal's error callback in `record.rs` sends `RecEvent::Error`, but the capture thread and the worker keep running (`recv_timeout(250ms)` loops forever), so the "recording" keeps going with no audio.
  - Devices that simply stop delivering data send no error at all: USB unplugged under PipeWire, or a Bluetooth headset switching profile.
  - `recorder.ts` only stores `error`. The UI shows cpal's raw English text in a truncated line while the clock keeps counting (seen in the preview).
- **Fix:**
  - **Rust:**
    - in `run_worker`, if no audio chunk arrives for 3 s while not paused, emit `RecEvent::Error` with a code;
    - send codes (`device_lost`, `no_audio`, `write_failed`) with the raw text as `detail`;
    - add a unit test of the watchdog with a fake receiver.
  - **Frontend:** on any recorder error:
    - stop the recording through the normal stop path, which keeps the file;
    - show an i18n message, for example "The microphone stopped sending sound (unplugged?). The recording was saved up to 12:41.";
    - let a live turn finish with what it wrote, then show the "Transcribe the whole recording again" action from 2.3.

**1.4 A valid key can be marked invalid for every model.**
- **Today:**
  - `live.rs` `classify_close` turns any unclassified close with code 1008 into `Failure::Key { kind: "invalid" }`.
  - `runLive` then calls `markInvalid`, and `usage.ts` `availability` blocks that key for **all** Gemini models until it is re-tested.
  - Google also uses 1008 for the 120-second inactivity close and for ephemeral-token misuse.
- **Fix:** treat 1008 as `invalid` only when the reason names the key or auth (`API key`, `UNAUTHENTICATED`, `PERMISSION_DENIED`), and as `Retry` otherwise.
- **Tests:** `1008` with reason "…ABORTED…" gives Retry; `1008` with "API key not valid" gives invalid.

## Phase 2: Reliability in real conditions

**2.1 Proxy support.**
- **Today:**
  - `remote.rs` and `install.rs` use `ureq` with `try_proxy_from_env(true)`, but `live.rs` `connect()` opens a raw `TcpStream`.
  - So users who reach Google through an HTTP proxy can use every Gemini file model but never Live: they only get "reconnecting…" over and over.
- **Fix:**
  - Honour `HTTPS_PROXY`/`https_proxy`/`ALL_PROXY` and `NO_PROXY` in `live.rs`: open an HTTP `CONNECT` tunnel (with optional basic auth from the URL), then run TLS and the WebSocket over it.
  - Unit-test the handshake against a local fake proxy.
  - Optional, separate commit: an app-level proxy field (Settings → Advanced) used by `live.rs`, `remote.rs` and `install.rs`, because Windows system proxies are not environment variables.

**2.2 Only the first DNS address is tried.**
- **Today:** `connect()` takes `to_socket_addrs()…next()` with a 10 s timeout. When IPv6 comes first but doesn't work, every attempt fails.
- **Fix:** try each resolved address with about 4 s each, prefer IPv4 after an IPv6 failure, and reuse the address that worked for the rest of the run.

**2.3 Make failures visible, translated and recoverable.**
- **Today** (seen in the preview):
  - "connection lost; reconnecting (try 3)" and "stopped writing; the recording goes on" look like the normal small grey status line.
  - Rust failure texts reach the user in raw English, for example "12.0 s of audio got no answer" in the `stt.incomplete` notice.
  - `runLive` maps every unexpected error to `audio_read` ("The audio file couldn't be read.").
- **Fix:**
  - **Rust:**
    - return failure codes (`location`, `invalid_key`, `quota`, `network`, `model_unavailable`, `unanswered_audio` with seconds) plus an English detail;
    - add `LiveEvent::Backlog { secs }`: the seconds of audio waiting to be sent, emitted at most every 500 ms while it is above 1 s.
  - **Frontend:**
    - map the codes to i18n;
    - keep `audio_read` for real decode errors only;
    - the location error says Google doesn't offer the API in this location and a VPN may be needed.
  - **`LiveSessionView`:**
    - `retrying` uses a warning tone and shows the attempt number and "N s waiting to be sent";
    - `stopped` is an `Alert` (warning) explaining that the recording continues and will be saved.
  - **After a run that ended early, or a partial transcript:** the notice on the answer gets a visible **"Transcribe the whole recording again"** button. It reuses `retryMessage` for that turn, which transcribes the saved WAV in file mode.

**2.4 The paused screen says the wrong thing.** While paused, the empty card says "Start speaking…" and the status line says "writing as you speak". Show copy for the paused state instead ("Paused — press Resume to continue").

**2.5 Interim words look final.**
- **Today:** `runLive` merges the finished text and the interim into `msg.text` (`show()`), so words the model later changes look final and get saved.
- **Fix:**
  - keep the interim apart (for example `sttProgress.interim`, or a transient store that is not persisted);
  - put only finished text in `msg.text`;
  - render the interim after it in muted text in `LiveSessionView` and in the streaming answer card.

**2.6 Auto-stop on silence can end a lecture.**
- **Today:** the default `autoStopSilenceMin` is 3. The speech flag comes from `record.rs` `is_speech`, an RMS level compared with a noise floor that creeps up by 1% per block. In a reverberant hall, or with a teacher far from the microphone, speech can be read as silence.
- **Fix:**
  - (a) When noise reduction is on, use RNNoise's speech probability (already computed in `Chain::finish_frame`) for the flag, and fall back to the RMS rule otherwise.
  - (b) Show a 30 s warning with a **Keep recording** button before stopping.
  - (c) Change the default to 10 min.

**2.7 Small wiring fixes.**
- `startRecordingFromComposer` clears the composer note before `executeTurn`, which can return `false`. Restore the note in that case.
- When another run is active, live writing is skipped silently (`wantsLive` requires `!st.running`). Show the existing `liveUnavailable` toast, with the reason.

## Phase 3: Practical options

**3.1 Custom vocabulary.**
- Add "Words to recognise" to the live options in `SttTab`:
  - a textarea, one term per line;
  - trimmed, without duplicates, at most 1,000 terms;
  - a hint that about 100 terms work best.
- Store it in `SttSettings` and normalise it in `normalizeSttSettings`.
- Pass it through `geminiLive` and `stt_gemini_live` (new optional `vocabulary` argument) into `setup_message` as `inputAudioTranscription.customVocabulary`.
- Test the setup JSON.

**3.2 Language hints.**
- Extend `LIVE_LANGUAGES` and `LIVE_LANGUAGE_CODES` with:
  - "Persian + Arabic" → `["fa-IR","ar-EG"]`, for Persian lessons with Arabic quotations;
  - an explicit "Arabic (Egyptian hint)" for `ar-EG`.
- Explain in the hint that automatic detection handles mixed languages.
- Keep stored values valid.

**3.3 Quality check you can repeat.**
- Add an ignored Rust integration test (`#[ignore]`) that reads `AGYSHELL_LIVE_KEY` and `AGYSHELL_LIVE_WAV` and runs the file through file mode. It uses each of these settings in turn:
  - language: auto, `fa-IR`, `ar-EG`, fa+ar;
  - pace: 1 and 2.
- It writes each transcript to `src-tauri/target/live-eval/` for side-by-side reading.
- Document how to run it in `AGENTS.md`.
- **Defaults:** do not change any default language or VAD setting on the basis of guesses.

**3.4 Optional, each in its own commit:**
- **(a) Markers in the text:** a `record_mark` command puts a mark in the tap; the core writes `⟨mm:ss⟩` when the audio before it is written. This is a core change and needs tests.
- **(b) Close the session after about 30 s of continuous silence** and reopen it on speech with the existing 3 s lead-in. Silence is billed audio and counts toward TPM. This is a core change and needs tests.
- **(c) A diagnostics log** (Settings → Advanced, off by default): JSONL of states and message types and timings, with no audio and no key, kept in the app data folder.
- **(d) Play back the recording** from the user message. This needs `assetProtocol` limited to the recordings folder, so it needs manual testing.

## Phase 4: Polish

- `LiveSessionView` renders a `<main>` inside the shell's `<main>`; use `section`. Also wrap it in the chat's `ErrorBoundary`.
- **Fewer re-renders:** the whole transcript re-renders and recounts its words about 14 times a second (the level meter plus the 250 ms clock).
  - move the clock and level meter into their own component that subscribes to the recorder;
  - memoise `countWords` for each text.
- Add a "Jump to latest" button when the reader has scrolled up in the live card.
- **Consistent digits:** the clock uses Latin digits next to Persian counts. Format both the same way.
- **Bidi:** in RTL, the status line "Gemini Transcribe Live 1: …" puts the model name at the wrong end. Isolate the name with `<bdi dir="ltr">` through `Trans`.
- **Keyboard during a live recording:** Space pauses and resumes, and M adds a marker (with tooltips). No shortcut for Discard.
- Shorten `stt.gemini.live.about` for non-technical users, and move the technical detail into a "How it works" disclosure.
- Add a one-line note in the Gemini keys section: on the free tier, Google may use the audio to improve its products.

## Verification

1. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `cd src-tauri && cargo test --locked` all pass. The new tests cover:
   - 1.1 (VERBATIM is forced);
   - 1.3 (the watchdog);
   - 1.4 (the 1008 rule);
   - 2.1 (the CONNECT handshake);
   - 2.2 (trying each address, with an injected resolver or a unit test of the address order);
   - 3.1 (the setup JSON);
   - any core change.
2. **Browser preview (`pnpm dev`):** the real recording needs the desktop app, so simulate the live screen's states through the stores. In the console, run `const { useApp } = await import("/src/lib/store.ts")` and `const { useRecorder } = await import("/src/lib/stt/recorder.ts")`. Then create a running assistant message with `sttProgress: { stage: "live", state, mic: true }` and set `useRecorder` to `recording`, `paused` or `stopping`, or give it an `error`.
   - Check every state at 960×620 and 1240×800, in fa and en, in light and dark.
   - Remove the fake session afterwards.
3. **Discard:** the confirmation appears; Cancel keeps everything.

## Manual test script (desktop app, real key; for Mokhtar)

- Settings → Speech to text: pick Gemini and Gemini Transcribe Live 1, then add the custom vocabulary.
- **A Persian lesson with Arabic quotations,** 3 minutes, using the "Persian + Arabic" hint:
  - the words appear live;
  - interim words look muted;
  - there is no duplication when "Clean" was selected before switching.
- **Pause and resume:** check the copy, and that no words are lost around the pause.
- **Add 2 markers,** then Stop: the last words arrive, and the markers are in the user message (or in the text, if 3.4a was done).
- **Unplug the microphone while recording:** the recording stops within about 3 s with a clear message, and the file is saved.
- **Turn the network off for 30 s, then back on:** "reconnecting" and "N s waiting" appear, the words catch up, and there is no gap.
- **Record 12 minutes of continuous speech:** look at the text around minutes 9–10, where the session rotates, for missing or doubled words.
- **Proxy:** set `HTTPS_PROXY` to a local proxy and start the app from that shell; live connects through it.
- **Discard:** the confirmation appears; Cancel keeps the recording.
- **The quality check (3.3)** on one Arabic and one Persian lesson: compare the hints and pick the defaults.

## Deliverable

A PR as described in the ground rules containing:
- a table of the items, 1.1 to Phase 4, each marked Fixed, Partly fixed or Skipped, with the reason when not fully fixed;
- the test evidence;
- the "Needs manual testing" list, with at least 1.3, 2.1, 2.2, 2.3 and 3.4d;
- anything you noticed but did not fix.
