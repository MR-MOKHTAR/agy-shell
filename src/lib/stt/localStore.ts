/**
 * The local engine's catalog and the one download that can run at a time. Kept
 * in a store so a download keeps showing its progress when settings close and
 * open again.
 */
import { toast } from "sonner";
import { create } from "zustand";
import i18n from "@/i18n";
import { toInstallFailure } from "../agy";
import { localCatalog, localDownload, localDownloadCancel, localRemove, type LocalCatalog } from "./api";

export interface DownloadState {
  kind: "engine" | "model";
  id: string;
  downloaded: number;
  total: number | null;
  stage: string;
}

interface LocalSttState {
  catalog: LocalCatalog | null;
  loading: boolean;
  error: string | null;
  download: DownloadState | null;
  refresh: () => Promise<void>;
  start: (kind: "engine" | "model", id: string) => Promise<void>;
  cancel: () => void;
  remove: (kind: "engine" | "model", id: string) => Promise<void>;
}

let catalogRequest = 0;

export const useLocalStt = create<LocalSttState>((set, get) => ({
  catalog: null,
  loading: false,
  error: null,
  download: null,

  refresh: async () => {
    const request = ++catalogRequest;
    set({ loading: true, error: null });
    try {
      const catalog = await localCatalog();
      if (request === catalogRequest) set({ catalog, loading: false });
    } catch (e) {
      if (request === catalogRequest) set({ loading: false, error: String(e) });
    }
  },

  start: async (kind, id) => {
    if (get().download) return;
    set({ download: { kind, id, downloaded: 0, total: null, stage: "download" } });
    try {
      await localDownload(kind, id, (ev) => {
        const cur = get().download;
        if (!cur) return;
        if (ev.type === "progress") set({ download: { ...cur, downloaded: ev.downloaded, total: ev.total } });
        // Unpacking reports its own progress (bytes of the archive read), so start it from zero.
        else if (ev.type === "stage") set({ download: { ...cur, stage: ev.stage, downloaded: 0, total: null } });
      });
      toast.success(i18n.t("stt.local.downloaded"));
    } catch (e) {
      const f = toInstallFailure(e);
      if (f.code !== "cancelled") {
        toast.error(i18n.t("stt.local.downloadFailed"), { description: f.message });
      }
    } finally {
      set({ download: null });
      await get().refresh();
    }
  },

  cancel: () => {
    void localDownloadCancel().catch(() => {});
  },

  remove: async (kind, id) => {
    try {
      await localRemove(kind, id);
    } catch (e) {
      toast.error(i18n.t("stt.local.removeFailed"), { description: String(e) });
    }
    await get().refresh();
  },
}));
