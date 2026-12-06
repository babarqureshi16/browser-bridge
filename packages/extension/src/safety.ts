// Phase 4 safeguards. They live in the extension, where the agent cannot switch them off:
// a site allowlist, confirmation before risky actions, a pause switch and an audit log.
import { APPROVAL_TIMEOUT_MS, type ToolName } from "@bb/protocol";
import { ToolError } from "./errors.js";
import { getPrefs, inFolders } from "./prefs.js";

// ---------------------------------------------------------------------------
// Blocked sites: money, crypto, identity and password managers. The agent may
// never act on these, even if the user approves; the user does them by hand.
// ---------------------------------------------------------------------------

const BLOCKED_DOMAINS = [
  "paypal.com", "venmo.com", "wise.com", "revolut.com", "stripe.com", "squareup.com", "payoneer.com", "skrill.com",
  "coinbase.com", "binance.com", "kraken.com", "crypto.com", "robinhood.com", "etrade.com", "schwab.com", "fidelity.com",
  "vanguard.com", "chase.com", "wellsfargo.com", "citi.com", "hsbc.com", "barclays.co.uk", "americanexpress.com",
  "accounts.google.com", "myaccount.google.com", "pay.google.com", "account.microsoft.com", "login.live.com",
  "appleid.apple.com", "1password.com", "lastpass.com", "bitwarden.com", "dashlane.com", "keepersecurity.com",
];

export function isBlocked(host: string): boolean {
  const h = host.toLowerCase();
  return /bank/.test(h) || BLOCKED_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

// ---------------------------------------------------------------------------
// Approval window
// ---------------------------------------------------------------------------

/** "timeout" means nobody answered: often the window was hidden behind another app. It is not a "no". */
export type Decision = "always" | "session" | "once" | "deny" | "timeout";
const ANSWERS = new Set<Decision>(["always", "session", "once", "deny"]);

interface PendingApproval {
  finish: (d: Decision) => void;
  windowId?: number;
  tabId?: number;
}
const pendingApprovals = new Map<string, PendingApproval>();

/** Lets the background show the wait on the agent's tab and on the toolbar badge. */
type WaitingHook = (tabId: number | undefined, waiting: boolean) => void;
const waitingHooks = new Set<WaitingHook>();
export const onApprovalWaiting = (fn: WaitingHook) => waitingHooks.add(fn);
export const pendingApprovalCount = () => pendingApprovals.size;

/** Brings every open approval window to the front and flashes it on the taskbar. */
export async function focusPendingApprovals(): Promise<void> {
  for (const p of pendingApprovals.values()) {
    if (p.windowId !== undefined) await chrome.windows.update(p.windowId, { focused: true, drawAttention: true }).catch(() => undefined);
  }
}

async function approvalTimeoutMs(): Promise<number> {
  // Overridable for tests only; users get the protocol default.
  const { approvalTimeoutMs } = (await chrome.storage.local.get("approvalTimeoutMs")) as { approvalTimeoutMs?: number };
  return typeof approvalTimeoutMs === "number" && approvalTimeoutMs > 0 ? approvalTimeoutMs : APPROVAL_TIMEOUT_MS;
}

async function askUser(kind: "site" | "action", host: string, detail = "", tabId?: number, agent = "The agent"): Promise<Decision> {
  const id = crypto.randomUUID();
  const url = chrome.runtime.getURL(`approve.html?${new URLSearchParams({ id, kind, host, detail, agent })}`);
  const timeoutMs = await approvalTimeoutMs();
  return new Promise<Decision>((resolve) => {
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    // Windows won't let a background app steal focus, so keep flashing the window on the taskbar.
    const nag = setInterval(() => void focusPendingApprovals(), 15_000);
    const finish = (d: Decision) => {
      const p = pendingApprovals.get(id);
      if (!p) return;
      pendingApprovals.delete(id);
      clearTimeout(timer);
      clearInterval(nag);
      if (p.windowId !== undefined) chrome.windows.remove(p.windowId).catch(() => undefined);
      waitingHooks.forEach((fn) => fn(tabId, false));
      resolve(d);
    };
    pendingApprovals.set(id, { finish, tabId });
    waitingHooks.forEach((fn) => fn(tabId, true));
    chrome.windows
      .create({ url, type: "popup", width: 460, height: 340, focused: true })
      .then(async (win) => {
        const p = pendingApprovals.get(id);
        if (!p) {
          if (win?.id !== undefined) chrome.windows.remove(win.id).catch(() => undefined);
          return;
        }
        p.windowId = win?.id;
        if (win?.id !== undefined) await chrome.windows.update(win.id, { focused: true, drawAttention: true }).catch(() => undefined);
      })
      .catch(() => finish("deny"));
  });
}

/** Turns a non-yes answer into the right error for the agent. */
function refuse(decision: Decision, what: string): never {
  if (decision === "timeout") {
    throw new ToolError(
      "NO_ANSWER",
      `Nobody answered the approval window for ${what} in Chrome (it may have been hidden behind another window). ` +
        "This is not a no: tell the user, and try again once they say they are watching Chrome.",
    );
  }
  throw new ToolError("USER_DENIED", `The user declined: ${what}. Do not retry; ask the user how to proceed.`);
}

/** Closing the approval window counts as "deny". */
chrome.windows.onRemoved.addListener((windowId) => {
  for (const p of pendingApprovals.values()) if (p.windowId === windowId) p.finish("deny");
});

/** Called by the background's message listener for messages from approve.html. */
export function answerApproval(id: unknown, decision: unknown): boolean {
  if (typeof id !== "string" || !ANSWERS.has(decision as Decision)) return false;
  const p = pendingApprovals.get(id);
  if (!p) return false;
  p.finish(decision as Decision);
  return true;
}

function denyAllPending(): void {
  for (const p of [...pendingApprovals.values()]) p.finish("deny");
}

// ---------------------------------------------------------------------------
// Site allowlist
// ---------------------------------------------------------------------------

const pendingSites = new Map<string, Promise<Decision>>();

async function siteAllowed(host: string): Promise<boolean> {
  const { allowedSites = {} } = (await chrome.storage.local.get("allowedSites")) as { allowedSites?: Record<string, string> };
  if (allowedSites[host]) return true;
  const { sessionSites = {} } = (await chrome.storage.session.get("sessionSites")) as { sessionSites?: Record<string, string> };
  return !!sessionSites[host];
}

export async function ensureSiteAllowed(host: string, tabId?: number, agent?: string): Promise<void> {
  if (isBlocked(host)) {
    throw new ToolError(
      "SITE_BLOCKED",
      `${host} is a banking, payment, crypto, account or password site. The agent is never allowed to use it; ask the user to do this themselves.`,
    );
  }
  if ((await getPrefs()).siteMode === "all") return;
  if (await siteAllowed(host)) return;
  let ask = pendingSites.get(host);
  if (!ask) {
    ask = askUser("site", host, "", tabId, agent);
    pendingSites.set(host, ask);
    void ask.finally(() => pendingSites.delete(host));
  }
  const decision = await ask;
  if (decision === "deny" || decision === "timeout") refuse(decision, `using ${host}`);
  if (decision === "always") {
    const { allowedSites = {} } = (await chrome.storage.local.get("allowedSites")) as { allowedSites?: Record<string, string> };
    await chrome.storage.local.set({ allowedSites: { ...allowedSites, [host]: new Date().toISOString() } });
  } else {
    const { sessionSites = {} } = (await chrome.storage.session.get("sessionSites")) as { sessionSites?: Record<string, string> };
    await chrome.storage.session.set({ sessionSites: { ...sessionSites, [host]: new Date().toISOString() } });
  }
}

// ---------------------------------------------------------------------------
// Risky actions
// ---------------------------------------------------------------------------

export async function confirmAction(host: string, what: string, tabId?: number, agent?: string): Promise<void> {
  if (!(await getPrefs()).confirmRisky) return;
  const decision = await askUser("action", host, what, tabId, agent);
  if (decision === "deny" || decision === "timeout") refuse(decision, what);
}

export interface UploadFile {
  path: string;
  name: string;
  size: number;
}

function humanSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Files inside the user's upload folders go through silently. Anything else always asks,
 * even with risky-action prompts turned off: a hijacked agent must not be able to send
 * arbitrary files from the disk to a website.
 */
export async function confirmUpload(host: string, files: UploadFile[], tabId?: number, agent?: string): Promise<void> {
  const { uploadFolders } = await getPrefs();
  if (files.every((f) => inFolders(f.path, uploadFolders))) return;
  const list = files.map((f) => `${f.name} (${humanSize(f.size)})`).join(", ");
  const decision = await askUser("action", host, `upload ${list}`, tabId, agent);
  if (decision === "deny" || decision === "timeout") refuse(decision, `upload ${list}`);
}

// ---------------------------------------------------------------------------
// Pause switch
// ---------------------------------------------------------------------------

let paused = false;
const pauseListeners = new Set<(p: boolean) => void>();

export const isPaused = () => paused;
export const onPauseChange = (fn: (p: boolean) => void) => pauseListeners.add(fn);

export async function loadPaused(): Promise<void> {
  const s = await chrome.storage.local.get("paused");
  paused = s.paused === true;
  pauseListeners.forEach((fn) => fn(paused));
}

export async function setPaused(value: boolean): Promise<void> {
  paused = value;
  await chrome.storage.local.set({ paused: value });
  if (value) denyAllPending();
  pauseListeners.forEach((fn) => fn(value));
}

/** Tools that stay available while paused, because they cannot change a page. */
export const ALLOWED_WHILE_PAUSED = new Set<ToolName>(["tabs_list", "tab_close"]);

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export interface AuditEntry {
  time: string;
  /** Which agent acted, e.g. "Claude" or "Antigravity". */
  agent?: string;
  tool: string;
  site?: string;
  tabId?: number;
  detail: string;
  outcome: string;
}

const MAX_LOG = 500;
let logQueue: Promise<void> = Promise.resolve();

export function audit(entry: AuditEntry): Promise<void> {
  // Serialize writes so concurrent tool calls don't overwrite each other.
  logQueue = logQueue.then(async () => {
    const { auditLog = [] } = (await chrome.storage.local.get("auditLog")) as { auditLog?: AuditEntry[] };
    auditLog.push(entry);
    if (auditLog.length > MAX_LOG) auditLog.splice(0, auditLog.length - MAX_LOG);
    await chrome.storage.local.set({ auditLog });
  }).catch(() => undefined);
  return logQueue;
}

/** A short, privacy-safe description of a call: typed text and form values are never stored. */
export function summarize(tool: string, args: Record<string, unknown>, result?: Record<string, unknown>): string {
  const ref = typeof args.ref === "string" ? args.ref : undefined;
  switch (tool) {
    case "tab_open":
      return String(args.url ?? "blank tab");
    case "navigate":
      return String(args.url ?? args.direction ?? "");
    case "click":
      return result?.clicked ? `clicked ${String(result.clicked)}` : ref ? `click ${ref}` : `click at ${args.x},${args.y}`;
    case "type":
      const n = String(args.text ?? "").length;
      return `typed ${n} character${n === 1 ? "" : "s"}${ref ? ` into ${ref}` : ""}${result?.target ? ` (${String(result.target)})` : ""}`;
    case "press_key":
      return `keys: ${String(args.keys ?? "")}`;
    case "form_input":
      return `set ${result?.target ? String(result.target) : ref} (${typeof args.value === "boolean" ? args.value : "value hidden"})`;
    case "upload_file":
      return `uploaded ${Array.isArray(args.files) ? (args.files as Array<{ name: string }>).map((f) => f.name).join(", ") : ""}${result?.target ? ` via ${String(result.target)}` : ""}`;
    case "find":
      return `query: ${String(args.query ?? "")}`;
    case "network_requests":
      return args.requestId ? `body of ${String(args.requestId)}` : args.record !== undefined ? `record=${args.record}` : "list";
    default:
      return args.tabId !== undefined ? `tab ${args.tabId}` : "";
  }
}
