// User settings, edited on the settings page (options.html) and read by the background worker.

export interface Prefs {
  /** "ask": approve each new site. "all": use any site without asking (blocked sites stay blocked). */
  siteMode: "ask" | "all";
  /** Ask before clicks that send, pay, delete, publish… */
  confirmRisky: boolean;
  /** Glow around the agent's tab and an animated cursor where it clicks. */
  showActivity: boolean;
  /** Switch to the agent's tab when it acts, so you can watch. */
  followAgent: boolean;
  /** Files inside these folders upload without asking. Files elsewhere always ask. */
  uploadFolders: string[];
  /** A small "star / support / Pro updates" card in the popup, at most once per browser session. */
  showSupportCard: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  siteMode: "ask",
  confirmRisky: true,
  showActivity: true,
  followAgent: true,
  uploadFolders: [],
  showSupportCard: true,
};

export async function getPrefs(): Promise<Prefs> {
  const { prefs } = (await chrome.storage.local.get("prefs")) as { prefs?: Partial<Prefs> };
  return { ...DEFAULT_PREFS, ...(prefs ?? {}) };
}

export async function setPrefs(patch: Partial<Prefs>): Promise<Prefs> {
  const next = { ...(await getPrefs()), ...patch };
  await chrome.storage.local.set({ prefs: next });
  return next;
}

/** Comparable form of a path: forward slashes, no trailing slash, and case-folded for Windows drive paths. */
export function normPath(p: string): string {
  const s = p.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-z]:\//i.test(s) ? s.toLowerCase() : s;
}

export function inFolders(path: string, folders: string[]): boolean {
  const file = normPath(path);
  return folders.some((f) => {
    const dir = normPath(f);
    return dir.length > 0 && file.startsWith(`${dir}/`);
  });
}
