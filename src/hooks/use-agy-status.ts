import { create } from "zustand";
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
import { isApiKeyModeError, isNotSignedInError, markGroupExhausted, type QuotaInfo } from "@/lib/quota";

export interface AgyUpdateState {
  current: string | null;
  latest: string | null;
  available: boolean;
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
  checkUpdate: (bin: string) => Promise<void>;
  clearUpdate: () => void;
  openSetupDialog: (kind: PtyKind) => void;
  closeSetupDialog: () => void;
  requestLogout: () => void;
  cancelLogoutRequest: () => void;
  confirmLogoutRequest: () => void;
  markQuotaExhausted: (modelHint: string) => void;
}

let inflightQuota: Promise<void> | null = null;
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
        set({ info });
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
        const quota = await getQuota(bin);
        get().applyQuotaSuccess(quota);
      } catch (e) {
        get().applyQuotaError(String(e));
      } finally {
        inflightQuota = null;
        set({ quotaLoading: false });
      }
    })();
    inflightQuota = req;
    return req;
  },
  checkUpdate: (bin) => {
    if (!get().info?.version) return Promise.resolve();
    if (inflightUpdate) return inflightUpdate;
    set({ updateChecking: true });
    const req = (async () => {
      try {
        const res = await checkAgyUpdate(bin);
        set({
          update: {
            current: res.current,
            latest: res.latest,
            available: res.update_available,
          },
        });
      } catch (e) {
        console.warn("check_agy_update failed:", e);
      } finally {
        inflightUpdate = null;
        set({ updateChecking: false });
      }
    })();
    inflightUpdate = req;
    return req;
  },
  clearUpdate: () => {
    const cur = get().update;
    const version = get().info?.version ?? cur?.latest ?? cur?.current ?? null;
    set({
      update: {
        current: version,
        latest: version,
        available: false,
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
  markQuotaExhausted: (modelHint) => {
    const current = get().quota;
    if (!current) return;
    const next = markGroupExhausted(current, modelHint);
    if (next !== current) {
      set({ quota: next, quotaUpdatedAt: Date.now() });
    }
  },
}));
