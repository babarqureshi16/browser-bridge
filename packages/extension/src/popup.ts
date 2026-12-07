import { LINKS, SUPPORT_CARD_MIN_ACTIONS } from "./links.js";
import { getPrefs, setPrefs } from "./prefs.js";

type Status = { state: string; lastError: string; port: number; paired: boolean; paused: boolean; pendingApprovals: number };

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = el<HTMLDivElement>("status");
const pairedEl = el<HTMLParagraphElement>("paired");
const pauseBtn = el<HTMLButtonElement>("pause");
const formEl = el<HTMLFormElement>("pair");
const portEl = el<HTMLInputElement>("port");
const codeEl = el<HTMLInputElement>("code");
const pairBtn = el<HTMLButtonElement>("pairBtn");
const errorEl = el<HTMLDivElement>("error");
const repairBtn = el<HTMLButtonElement>("repair");
const forgetBtn = el<HTMLButtonElement>("forget");

let portFilled = false;
let formOpened = false; // the user asked to pair again
let paused = false;

function label(s: Status): string {
  if (s.paused) return "Paused: the agent cannot use any page until you resume.";
  switch (s.state) {
    case "connected":
      return "Connected to the MCP server";
    case "connecting":
      return "Connecting…";
    case "needs_pairing":
      return s.lastError ? `Not paired (${s.lastError})` : "Not paired yet. Enter the code your agent shows.";
    default:
      return s.paired
        ? `Waiting for the MCP server on port ${s.port}. It starts when your agent loads it.`
        : `Not connected (${s.lastError || "retrying"})`;
  }
}

async function renderSummary(): Promise<void> {
  const prefs = await getPrefs();
  const { allowedSites = {} } = (await chrome.storage.local.get("allowedSites")) as { allowedSites?: Record<string, string> };
  const n = Object.keys(allowedSites).length;
  const sites = el("site-summary");
  sites.className = prefs.siteMode === "all" ? "warn" : "";
  sites.textContent =
    prefs.siteMode === "all" ? "all allowed without asking" : `ask for new sites${n ? ` · ${n} always allowed` : ""}`;
  const risky = el("risky-summary");
  risky.className = prefs.confirmRisky ? "" : "warn";
  risky.textContent = prefs.confirmRisky ? "ask first" : "don't ask";
}

async function refresh(): Promise<void> {
  const s = (await chrome.runtime.sendMessage({ type: "status" })) as Status;
  paused = s.paused;
  statusEl.textContent = label(s);
  statusEl.dataset.state = s.state;
  statusEl.dataset.paused = String(s.paused);
  pauseBtn.textContent = s.paused ? "Resume agent" : "Pause agent";
  pauseBtn.dataset.paused = String(s.paused);
  if (!portFilled) {
    portEl.value = String(s.port);
    portFilled = true;
  }
  pairedEl.hidden = !s.paired;
  el("pending").hidden = !s.pendingApprovals;
  formEl.hidden = s.paired && !formOpened;
  repairBtn.hidden = !s.paired || formOpened;
  forgetBtn.hidden = !s.paired;
}

pauseBtn.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "pause", paused: !paused });
  await refresh();
});

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorEl.textContent = "";
  pairBtn.disabled = true;
  const r = (await chrome.runtime.sendMessage({
    type: "pair",
    code: codeEl.value.trim(),
    port: Number(portEl.value),
  })) as { ok: boolean; error?: string };
  pairBtn.disabled = false;
  if (r.ok) {
    codeEl.value = "";
    formOpened = false;
  } else {
    errorEl.textContent = r.error ?? "Pairing failed.";
  }
  await refresh();
});

repairBtn.addEventListener("click", () => {
  formOpened = true;
  void refresh();
});

forgetBtn.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "forget" });
  formOpened = false;
  await refresh();
});

el<HTMLButtonElement>("showApproval").addEventListener("click", () => void chrome.runtime.sendMessage({ type: "focusApproval" }));
el<HTMLButtonElement>("settings").addEventListener("click", () => void chrome.runtime.openOptionsPage());
el<HTMLButtonElement>("log").addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("log.html") });
});

void chrome.commands.getAll().then((cmds) => {
  const shortcut = cmds.find((c) => c.name === "toggle-pause")?.shortcut;
  if (shortcut) el("shortcut").textContent = shortcut;
  else el("shortcut-hint").textContent = "Tip: set a pause shortcut at chrome://extensions/shortcuts.";
});

// --- support card: at most once per browser session, never on websites, easy to turn off ---

async function maybeShowSupportCard(): Promise<void> {
  const links: Array<[string, string]> = [
    ["link-star", LINKS.github],
    ["link-support", LINKS.support],
    ["link-pro", LINKS.proWaitlist],
  ];
  if (!links.some(([, url]) => url)) return;
  if (!(await getPrefs()).showSupportCard) return;
  const { supportCardShown } = await chrome.storage.session.get("supportCardShown");
  if (supportCardShown) return;
  // Only after the user has seen it work, so new users aren't asked for anything.
  const { auditLog = [] } = (await chrome.storage.local.get("auditLog")) as { auditLog?: unknown[] };
  if (auditLog.length < SUPPORT_CARD_MIN_ACTIONS) return;

  await chrome.storage.session.set({ supportCardShown: true });
  for (const [id, url] of links) {
    const a = el<HTMLAnchorElement>(id);
    if (!url) continue;
    a.hidden = false;
    a.addEventListener("click", (e) => {
      e.preventDefault();
      void chrome.tabs.create({ url });
    });
  }
  el("support").hidden = false;
}

el<HTMLButtonElement>("support-close").addEventListener("click", () => {
  el("support").hidden = true;
});
el<HTMLButtonElement>("support-never").addEventListener("click", async () => {
  el("support").hidden = true;
  await setPrefs({ showSupportCard: false });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.allowedSites || changes.prefs) void renderSummary();
});
void maybeShowSupportCard();
void renderSummary();
void refresh();
setInterval(() => void refresh(), 1000);
