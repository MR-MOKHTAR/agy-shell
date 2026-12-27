# Third-party notices

Scribely Studio is free software under the GNU General Public License, version 3 or later (see
[`LICENSE`](LICENSE)). It uses, bundles or downloads the works below. Each keeps its own license,
and each of those licenses can be combined with, or used next to, GPL-3.0-or-later software.

Checked on 2026-12-27 against the model pages on Hugging Face, the repositories on GitHub, and the
license fields on crates.io and npm.

## Speech models (downloaded only when you ask for them)

None of these files is in the Scribely Studio installers.

| Model in the app | Source | License |
| --- | --- | --- |
| TinyASR Persian, Arabic, English + Persian (with its `tinypar` paragraph model) | [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr) | GPL-3.0-or-later |
| Silero VAD (downloaded with TinyASR) | [snakers4/silero-vad](https://github.com/snakers4/silero-vad) | MIT |
| Whisper Large v3 (Q5), Whisper Large v3 Turbo (Q5) | [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp), from OpenAI Whisper | MIT |
| Whisper Large v3 Turbo Persian (givia) | [givia/whisper-large-v3-turbo-persian](https://huggingface.co/givia/whisper-large-v3-turbo-persian) | CC BY 4.0 |
| Cohere Transcribe 2 (Q4, Q8) | [cstr/cohere-transcribe-2.0-GGUF](https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF), from [CohereLabs](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) | Apache-2.0 |
| Cohere Transcribe 2 Nano (Q4, Q8) | [cstr/cohere-transcribe-2.0-nano-GGUF](https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF), from [CohereLabs](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) | Apache-2.0 |

Credits the models ask for:

- **TinyASR** was trained mainly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0).
- **Whisper Large v3 Turbo Persian** is by givia, licensed under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and used unchanged. Its model page credits
  FLEURS (Google, CC BY 4.0), YODAS2 (ESPnet / CMU, CC BY 3.0) and the creators of the videos listed there.

## Programs run separately

| Program | How it is used | License |
| --- | --- | --- |
| [CrispASR](https://github.com/CrispStrobe/crispasr) | Downloaded on request from its own releases and run as a separate program | MIT; its parts are listed in its `THIRD_PARTY_NOTICES.txt` |
| Antigravity CLI (`agy`) | Installed on request from Google's servers and run as a separate program; not part of Scribely Studio | Google's own terms |

## In the installers

| Work | License |
| --- | --- |
| [TinyASR](https://github.com/dkaraush/tinyasr) library, © dkaraush | GPL-3.0-or-later |
| [Vazirmatn](https://github.com/rastikerdar/vazirmatn), [Inter](https://github.com/rsms/inter) and [Geist Mono](https://github.com/vercel/geist-font) fonts | SIL Open Font License 1.1 |
| [shadcn/ui](https://github.com/shadcn-ui/ui) components, adapted in `src/components/ui`, © shadcn | MIT |
| [Lucide](https://github.com/lucide-icons/lucide) icons | ISC |
| [nnnoiseless](https://github.com/jneem/nnnoiseless), a port of [RNNoise](https://github.com/xiph/rnnoise) (Xiph.Org, Mozilla and others) | BSD-3-Clause |
| [Symphonia](https://github.com/pdeljanov/Symphonia) audio decoders | MPL-2.0 |
| [Tauri](https://github.com/tauri-apps/tauri) and its plugins | MIT or Apache-2.0 |

## Libraries

Every library in `src-tauri/Cargo.lock` (628 crates from crates.io) and `pnpm-lock.yaml` (549 npm
packages, build tools included) was checked by its license field. No package is without a license, and
none has one that conflicts with GPL-3.0-or-later. The licenses found, or offered as a choice, are:

- MIT, MIT-0, ISC, 0BSD, BSD-2-Clause, BSD-3-Clause, Zlib, BSL-1.0, BlueOak-1.0.0, Unlicense, CC0-1.0
- Apache-2.0, also with the LLVM exception
- MPL-2.0 (among them Symphonia)
- Unicode-3.0 (Unicode data) and CDLA-Permissive-2.0 (the list of web certificate authorities)
- GPL-3.0-or-later (TinyASR)
- SIL Open Font License 1.1 (the fonts above)
- CC BY 4.0 (`caniuse-lite`, a build tool that is not in the app)

The full text of each license is in the package itself, on crates.io or npm.
