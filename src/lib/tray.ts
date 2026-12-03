import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useAgyStatus } from "@/hooks/use-agy-status";
import i18n, { isUiLang, type UiLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { useApp } from "@/lib/store";

export const CHECK_APP_UPDATE_EVENT = "agyshell:check-app-update";

interface TrayLabels {
  showHide: string;
  newChat: string;
  settings: string;
  checkUpdate: string;
  quit: string;
  tooltip: string;
}

function buildTrayLabels(lang: UiLang): TrayLabels {
  const t = i18n.getFixedT(lang);
  return {
    showHide: t("tray.showHide"),
    newChat: t("tray.newChat"),
    settings: t("tray.settings"),
    checkUpdate: t("tray.checkUpdate"),
    quit: t("tray.quit"),
    tooltip: t("tray.tooltip"),
  };
}

export async function quitApp(): Promise<void> {
  if (!inTauri) return;
  await invoke("quit_app");
}

export function useTray() {
  const closeToTray = useApp((s) => s.settings.closeToTray);
  const storedLang = useApp((s) => s.settings.uiLanguage);
  const lang: UiLang = isUiLang(storedLang) ? storedLang : "fa";
  const pendingHintRef = useRef(false);

  // Sync close-to-tray preference to Rust whenever it changes.
  useEffect(() => {
    if (!inTauri) return;
    void invoke("set_close_to_tray", { enabled: closeToTray }).catch(() => {
      /* ignore when tray is unavailable */
    });
  }, [closeToTray]);

  // Keep tray menu items and tooltip localized when the UI language changes.
  useEffect(() => {
    if (!inTauri) return;
    void invoke("set_tray_labels", { labels: buildTrayLabels(lang) }).catch(() => {
      /* ignore when tray is unavailable */
    });
  }, [lang]);

  // Listen to tray menu actions and the one-time window-hidden-to-tray hint event.
  useEffect(() => {
    if (!inTauri) return;
    let alive = true;
    const unlisteners: Array<() => void> = [];

    const showHintIfPending = () => {
      if (!pendingHintRef.current) return;
      pendingHintRef.current = false;
      const st = useApp.getState();
      if (st.settings.trayHintShown) return;
      st.updateSettings({ trayHintShown: true });
      toast.info(i18n.t("tray.hiddenHint"), { duration: 7000 });
    };

    const onFocus = () => showHintIfPending();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") showHintIfPending();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    void listen<string>("tray-action", (event) => {
      const action = event.payload;
      if (action === "new_chat") {
        const st = useApp.getState();
        if (st.settingsOpen) st.set({ settingsOpen: false });
        st.newChat();
      } else if (action === "settings") {
        const { info, update } = useAgyStatus.getState();
        const agyOk = !!info?.version && !info.error;
        const updateAvailable = agyOk && !!update?.available;
        useApp.getState().openSettings(updateAvailable ? "agy" : "model");
      } else if (action === "check_update") {
        window.dispatchEvent(new CustomEvent(CHECK_APP_UPDATE_EVENT));
      }
    }).then((unlisten) => {
      if (alive) unlisteners.push(unlisten);
      else unlisten();
    });

    void listen("window-hidden-to-tray", () => {
      if (!useApp.getState().settings.trayHintShown) {
        pendingHintRef.current = true;
      }
    }).then((unlisten) => {
      if (alive) unlisteners.push(unlisten);
      else unlisten();
    });

    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);
}
