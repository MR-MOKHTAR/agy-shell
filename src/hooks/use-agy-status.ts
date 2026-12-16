import { toast } from "sonner";
import { create } from "zustand";
import i18n from "@/i18n";
import {
  checkAgyUpdate,
  detectAgy,
  ensureSkills as ensureSkillsCmd,
  getAccountInfo,
  getQuota,
  listModels,
  probeAccountTui,
  type AccountInfo,
  type AgyInfo,
  type ModelInfo,
  type PtyKind,
  type SkillsInfo,
} from "@/lib/agy";
import { isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { isApiKeyModeError, isNotSignedInError, markGroupExhausted, type QuotaInfo } from "@/lib/quota";
import { anyRun, useApp } from "@/lib/store";

export interface AgyUpdateState {
  current: string | null;
  latest: string | null;
  available: boolean;
  size?: number | null;
}

interface CachedAgyUpdate {
  latest: string;
  checkedAt: number;
  size?: number | null;
}

const AGY_UPDATE_CACHE_KEY = "agyshell-agy-update-cache";
const AGY_UPDATE_NOTIFIED_KEY = "agyshell-agy-update-notified";

function parseVersion(raw: string): { segments: number[]; pre: boolean } | null {
  let token: string | null = null;
  for (const part of raw.split(/\s+/)) {
    const cleaned = part.replace(/^[^A-Za-z0-9.+-]+|[^A-Za-z0-9.+-]+$/g, "");
    const stripped = cleaned.replace(/^[vV]/, "");
    if (/^\d/.test(stripped)) {
      token = stripped;
      break;
    }
  }
  if (!token) return null;
  const noBuild = token.split("+")[0] ?? token;
  const dashIdx = noBuild.indexOf("-");
  const core = dashIdx >= 0 ? noBuild.slice(0, dashIdx) : noBuild;
  const pre = dashIdx >= 0 && noBuild.slice(dashIdx + 1).length > 0;
  const parts = core.split(".");
  const segments: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    segments.push(Number(p));
  }
  return segments.length > 0 ? { segments, pre } : null;
}

export function isNewerVersion(current: string, latest: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(latest);
  if (!a || !b) return false;
  const len = Math.max(a.segments.length, b.segments.length);
  for (let i = 0; i < len; i++) {
    const av = a.segments[i] ?? 0;
    const bv = b.segments[i] ?? 0;
    if (bv !== av) return bv > av;
  }
  return a.pre && !b.pre;
}

function readCachedAgyUpdate(): CachedAgyUpdate | null {
  try {
    const raw = localStorage.getItem(AGY_UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAgyUpdate>;
    if (typeof parsed.latest !== "string" || !parsed.latest.trim() || typeof parsed.checkedAt !== "number") {
      return null;
    }
    return {
      latest: parsed.latest,
      checkedAt: parsed.checkedAt,
      size: typeof parsed.size === "number" ? parsed.size : null,
    };
  } catch {
    return null;
  }
}

function writeCachedAgyUpdate(entry: CachedAgyUpdate) {
  try {
    localStorage.setItem(AGY_UPDATE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    /* ignore storage errors */
  }
}

function clearCachedAgyUpdate() {
  try {
    localStorage.removeItem(AGY_UPDATE_CACHE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function readNotifiedAgyVersion(): string | null {
  try {
    return localStorage.getItem(AGY_UPDATE_NOTIFIED_KEY);
  } catch {
    return null;
  }
}

function writeNotifiedAgyVersion(version: string) {
  try {
    localStorage.setItem(AGY_UPDATE_NOTIFIED_KEY, version);
  } catch {
    /* ignore storage errors */
  }
}

function hydrateUpdateFromCache(currentVersion: string): AgyUpdateState | null {
  const cached = readCachedAgyUpdate();
  if (!cached) return null;
  if (isNewerVersion(currentVersion, cached.latest)) {
    return {
      current: currentVersion,
      latest: cached.latest,
      available: true,
      size: cached.size ?? null,
    };
  }
  clearCachedAgyUpdate();
  return null;
}

function notifyAgyUpdateOnce(latest: string) {
  if (readNotifiedAgyVersion() === latest) return;
  writeNotifiedAgyVersion(latest);
  toast.info(i18n.t("setup.update.availableToast", { version: latest }), {
    id: `agy-update-${latest}`,
    duration: Infinity,
    action: {
      label: i18n.t("setup.update.toastAction"),
      onClick: () => useAgyStatus.getState().requestUpdate(),
    },
    cancel: {
      label: i18n.t("appUpdate.later"),
      onClick: () => {},
    },
  });
}

interface AgyStatusState {
  checking: boolean;
  info: AgyInfo | null;
  signedIn: boolean | null;
  apiKeyMode: boolean;
  account: AccountInfo | null;
  accountPlan: string | null;
  tuiProbedSession: boolean;
  update: AgyUpdateState | null;
  updateChecking: boolean;
  setupDialogKind: PtyKind | null;
  logoutConfirmOpen: boolean;
  updateConfirmOpen: boolean;
  skillsDir: string | null;
  skillsInfo: SkillsInfo | null;
  models: ModelInfo[];
  modelsLoading: boolean;
  modelsError?: string;
  quota: QuotaInfo | null;
  quotaLoading: boolean;
  quotaError?: string;
  quotaUpdatedAt?: number;
  check: (bin: string) => Promise<void>;
  ensureSkills: () => Promise<void>;
  loadModels: (bin: string) => Promise<void>;
  loadQuota: (bin: string) => Promise<void>;
  loadAccount: () => Promise<void>;
  probeAccountPlan: (bin: string, opts?: { force?: boolean }) => Promise<void>;
  applyQuotaSuccess: (quota: QuotaInfo) => void;
  applyQuotaError: (error: string) => void;
  markSignedOut: () => void;
  checkUpdate: (bin: string, opts?: { force?: boolean; manualToast?: boolean }) => Promise<void>;
  clearUpdate: () => void;
  openSetupDialog: (kind: PtyKind) => void;
  closeSetupDialog: () => void;
  requestLogout: () => void;
  cancelLogoutRequest: () => void;
  confirmLogoutRequest: () => void;
  requestUpdate: () => void;
  cancelUpdateRequest: () => void;
  confirmUpdateRequest: () => void;
  markQuotaExhausted: (modelHint: string) => void;
}

let inflightQuota: Promise<void> | null = null;
/**
 * Waits before checking a "signed out" answer again, one entry per extra check. A real sign-out
 * shows a few seconds later; a sign-in being renewed is not shown as signed out at all.
 */
const SIGNED_OUT_RECHECK_MS = [3_000, 8_000];
let inflightSkills: Promise<void> | null = null;
let inflightUpdate: Promise<void> | null = null;
let inflightProbe: Promise<void> | null = null;

export const useAgyStatus = create<AgyStatusState>((set, get) => ({
  checking: false,
  info: null,
  signedIn: null,
  apiKeyMode: false,
  account: null,
  accountPlan: null,
  tuiProbedSession: false,
  update: null,
  updateChecking: false,
  setupDialogKind: null,
  logoutConfirmOpen: false,
  updateConfirmOpen: false,
  skillsDir: null,
  skillsInfo: null,
  models: [],
  modelsLoading: false,
  quota: null,
  quotaLoading: false,
  check: async (bin) => {
    set({ checking: true });
    try {
      const info = await detectAgy(bin);
      if (!info.version || info.error) {
        set({
          info,
          signedIn: null,
          apiKeyMode: false,
          account: null,
          accountPlan: null,
          tuiProbedSession: false,
          quota: null,
          quotaError: undefined,
        });
      } else {
        const cached = hydrateUpdateFromCache(info.version);
        if (cached) {
          set({ info, update: cached });
        } else if (get().update?.available && get().update?.latest && !isNewerVersion(info.version, get().update!.latest!)) {
          set({
            info,
            update: {
              current: info.version,
              latest: info.version,
              available: false,
              size: null,
            },
          });
        } else {
          set({ info });
        }
      }
    } catch (e) {
      set({
        info: { error: String(e) },
        signedIn: null,
        apiKeyMode: false,
        account: null,
        accountPlan: null,
        tuiProbedSession: false,
        quota: null,
        quotaError: undefined,
      });
    } finally {
      set({ checking: false });
    }
  },
  ensureSkills: () => {
    if (inflightSkills) return inflightSkills;
    const req = (async () => {
      try {
        const skillsInfo = await ensureSkillsCmd();
        set({ skillsDir: skillsInfo.dir, skillsInfo });
      } catch (e) {
        console.warn("ensure_skills failed:", e);
      } finally {
        inflightSkills = null;
      }
    })();
    inflightSkills = req;
    return req;
  },
  loadModels: async (bin) => {
    set({ modelsLoading: true, modelsError: undefined });
    try {
      set({ models: await listModels(bin) });
    } catch (e) {
      set({ modelsError: String(e) });
    } finally {
      set({ modelsLoading: false });
    }
  },
  loadAccount: async () => {
    try {
      const account = await getAccountInfo();
      if (get().signedIn === false || get().apiKeyMode) return;
      set({ account });
    } catch (e) {
      console.warn("get_account_info failed:", e);
    }
  },
  probeAccountPlan: (bin, opts) => {
    const st = get();
    if (!st.info?.version || st.info.error || st.signedIn === false || st.apiKeyMode) {
      return Promise.resolve();
    }
    if (!opts?.force && st.tuiProbedSession) {
      return Promise.resolve();
    }
    if (inflightProbe) return inflightProbe;
    set({ tuiProbedSession: true });
    const req = (async () => {
      try {
        const probed = await probeAccountTui(bin);
        const cur = get();
        if (cur.signedIn === false || cur.apiKeyMode || !probed) return;
        const patch: Partial<AgyStatusState> = {};
        if (probed.plan) {
          patch.accountPlan = probed.plan;
        }
        if (!cur.account?.email && probed.email) {
          patch.account = { email: probed.email, auth_method: "", seen_at: null };
        }
        if (Object.keys(patch).length > 0) {
          set(patch);
        }
      } catch {
        // Silently keep the current email-only display if probing fails.
      } finally {
        inflightProbe = null;
      }
    })();
    inflightProbe = req;
    return req;
  },
  applyQuotaSuccess: (quota) => {
    set({ quota, quotaError: undefined, quotaUpdatedAt: Date.now(), signedIn: true, apiKeyMode: false });
    void get().loadAccount();
  },
  applyQuotaError: (msg) => {
    if (isApiKeyModeError(msg)) {
      set({
        quotaError: msg,
        signedIn: true,
        apiKeyMode: true,
        account: null,
        accountPlan: null,
      });
    } else if (isNotSignedInError(msg)) {
      set({
        quota: null,
        quotaError: msg,
        signedIn: false,
        apiKeyMode: false,
        account: null,
        accountPlan: null,
        tuiProbedSession: false,
      });
    } else {
      // Keep previous quota & signedIn state on transient errors.
      set({ quotaError: msg });
    }
  },
  markSignedOut: () => {
    set({
      signedIn: false,
      apiKeyMode: false,
      account: null,
      accountPlan: null,
      tuiProbedSession: false,
      quota: null,
      quotaError: undefined,
      quotaUpdatedAt: undefined,
      models: [],
      modelsError: undefined,
    });
  },
  loadQuota: (bin) => {
    if (!get().info?.version) return Promise.resolve();
    if (inflightQuota) return inflightQuota;
    set({ quotaLoading: true });
    const req = (async () => {
      try {
        for (let attempt = 0; ; attempt++) {
          try {
            const quota = await getQuota(bin);
            get().applyQuotaSuccess(quota);
            return;
          } catch (e) {
            const msg = String(e);
            // agy also says "signed out" when an expired sign-in could not be renewed in time
            // (it gives up on the keyring after 15 s, often while another agy run renews it),
            // and the next run works. Unless the app already knew it was signed out, that
            // answer is checked again before it is believed.
            const delay = SIGNED_OUT_RECHECK_MS[attempt];
            if (delay !== undefined && get().signedIn !== false && isNotSignedInError(msg)) {
              await new Promise((resolve) => setTimeout(resolve, delay));
              continue;
            }
            get().applyQuotaError(msg);
            return;
          }
        }
      } finally {
        inflightQuota = null;
        set({ quotaLoading: false });
      }
    })();
    inflightQuota = req;
    return req;
  },
  checkUpdate: (bin, opts) => {
    const currentVersion = get().info?.version;
    if (!currentVersion) return Promise.resolve();
    const force = !!opts?.force;

    if (!force) {
      const cached = hydrateUpdateFromCache(currentVersion);
      if (cached) {
        set({ update: cached });
        return Promise.resolve();
      }
      if (get().update?.available) {
        return Promise.resolve();
      }
    }

    if (inflightUpdate) return inflightUpdate;
    set({ updateChecking: true });
    const req = (async () => {
      try {
        const res = await checkAgyUpdate(bin);
        if (res.update_available && res.latest) {
          writeCachedAgyUpdate({
            latest: res.latest,
            checkedAt: Date.now(),
            size: res.size ?? null,
          });
          set({
            update: {
              current: res.current ?? currentVersion,
              latest: res.latest,
              available: true,
              size: res.size ?? null,
            },
          });
          notifyAgyUpdateOnce(res.latest);
        } else {
          clearCachedAgyUpdate();
          set({
            update: {
              current: res.current ?? currentVersion,
              latest: res.latest,
              available: false,
              size: null,
            },
          });
          if (opts?.manualToast) {
            toast.success(i18n.t("setup.update.upToDateToast"));
          }
        }
      } catch (e) {
        console.warn("check_agy_update failed:", e);
        if (opts?.manualToast) {
          toast.error(i18n.t("setup.update.checkFailedToast"));
        }
      } finally {
        inflightUpdate = null;
        set({ updateChecking: false });
      }
    })();
    inflightUpdate = req;
    return req;
  },
  clearUpdate: () => {
    clearCachedAgyUpdate();
    const cur = get().update;
    const version = get().info?.version ?? cur?.latest ?? cur?.current ?? null;
    set({
      update: {
        current: version,
        latest: version,
        available: false,
        size: null,
      },
    });
  },
  openSetupDialog: (kind) => set({ setupDialogKind: kind }),
  closeSetupDialog: () => set({ setupDialogKind: null }),
  requestLogout: () => set({ logoutConfirmOpen: true }),
  cancelLogoutRequest: () => set({ logoutConfirmOpen: false }),
  confirmLogoutRequest: () => {
    if (!get().logoutConfirmOpen) return;
    set({
      logoutConfirmOpen: false,
      setupDialogKind: "logout",
    });
  },
  requestUpdate: () => {
    // An update already downloading in the background: just show its progress again.
    const run = useAgyInstall.getState();
    if (run.mode === "update" && isAgyInstallActive(run)) {
      set({ setupDialogKind: "update" });
      return;
    }
    if (anyRun(useApp.getState())) {
      toast.warning(i18n.t("setup.update.waitForRun"));
      return;
    }
    set({ updateConfirmOpen: true });
  },
  cancelUpdateRequest: () => set({ updateConfirmOpen: false }),
  confirmUpdateRequest: () => {
    if (!get().updateConfirmOpen) return;
    if (anyRun(useApp.getState())) {
      set({ updateConfirmOpen: false });
      toast.warning(i18n.t("setup.update.waitForRun"));
      return;
    }
    // A fresh request starts a fresh run instead of showing an earlier failure.
    const run = useAgyInstall.getState();
    if (!isAgyInstallActive(run)) run.reset();
    set({
      updateConfirmOpen: false,
      setupDialogKind: "update",
    });
  },
  markQuotaExhausted: (modelHint) => {
    const current = get().quota;
    if (!current) return;
    const next = markGroupExhausted(current, modelHint);
    if (next !== current) {
      set({ quota: next, quotaUpdatedAt: Date.now() });
    }
  },
}));
