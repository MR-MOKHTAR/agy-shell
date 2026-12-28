/**
 * Transcription on this computer with a downloaded model, run by a downloaded
 * engine (CrispASR) or, for TinyASR models, by the app itself. Nothing leaves the
 * machine. The engine and the models are downloaded from the settings page, never
 * bundled with the app.
 */
import { LOCAL_MODEL_LABELS, type SttSettings } from "./catalog";
import { localCancel, localCatalog, localRun, type LocalCatalog, type LocalModelInfo, type Prepared } from "./api";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

/** Include a pending download in pickers, but keep the legacy automatic choice for older settings. */
export function selectedLocalModel(catalog: LocalCatalog, settings: SttSettings): LocalModelInfo | null {
  const chosen = catalog.models.find((m) => m.id === settings.localModel);
  if (settings.localModelPinned || chosen?.installed) return chosen ?? null;
  return catalog.models.find((m) => m.installed) ?? null;
}

/** Never run a different model while the explicitly selected one awaits download. */
export function pickLocalModel(catalog: LocalCatalog, settings: SttSettings): LocalModelInfo | null {
  const model = selectedLocalModel(catalog, settings);
  return model?.installed ? model : null;
}

/** TinyASR models run inside the app; every other model needs a CrispASR build. */
export function needsLocalEngine(model: Pick<LocalModelInfo, "family">): boolean {
  return model.family !== "tinyasr";
}

/** The engine to run: the chosen one if installed, otherwise the best installed build for the device setting. */
export function pickLocalEngine(catalog: LocalCatalog, settings: SttSettings): string | null {
  const installed = catalog.engines.filter((e) => e.installed);
  if (!installed.length) return null;
  const chosen = installed.find((e) => e.id === settings.localEngine);
  if (chosen) return chosen.id;
  if (settings.localDevice === "cpu") return (installed.find((e) => e.gpu === "cpu") ?? installed[0]).id;
  const gpu = installed.find((e) => e.gpu !== "cpu");
  return (gpu ?? installed[0]).id;
}

export interface LocalRunArgs {
  prepared: Prepared;
  settings: SttSettings;
  control: SttRunControl;
  runId: string;
  onProgress: (p: SttProgress) => void;
}

export async function runLocal({ prepared, settings, control, runId, onProgress }: LocalRunArgs): Promise<SttResult> {
  const catalog = await localCatalog();
  if (!catalog?.supported) throw new SttError("local_unsupported");
  const model = pickLocalModel(catalog, settings);
  const engine = pickLocalEngine(catalog, settings);
  if (!model) throw new SttError("model_missing");
  if (!engine && needsLocalEngine(model)) throw new SttError("engine_missing");
  const label = LOCAL_MODEL_LABELS[model.id] ?? model.id;

  const texts: string[] = [];
  for (let i = 0; i < prepared.parts.length; i++) {
    if (control.cancelled) throw new SttError("cancelled");
    const part = prepared.parts[i];
    const partRunId = prepared.parts.length > 1 ? `${runId}-${i}` : runId;
    control.onCancel = () => void localCancel(partRunId).catch(() => {});
    onProgress({ stage: "local", model: label, percent: 0 });
    try {
      const result = await localRun({
        runId: partRunId,
        engine: engine ?? "",
        model: model.id,
        path: part.path,
        language: settings.localLanguage === "auto" ? undefined : settings.localLanguage,
        device: settings.localDevice,
        threads: settings.localThreads > 0 ? settings.localThreads : undefined,
        onEvent: (ev) => {
          if (ev.type === "progress") {
            const overall = ((i + ev.percent / 100) / prepared.parts.length) * 100;
            onProgress({ stage: "local", model: label, percent: Math.round(overall) });
          }
        },
      });
      texts.push(result.text.trim());
    } catch (e) {
      const code = String(e);
      if (control.cancelled || code === "cancelled") throw new SttError("cancelled");
      const known = ["engine_unknown", "engine_missing", "model_unknown", "model_missing", "audio_missing", "audio_unreadable", "engine_start_failed"];
      const base = code.split(":")[0].trim();
      const detail = code.slice(base.length).replace(/^:\s*/, "") || undefined;
      if (known.includes(base)) throw new SttError(base, detail);
      throw new SttError("engine_failed", base === "engine_failed" ? detail : code);
    }
  }
  if (!needsLocalEngine(model) && !texts.some(Boolean)) throw new SttError("no_speech");
  return { text: texts.filter(Boolean).join("\n\n"), engine: "local", model: model.id, modelLabel: label };
}
