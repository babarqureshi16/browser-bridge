import {
  AGENT_GROUP_TITLE,
  groupTitleFor,
  DEFAULT_PORT,
  type ErrorCode,
  type ExtensionToServer,
  type ServerToExtension,
  type TabInfo,
  type ToolArgs,
  type ToolName,
  type ToolResults,
} from "@bb/protocol";
import { ToolError } from "./errors.js";
import {
  ALLOWED_WHILE_PAUSED,
  answerApproval,
  audit,
  confirmAction,
  confirmUpload,
  ensureSiteAllowed,
  focusPendingApprovals,
  isPaused,
  onApprovalWaiting,
  pendingApprovalCount,
  loadPaused,
  onPauseChange,
  setPaused,
  summarize,
} from "./safety.js";
import { getPrefs } from "./prefs.js";

// ---------------------------------------------------------------------------
// Connection to the local MCP server
// ---------------------------------------------------------------------------

type State = "disconnected" | "connecting" | "connected" | "needs_pairing";
type PairResult = { ok: boolean; error?: string };

const VERSION = chrome.runtime.getManifest().version;
const PING_MS = 20_000;
const MAX_BACKOFF_MS = 30_000;
const PAIR_TIMEOUT_MS = 8_000;

let ws: WebSocket | undefined;
let state: State = "disconnected";
let lastError = "";
let backoffMs = 1_000;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let pendingPairCode: string | undefined;
let pairWaiter: ((r: PairResult) => void) | undefined;

async function getSettings(): Promise<{ port: number; token?: string }> {
  const s = await chrome.storage.local.get(["port", "token"]);
  return { port: typeof s.port === "number" ? s.port : DEFAULT_PORT, token: s.token as string | undefined };
}

function setState(next: State, error = ""): void {
  state = next;
  lastError = error;
  const badge: Record<State, [string, string]> = {
    connected: ["ON", "#1e8e3e"],
    connecting: ["…", "#5f6368"],
    disconnected: ["OFF", "#5f6368"],
    needs_pairing: ["!", "#e37400"],
  };
  const [text, color] = isPaused() ? ["II", "#b3261e"] : pendingApprovalCount() > 0 ? ["?", "#e37400"] : badge[next];
  void chrome.action.setBadgeText({ text });
  void chrome.action.setBadgeBackgroundColor({ color });
}

function send(msg: ExtensionToServer): void {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function finishPair(result: PairResult): void {
  const waiter = pairWaiter;
  pairWaiter = undefined;
  pendingPairCode = undefined;
  waiter?.(result);
}

function disconnect(): void {
  clearTimeout(reconnectTimer);
  clearInterval(pingTimer);
  const old = ws;
  ws = undefined;
  if (old) {
    old.onclose = null;
    old.close();
  }
}

function scheduleReconnect(): void {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => void connect(), backoffMs);
  backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
}

let connectStarting = false;
/** Bumped when pairing or the port changes, so a connect that started earlier knows its settings are stale. */
let settingsGeneration = 0;

async function connect(): Promise<void> {
  // The alarm, the retry timer and startup can all call this at once. Without
  // this guard each opened its own socket; the server kept one and closed the
  // other, and that close wrongly flipped the status to "disconnected".
  if (connectStarting) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  connectStarting = true;
  const generation = settingsGeneration;
  let port: number;
  let token: string | undefined;
  try {
    ({ port, token } = await getSettings());
  } finally {
    connectStarting = false;
  }
  // A pairing (or port change) began while we were reading settings: its own connect()
  // returned early because of the guard above, so start over with the new settings.
  if (generation !== settingsGeneration) return connect();
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (!token && !pendingPairCode) {
    setState("needs_pairing");
    return;
  }

  clearTimeout(reconnectTimer);
  setState("connecting");
  const sock = new WebSocket(`ws://127.0.0.1:${port}`);
  ws = sock;

  sock.onopen = () => {
    if (pendingPairCode) send({ type: "pair", code: pendingPairCode, extensionVersion: VERSION });
    else send({ type: "hello", token: token!, extensionVersion: VERSION });
  };
  sock.onmessage = (ev) => {
    if (ws !== sock) return; // a replaced socket
    try {
      void handleMessage(JSON.parse(String(ev.data)) as ServerToExtension);
    } catch {
      // ignore malformed frames
    }
  };
  sock.onerror = () => {
    // onclose follows and handles the retry
  };
  sock.onclose = () => {
    if (ws !== sock) return; // a replaced socket closing says nothing about the current one
    ws = undefined;
    clearInterval(pingTimer);
    if (pendingPairCode) finishPair({ ok: false, error: `Could not reach the MCP server on port ${port}. Is it running?` });
    if (state === "needs_pairing") return;
    setState("disconnected", `No MCP server on port ${port}`);
    scheduleReconnect();
  };
}

async function handleMessage(msg: ServerToExtension): Promise<void> {
  switch (msg.type) {
    case "paired":
      await chrome.storage.local.set({ token: msg.token });
      finishPair({ ok: true });
      break;
    case "welcome":
      backoffMs = 1_000;
      setState("connected");
      clearInterval(pingTimer);
      pingTimer = setInterval(() => send({ type: "ping" }), PING_MS);
      break;
    case "rejected":
      setState("needs_pairing", msg.reason);
      if (pendingPairCode) finishPair({ ok: false, error: msg.reason });
      else await chrome.storage.local.remove("token");
      break;
    case "ping":
      send({ type: "pong" });
      break;
    case "request":
      await handleRequest(msg.id, msg.tool, msg.args, typeof msg.agent === "string" && msg.agent ? msg.agent : "Agent");
      break;
  }
}

async function pair(code: string, port: number): Promise<PairResult> {
  if (!/^\d{6}$/.test(code)) return { ok: false, error: "Enter the 6-digit pairing code." };
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return { ok: false, error: "Port must be between 1024 and 65535." };
  finishPair({ ok: false, error: "Superseded by a newer pairing attempt." });
  await chrome.storage.local.set({ port });
  disconnect();
  pendingPairCode = code;
  settingsGeneration++;
  const result = new Promise<PairResult>((resolve) => {
    pairWaiter = resolve;
    setTimeout(() => {
      if (pairWaiter === resolve) finishPair({ ok: false, error: "No answer from the MCP server." });
    }, PAIR_TIMEOUT_MS);
  });
  void connect();
  return result;
}

async function forget(): Promise<void> {
  disconnect();
  settingsGeneration++;
  await chrome.storage.local.remove("token");
  setState("needs_pairing");
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const LOAD_TIMEOUT_MS = 20_000;

function assertHttp(url: string): void {
  if (!/^https?:\/\//i.test(url)) throw new ToolError("BAD_ARGS", `Only http(s) URLs are allowed: ${url}`);
}

function toInfo(t: chrome.tabs.Tab): TabInfo {
  return { tabId: t.id!, title: t.title ?? "", url: t.url || t.pendingUrl || "", active: !!t.active, status: t.status };
}

type GroupColor = NonNullable<chrome.tabGroups.TabGroup["color"]>;

/** Who is calling: each agent (Claude, Antigravity…) works only in its own tab group. */
interface Ctx {
  agent: string;
}

/** The agent a tab group belongs to, from its title "Agent · Claude", or undefined. */
function agentOfGroupTitle(title: string | undefined): string | undefined {
  const prefix = `${AGENT_GROUP_TITLE} · `;
  return title?.startsWith(prefix) ? title.slice(prefix.length) : undefined;
}

const GROUP_COLORS: Record<string, GroupColor> = { Claude: "orange", Antigravity: "blue", Cursor: "purple" };
function groupColor(agent: string): GroupColor {
  const known = GROUP_COLORS[agent];
  if (known) return known;
  const spare: GroupColor[] = ["cyan", "green", "pink", "yellow", "red", "grey"];
  let h = 0;
  for (const ch of agent) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return spare[h % spare.length]!;
}

async function agentGroupIds(agent: string): Promise<number[]> {
  const groups = await chrome.tabGroups.query({ title: groupTitleFor(agent) });
  return groups.map((g) => g.id);
}

/** The agent may only touch tabs inside an "Agent" tab group. */
async function ownedTab(tabId: number, agent: string): Promise<chrome.tabs.Tab> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    throw new ToolError("TAB_NOT_FOUND", `No tab with id ${tabId}.`);
  }
  const groups = await agentGroupIds(agent);
  if (tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE || !groups.includes(tab.groupId)) {
    throw new ToolError(
      "TAB_NOT_OWNED",
      `Tab ${tabId} is not in your "${groupTitleFor(agent)}" tab group${await ownerNote(tab)}. Open your own tab with tab_open; the user can drag a tab into your group to share it.`,
    );
  }
  return tab;
}

/**
 * Resolves when the tab finishes loading, is closed, or after a timeout.
 * Call it BEFORE starting a navigation; pass checkNow for a tab that may already be loaded.
 */
function waitForLoad(tabId: number, checkNow: boolean): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve();
    };
    const onUpdated = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === "complete") done();
    };
    const onRemoved = (id: number) => {
      if (id === tabId) done();
    };
    const timer = setTimeout(done, LOAD_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    if (checkNow) {
      chrome.tabs.get(tabId).then(
        (t) => t.status === "complete" && done(),
        () => done(),
      );
    }
  });
}

/** " (it belongs to Claude)" when another agent's group holds the tab. */
async function ownerNote(tab: chrome.tabs.Tab): Promise<string> {
  if (tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return "";
  const other = agentOfGroupTitle((await chrome.tabGroups.get(tab.groupId).catch(() => undefined))?.title);
  return other ? ` (it belongs to ${other})` : "";
}

async function createTab(url: string, active: boolean, agent: string): Promise<chrome.tabs.Tab> {
  const [group] = await chrome.tabGroups.query({ title: groupTitleFor(agent) });
  if (group) {
    const tab = await chrome.tabs.create({ windowId: group.windowId, url, active });
    await chrome.tabs.group({ groupId: group.id, tabIds: tab.id! });
    return tab;
  }
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.create({ url, active });
  } catch {
    // No normal window is open: make one.
    const win = await chrome.windows.create({ url, focused: active });
    tab = win!.tabs![0]!;
  }
  const groupId = await chrome.tabs.group({ tabIds: tab.id! });
  await chrome.tabGroups.update(groupId, { title: groupTitleFor(agent), color: groupColor(agent) });
  return tab;
}

/**
 * chrome.tabs.goBack skips entries the user never interacted with (Chromium's
 * history-manipulation intervention), which is every page an agent opens. Fall
 * back to the page's own history API, which still walks those entries.
 */
async function historyStep(tabId: number, direction: "back" | "forward"): Promise<void> {
  try {
    await (direction === "back" ? chrome.tabs.goBack(tabId) : chrome.tabs.goForward(tabId));
    return;
  } catch {
    // fall through
  }
  const before = (await chrome.tabs.get(tabId)).url;
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (step: number) => history.go(step),
    args: [direction === "back" ? -1 : 1],
  });
  // history.go is async and silently does nothing at either end of the history.
  await new Promise((r) => setTimeout(r, 300));
  const after = await chrome.tabs.get(tabId);
  if (after.url === before && after.status === "complete") {
    throw new ToolError("BAD_ARGS", `There is no page to go ${direction} to in this tab.`);
  }
}

/** Runs inside the page. Must be self-contained (no outer variables). */
function extractText(): { title: string; url: string; text: string } {
  const read = (el: Element | null) => ((el as HTMLElement | null)?.innerText ?? "").trim();
  const main = read(document.querySelector("main, [role='main'], article"));
  const body = read(document.body);
  const text = (main.length >= 200 ? main : body).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  return { title: document.title, url: location.href, text };
}

// --- page script (content.js) -----------------------------------------------

type PageFailure = { bbError: { code: ErrorCode; message: string } };

async function readableTab(tabId: number, agent: string): Promise<chrome.tabs.Tab> {
  const tab = await ownedTab(tabId, agent);
  if (!/^https?:/i.test(tab.url ?? "")) {
    throw new ToolError("RESTRICTED_URL", `Cannot use "${tab.url || "this page"}". Only http(s) pages work.`);
  }
  return tab;
}

/** Calls a method of the page script in the tab's top frame. */
declare const __BUILD_ID__: string;

/** Errors Chrome gives when the page navigated (or reloaded) while a script was running in it. */
const PAGE_CHANGED = /frame with id \d+ was removed|frame was removed|no frame with id|frame.*(detached|navigated)|document was unloaded/i;

async function inPage<T>(tabId: number, method: string, ...args: unknown[]): Promise<T> {
  try {
    return await inPageOnce<T>(tabId, method, args);
  } catch (err) {
    // The page navigated mid-call (a redirect, a click that loaded a new page…):
    // wait for the new page and try once more instead of failing with a confusing error.
    if (!(err instanceof ToolError && err.pageChanged)) throw err;
    await waitForLoad(tabId, true);
    try {
      return await inPageOnce<T>(tabId, method, args);
    } catch (again) {
      if (again instanceof ToolError && again.pageChanged) {
        throw new ToolError("INTERNAL", "The page kept navigating while it was being read. Wait a moment and try again.");
      }
      throw again;
    }
  }
}

async function inPageOnce<T>(tabId: number, method: string, args: unknown[]): Promise<T> {
  let result: unknown;
  try {
    // One round trip in the usual case: call straight into the page script, and only
    // inject it when it's missing (new page) or from an older build.
    const call = () =>
      chrome.scripting.executeScript({
        target: { tabId },
        func: (m: string, a: unknown[], build: string) => {
          const api = (globalThis as unknown as { __bb?: Record<string, (...x: unknown[]) => unknown> & { __build?: string } }).__bb;
          return api && api.__build === build ? api[m]!(...a) : { __bbMissing: true };
        },
        args: [method, args, __BUILD_ID__],
      });
    let [res] = await call();
    if (res?.result && typeof res.result === "object" && "__bbMissing" in res.result) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      [res] = await call();
    }
    result = res?.result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (PAGE_CHANGED.test(message)) {
      throw Object.assign(new ToolError("INTERNAL", `The page navigated while it was being read: ${message}`), { pageChanged: true });
    }
    throw new ToolError("RESTRICTED_URL", `Chrome blocked access to this page: ${message}`);
  }
  if (result && typeof result === "object" && "bbError" in result) {
    const { code, message } = (result as PageFailure).bbError;
    throw new ToolError(code, message);
  }
  return result as T;
}

// --- Chrome DevTools Protocol for real (trusted) input -----------------------

// Agents think for a minute or more between steps; staying attached avoids the debugging bar
// appearing and disappearing (which shifts the page) and the cost of re-attaching each step.
const DETACH_AFTER_MS = 3 * 60_000;
/** Tabs we are attached to; the value is the pending idle-detach timer. */
const attached = new Map<number, ReturnType<typeof setTimeout> | undefined>();

// --- network recording and CDP event routing ---
type CdpListener = (method: string, params: Record<string, any>) => void;
interface NetEntry {
  id: string;
  method: string;
  url: string;
  type?: string;
  status?: number;
  mimeType?: string;
  bytes?: number;
  start: number;
  end?: number;
  error?: string;
}
const MAX_RECORDED = 500;
const recordings = new Map<number, { entries: Map<string, NetEntry>; order: string[] }>();
const listeners = new Map<number, Set<CdpListener>>();

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (source.tabId === undefined) return;
  const p = (params ?? {}) as Record<string, any>;
  listeners.get(source.tabId)?.forEach((fn) => fn(method, p));
  const rec = recordings.get(source.tabId);
  if (!rec || !method.startsWith("Network.")) return;
  const e = rec.entries.get(p.requestId);
  switch (method) {
    case "Network.requestWillBeSent":
      if (!e) {
        rec.order.push(p.requestId);
        if (rec.order.length > MAX_RECORDED) rec.entries.delete(rec.order.shift()!);
      }
      rec.entries.set(p.requestId, { id: p.requestId, method: p.request.method, url: p.request.url, type: p.type, start: p.timestamp });
      break;
    case "Network.responseReceived":
      if (e) Object.assign(e, { status: p.response.status, mimeType: p.response.mimeType, type: p.type ?? e.type });
      break;
    case "Network.loadingFinished":
      if (e) Object.assign(e, { bytes: p.encodedDataLength, end: p.timestamp });
      break;
    case "Network.loadingFailed":
      if (e) Object.assign(e, { error: `${p.errorText}${p.canceled ? " (canceled)" : ""}`, end: p.timestamp });
      break;
  }
});

chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId === undefined) return;
  clearTimeout(attached.get(source.tabId));
  attached.delete(source.tabId);
  recordings.delete(source.tabId); // e.g. the user clicked "Cancel" on Chrome's debugging bar
});
chrome.tabs.onRemoved.addListener((tabId) => {
  recordings.delete(tabId);
  listeners.delete(tabId);
});

function scheduleDetach(tabId: number): void {
  clearTimeout(attached.get(tabId));
  if (recordings.has(tabId)) {
    attached.set(tabId, undefined); // stay attached while recording network traffic
    return;
  }
  attached.set(
    tabId,
    setTimeout(() => {
      attached.delete(tabId);
      chrome.debugger.detach({ tabId }).catch(() => undefined);
    }, DETACH_AFTER_MS),
  );
}

async function cdp<T = unknown>(tabId: number, method: string, params?: object): Promise<T> {
  if (!attached.has(tabId)) {
    try {
      await chrome.debugger.attach({ tabId }, "1.3");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/already attached/i.test(msg)) throw new ToolError("INTERNAL", `Could not attach to the tab: ${msg}`);
    }
    // Lets a background tab receive input and focus as if it were in front.
    await chrome.debugger.sendCommand({ tabId }, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined);
  }
  scheduleDetach(tabId);
  return (await chrome.debugger.sendCommand({ tabId }, method, params)) as T;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ToolError("TIMEOUT", `${what} did not finish within ${ms / 1000}s.`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

async function mouseClick(tabId: number, x: number, y: number): Promise<void> {
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}

const MODIFIERS: Record<string, number> = { alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, win: 4, shift: 8 };
type KeyDef = { key: string; code: string; vk: number; text?: string };
const NAMED_KEYS: Record<string, KeyDef> = {
  enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  return: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  tab: { key: "Tab", code: "Tab", vk: 9 },
  escape: { key: "Escape", code: "Escape", vk: 27 },
  esc: { key: "Escape", code: "Escape", vk: 27 },
  backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  delete: { key: "Delete", code: "Delete", vk: 46 },
  space: { key: " ", code: "Space", vk: 32, text: " " },
  arrowup: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  arrowdown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  arrowleft: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  arrowright: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  up: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  down: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  left: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  right: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  home: { key: "Home", code: "Home", vk: 36 },
  end: { key: "End", code: "End", vk: 35 },
  pageup: { key: "PageUp", code: "PageUp", vk: 33 },
  pagedown: { key: "PageDown", code: "PageDown", vk: 34 },
  insert: { key: "Insert", code: "Insert", vk: 45 },
};

function parseCombo(combo: string): { def: KeyDef; modifiers: number } {
  const parts = combo.split("+").filter(Boolean);
  const keyName = parts.pop();
  if (!keyName) throw new ToolError("BAD_ARGS", `Empty key in "${combo}".`);
  let modifiers = 0;
  for (const m of parts) {
    const bit = MODIFIERS[m.toLowerCase()];
    if (bit === undefined) throw new ToolError("BAD_ARGS", `Unknown modifier "${m}" in "${combo}". Use ctrl, alt, shift or meta.`);
    modifiers |= bit;
  }
  const lower = keyName.toLowerCase();
  const named = NAMED_KEYS[lower];
  if (named) return { def: named, modifiers };
  const fn = /^f([1-9]|1[0-2])$/.exec(lower);
  if (fn) return { def: { key: `F${fn[1]}`, code: `F${fn[1]}`, vk: 111 + Number(fn[1]) }, modifiers };
  if ([...keyName].length === 1) {
    const shifted = (modifiers & 8) !== 0;
    if (/^[a-z]$/i.test(keyName)) {
      const up = keyName.toUpperCase();
      const ch = shifted ? up : keyName.toLowerCase();
      return { def: { key: ch, code: `Key${up}`, vk: up.charCodeAt(0), text: ch }, modifiers };
    }
    if (/^\d$/.test(keyName)) return { def: { key: keyName, code: `Digit${keyName}`, vk: keyName.charCodeAt(0), text: keyName }, modifiers };
    return { def: { key: keyName, code: "", vk: 0, text: keyName }, modifiers };
  }
  throw new ToolError("BAD_ARGS", `Unknown key "${keyName}". Examples: Enter, Tab, Escape, ArrowDown, ctrl+a, F5.`);
}

async function pressCombo(tabId: number, combo: string): Promise<void> {
  const { def, modifiers } = parseCombo(combo);
  // Text is only produced when no shortcut modifier (ctrl/alt/meta) is held.
  const text = def.text !== undefined && (modifiers & 7) === 0 ? def.text : undefined;
  const base = { key: def.key, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk, modifiers };
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: text ? "keyDown" : "rawKeyDown", text, unmodifiedText: text });
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: "keyUp" });
}

/** After an action, give a triggered navigation time to start, then wait for it. */
async function settle(tabId: number): Promise<void> {
  await new Promise((r) => setTimeout(r, 250));
  await waitForLoad(tabId, true);
}

async function pageInfo(tabId: number): Promise<{ title: string; url: string }> {
  const t = await chrome.tabs.get(tabId);
  return { title: t.title ?? "", url: t.url ?? "" };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function kb(bytes: number | undefined): string {
  if (bytes === undefined) return "?";
  return bytes < 1024 ? `${bytes}B` : `${(bytes / 1024).toFixed(1)}KB`;
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Turns console.log arguments (CDP RemoteObjects) into readable text. Replayed
 * messages carry no preview for objects, so those are serialized in the page
 * while the Runtime domain is still enabled.
 */
async function formatArgs(tabId: number, args: Array<Record<string, any>> = []): Promise<string> {
  const parts: string[] = [];
  for (const a of args) {
    if (a.type === "string") parts.push(String(a.value));
    else if (a.value !== undefined) parts.push(JSON.stringify(a.value));
    else if (a.objectId && a.type === "object" && a.subtype !== "error" && a.subtype !== "node") {
      const r = await cdp<{ result: { value?: string } }>(tabId, "Runtime.callFunctionOn", {
        objectId: a.objectId,
        functionDeclaration:
          "function () { try { return JSON.stringify(this).slice(0, 500); } catch (e) { return String(this); } }",
        returnByValue: true,
      }).catch(() => undefined);
      parts.push(r?.result.value ?? String(a.description ?? "Object"));
    } else parts.push(String(a.description ?? a.unserializableValue ?? a.type));
  }
  return parts.join(" ");
}

function where(url?: string, line?: number): string {
  if (!url) return "";
  return ` (${url}${line !== undefined && line >= 0 ? `:${line + 1}` : ""})`;
}

/**
 * Chrome keeps each page's console messages and uncaught errors (up to about
 * 1000) and replays them to a debugger that enables the Runtime domain, so this
 * also returns messages logged before the agent ever looked.
 */
async function collectConsole(tabId: number): Promise<Array<{ level: string; text: string; time: number }>> {
  const out: Array<{ level: string; text: string; time: number }> = [];
  const pendingArgs: Array<{ entry: { text: string }; args: Array<Record<string, any>>; suffix: string }> = [];
  const listener: CdpListener = (method, p) => {
    if (method === "Runtime.consoleAPICalled") {
      const frame = p.stackTrace?.callFrames?.[0];
      const entry = { level: p.type, text: "", time: p.timestamp };
      out.push(entry);
      pendingArgs.push({ entry, args: p.args, suffix: where(frame?.url, frame?.lineNumber) });
    } else if (method === "Runtime.exceptionThrown") {
      const d = p.exceptionDetails ?? {};
      const msg = d.exception?.description ?? d.text ?? "Uncaught error";
      out.push({ level: "error", text: `${String(msg).startsWith("Uncaught") ? "" : "Uncaught "}${msg}${where(d.url, d.lineNumber)}`, time: p.timestamp });
    } else if (method === "Log.entryAdded") {
      const e = p.entry ?? {};
      out.push({ level: e.level, text: `${e.text}${where(e.url, e.lineNumber)}`, time: e.timestamp });
    }
  };
  let set = listeners.get(tabId);
  if (!set) listeners.set(tabId, (set = new Set()));
  set.add(listener);
  try {
    await cdp(tabId, "Runtime.enable");
    await cdp(tabId, "Log.enable");
    await sleep(300); // replayed events arrive just after enable returns
    set.delete(listener);
    for (const { entry, args, suffix } of pendingArgs) entry.text = (await formatArgs(tabId, args)) + suffix;
  } finally {
    set.delete(listener);
    await cdp(tabId, "Runtime.disable").catch(() => undefined);
    await cdp(tabId, "Log.disable").catch(() => undefined);
  }
  const seen = new Set<string>();
  return out
    .filter((e) => {
      const key = `${e.level}|${e.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.time - b.time);
}

async function captureScreenshot(tabId: number, params: object): Promise<{ data: string }> {
  return cdp<{ data: string }>(tabId, "Page.captureScreenshot", params);
}

// --- file uploads -------------------------------------------------------------

/** Resolves with the next matching CDP event from the tab, or undefined after ms. */
function nextCdpEvent(tabId: number, method: string, ms: number): Promise<Record<string, any> | undefined> {
  return new Promise((resolve) => {
    let set = listeners.get(tabId);
    if (!set) listeners.set(tabId, (set = new Set()));
    const done = (v: Record<string, any> | undefined) => {
      clearTimeout(timer);
      set!.delete(listener);
      resolve(v);
    };
    const listener: CdpListener = (m, p) => m === method && done(p);
    const timer = setTimeout(() => done(undefined), ms);
    set.add(listener);
  });
}

/** Puts files into the file field marked data-bb-upload=marker (searching shadow roots if needed). */
async function setFilesOnMarked(tabId: number, marker: string, paths: string[]): Promise<void> {
  const selector = `[data-bb-upload="${marker}"]`;
  const { root } = await cdp<{ root: { nodeId: number } }>(tabId, "DOM.getDocument", { depth: 0 });
  let { nodeId } = await cdp<{ nodeId: number }>(tabId, "DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) {
    const { searchId, resultCount } = await cdp<{ searchId: string; resultCount: number }>(tabId, "DOM.performSearch", { query: selector });
    if (resultCount > 0) {
      const { nodeIds } = await cdp<{ nodeIds: number[] }>(tabId, "DOM.getSearchResults", { searchId, fromIndex: 0, toIndex: 1 });
      nodeId = nodeIds[0] ?? 0;
    }
    await cdp(tabId, "DOM.discardSearchResults", { searchId }).catch(() => undefined);
  }
  if (!nodeId) throw new ToolError("INTERNAL", "Could not find the file field on the page any more.");
  await cdp(tabId, "DOM.setFileInputFiles", { files: paths, nodeId });
}

/**
 * Clicks a button that opens the file picker, catches the picker before it appears,
 * and hands it the files. Falls back to the page's only file field if no picker opens.
 */
async function uploadThroughButton(
  tabId: number,
  target: { x: number; y: number; desc: string },
  paths: string[],
  names: string,
): Promise<"chooser" | "page-input"> {
  await cdp(tabId, "Page.enable");
  await cdp(tabId, "Page.setInterceptFileChooserDialog", { enabled: true });
  try {
    const opened = nextCdpEvent(tabId, "Page.fileChooserOpened", 5_000);
    if (await showActivity(tabId, `uploading ${names}`, { x: target.x, y: target.y })) await sleep(420);
    await withTimeout(mouseClick(tabId, target.x, target.y), 5_000, "The click");
    const ev = await opened;
    if (ev?.backendNodeId) {
      if (ev.mode === "selectSingle" && paths.length > 1) {
        throw new ToolError("BAD_ARGS", "This upload accepts one file at a time.");
      }
      await cdp(tabId, "DOM.setFileInputFiles", { files: paths, backendNodeId: ev.backendNodeId });
      return "chooser";
    }
    const sole = await inPage<{ marker: string | null; multiple?: boolean }>(tabId, "soleFileInput");
    if (sole.marker) {
      if (!sole.multiple && paths.length > 1) throw new ToolError("BAD_ARGS", "This upload accepts one file at a time.");
      await setFilesOnMarked(tabId, sole.marker, paths);
      return "page-input";
    }
    throw new ToolError(
      "NOT_EDITABLE",
      `Clicking ${target.desc} did not open a file picker, and the page has no single file field. Use read_page or find to locate the upload button.`,
    );
  } finally {
    await cdp(tabId, "Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => undefined);
  }
}

type Handlers = { [K in ToolName]: (args: ToolArgs[K], ctx: Ctx) => Promise<ToolResults[K]> };

const tools: Handlers = {
  async tabs_list(_args, ctx) {
    const ids = await agentGroupIds(ctx.agent);
    const tabs = (await Promise.all(ids.map((groupId) => chrome.tabs.query({ groupId })))).flat();
    return { tabs: tabs.map(toInfo) };
  },

  async tab_open({ url, active }, ctx) {
    if (url) assertHttp(url);
    const tab = await createTab(url ?? "about:blank", active ?? (await getPrefs()).followAgent, ctx.agent);
    if (url) await waitForLoad(tab.id!, true);
    return toInfo(await chrome.tabs.get(tab.id!));
  },

  async tab_close({ tabId }, ctx) {
    await ownedTab(tabId, ctx.agent);
    await chrome.tabs.remove(tabId);
    return { closed: tabId };
  },

  async navigate({ tabId, url, direction }, ctx) {
    await ownedTab(tabId, ctx.agent);
    if (url) assertHttp(url);
    const loaded = waitForLoad(tabId, false);
    try {
      if (url) await chrome.tabs.update(tabId, { url });
      else if (direction === "back" || direction === "forward") await historyStep(tabId, direction);
      else if (direction === "reload") await chrome.tabs.reload(tabId);
      else throw new ToolError("BAD_ARGS", "Pass url or direction.");
    } catch (err) {
      if (err instanceof ToolError) throw err;
      throw new ToolError("BAD_ARGS", err instanceof Error ? err.message : String(err));
    }
    await loaded;
    return toInfo(await chrome.tabs.get(tabId));
  },

  async get_page_text({ tabId, maxChars = 20_000 }, ctx) {
    const tab = await ownedTab(tabId, ctx.agent);
    const url = tab.url ?? "";
    if (!/^https?:/i.test(url)) {
      throw new ToolError("RESTRICTED_URL", `Cannot read "${url || "this page"}". Only http(s) pages can be read.`);
    }
    let result: { title: string; url: string; text: string } | undefined;
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: extractText });
      result = res?.result;
    } catch (err) {
      throw new ToolError("RESTRICTED_URL", `Chrome blocked reading this page: ${err instanceof Error ? err.message : err}`);
    }
    if (!result) throw new ToolError("INTERNAL", "The page returned no text.");
    const truncated = result.text.length > maxChars;
    return {
      tabId,
      title: result.title,
      url: result.url,
      text: truncated ? result.text.slice(0, maxChars) : result.text,
      truncated,
      totalChars: result.text.length,
    };
  },

  async read_page({ tabId, filter = "interactive", maxChars = 30_000 }, ctx) {
    await readableTab(tabId, ctx.agent);
    return inPage<ToolResults["read_page"]>(tabId, "readPage", filter, maxChars);
  },

  async find({ tabId, query }, ctx) {
    await readableTab(tabId, ctx.agent);
    return inPage<ToolResults["find"]>(tabId, "find", query);
  },

  async click({ tabId, ref, x, y }, ctx) {
    await readableTab(tabId, ctx.agent);
    const tab = await chrome.tabs.get(tabId);
    let target: { x: number; y: number; desc: string; covered?: string | null; risky: boolean };
    if (ref) target = await inPage(tabId, "clickTarget", ref);
    else if (x !== undefined && y !== undefined) {
      const at = await inPage<{ desc: string; risky: boolean }>(tabId, "describeAt", x, y);
      target = { x, y, ...at };
    } else throw new ToolError("BAD_ARGS", "Pass a ref, or both x and y.");
    if (target.risky) await confirmAction(hostOf(tab.url), `click ${target.desc}`, tabId, ctx.agent);
    // Let the user see the cursor glide to the target before the click lands.
    if (await showActivity(tabId, `clicking ${target.desc}`, { x: target.x, y: target.y })) await sleep(420);

    let method: "cdp" | "dom" = "cdp";
    try {
      await withTimeout(mouseClick(tabId, target.x, target.y), 5_000, "The click");
    } catch (err) {
      // Only fall back when the real click could not even start; a timed-out
      // click may still land, and clicking again would double-click.
      if (!ref || (err instanceof ToolError && err.code === "TIMEOUT")) throw err;
      await inPage(tabId, "domClick", ref);
      method = "dom";
    }
    await settle(tabId);
    const warning = target.covered ? `Another element (${target.covered}) was on top at the click point and received the click.` : undefined;
    return { clicked: target.desc, method, warning, ...(await pageInfo(tabId)) };
  },

  async type({ tabId, text, ref, clear = false }, ctx) {
    await readableTab(tabId, ctx.agent);
    if (ref) {
      // Click into the field like a person would (visible cursor, real focus events),
      // so pickers and validators on sites like YouTube react as they do for a user.
      const at = await inPage<{ desc: string; x: number | null; y: number | null }>(tabId, "typeTarget", ref);
      if (at.x !== null && at.y !== null) {
        if (await showActivity(tabId, `typing into ${at.desc}`, { x: at.x, y: at.y })) await sleep(420);
        await withTimeout(mouseClick(tabId, at.x, at.y), 5_000, "Clicking the field");
      }
    }
    const { desc } = await inPage<{ desc: string }>(tabId, "focusForTyping", ref ?? null, clear);
    await withTimeout(cdp(tabId, "Input.insertText", { text }), 10_000, "Typing");
    await sleep(250); // let the page validate or reformat the value
    const after = await inPage<{ desc: string; value?: string; problem?: string }>(tabId, "focusedValue");
    return { target: desc, value: after.value, problem: after.problem };
  },

  async press_key({ tabId, keys }, ctx) {
    await readableTab(tabId, ctx.agent);
    const combos = keys.trim().split(/\s+/).filter(Boolean);
    if (combos.length === 0 || combos.length > 50) throw new ToolError("BAD_ARGS", "Pass 1 to 50 keys separated by spaces.");
    combos.forEach(parseCombo); // validate everything before pressing anything
    if (combos.some((c) => /^(enter|return)$/i.test(c))) {
      const risk = await inPage<string | null>(tabId, "enterRisk");
      if (risk) await confirmAction(hostOf((await chrome.tabs.get(tabId)).url), risk, tabId, ctx.agent);
    }
    for (const combo of combos) await withTimeout(pressCombo(tabId, combo), 5_000, `Pressing ${combo}`);
    await settle(tabId);
    return { pressed: combos, ...(await pageInfo(tabId)) };
  },

  async form_input({ tabId, ref, value }, ctx) {
    await readableTab(tabId, ctx.agent);
    return inPage<ToolResults["form_input"]>(tabId, "setValue", ref, value);
  },

  async upload_file({ tabId, ref, files }, ctx) {
    const tab = await readableTab(tabId, ctx.agent);
    if (!files.length) throw new ToolError("BAD_ARGS", "Pass at least one file.");
    await confirmUpload(hostOf(tab.url), files, tabId, ctx.agent);
    const paths = files.map((f) => f.path);
    const names = files.map((f) => f.name).join(", ");
    const target = await inPage<{ kind: "input" | "other"; marker?: string; multiple: boolean; desc: string; x?: number; y?: number }>(
      tabId,
      "uploadTarget",
      ref,
    );
    let method: "input" | "chooser" | "page-input";
    try {
      if (target.kind === "input") {
        if (!target.multiple && paths.length > 1) throw new ToolError("BAD_ARGS", "This upload accepts one file at a time.");
        await showActivity(tabId, `uploading ${names}`);
        await setFilesOnMarked(tabId, target.marker!, paths);
        method = "input";
      } else {
        method = await uploadThroughButton(tabId, { x: target.x!, y: target.y!, desc: target.desc }, paths, names);
      }
    } finally {
      await inPage(tabId, "uploadCleanup").catch(() => undefined);
    }
    await settle(tabId);
    return { target: target.desc, files: files.map((f) => f.name), method, ...(await pageInfo(tabId)) };
  },

  async screenshot({ tabId, fullPage = false, format, quality = 80 }, ctx) {
    const tab = await readableTab(tabId, ctx.agent);
    await inPage(tabId, "activityHide").catch(() => undefined); // keep the overlay out of the image
    const fmt = format ?? (fullPage ? "jpeg" : "png");
    const metrics = await cdp<{
      cssVisualViewport: { pageX: number; pageY: number; clientWidth: number; clientHeight: number };
      cssContentSize: { width: number; height: number };
    }>(tabId, "Page.getLayoutMetrics");
    const dpr =
      (await cdp<{ result: { value?: number } }>(tabId, "Runtime.evaluate", { expression: "window.devicePixelRatio", returnByValue: true }))
        .result.value || 1;
    const MAX = 10_000;
    const vv = metrics.cssVisualViewport;
    const area = fullPage
      ? { x: 0, y: 0, width: Math.min(metrics.cssContentSize.width, MAX), height: Math.min(metrics.cssContentSize.height, MAX) }
      : { x: vv.pageX, y: vv.pageY, width: vv.clientWidth, height: vv.clientHeight };
    // scale 1/dpr makes one image pixel = one CSS pixel, so viewport shots line up with click x,y.
    const params = {
      format: fmt,
      quality: fmt === "jpeg" ? quality : undefined,
      clip: { ...area, scale: 1 / dpr },
      captureBeyondViewport: fullPage,
      fromSurface: true,
    };

    let shot: { data: string };
    let broughtToFront = false;
    try {
      shot = await withTimeout(captureScreenshot(tabId, params), 5_000, "The screenshot");
    } catch (err) {
      if (!(err instanceof ToolError && err.code === "TIMEOUT")) throw err;
      // Chrome does not paint hidden tabs. Show this one for a moment, then put the user's tab back.
      const [previous] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
      await chrome.tabs.update(tabId, { active: true });
      broughtToFront = true;
      try {
        shot = await withTimeout(captureScreenshot(tabId, params), 10_000, "The screenshot");
      } finally {
        if (previous?.id !== undefined && previous.id !== tabId) await chrome.tabs.update(previous.id, { active: true }).catch(() => undefined);
      }
    }
    return {
      data: shot.data,
      mimeType: `image/${fmt}`,
      width: Math.round(area.width),
      height: Math.round(area.height),
      fullPage,
      broughtToFront,
      ...(await pageInfo(tabId)),
    };
  },

  async console_logs({ tabId, onlyErrors = false, pattern, limit = 100 }, ctx) {
    await readableTab(tabId, ctx.agent);
    const q = pattern?.toLowerCase();
    const all = await collectConsole(tabId);
    const picked = all.filter(
      (e) => (!onlyErrors || e.level === "error" || e.level === "assert") && (!q || e.text.toLowerCase().includes(q)),
    );
    const entries = picked.slice(-limit).map((e) => `[${e.level}] ${clip(e.text, 1_000)}`);
    return { entries, total: picked.length, ...(await pageInfo(tabId)) };
  },

  async network_requests({ tabId, urlPattern, limit = 100, record, requestId }, ctx) {
    await readableTab(tabId, ctx.agent);
    if (record === true && !recordings.has(tabId)) {
      await cdp(tabId, "Network.enable", { maxTotalBufferSize: 20_000_000, maxResourceBufferSize: 5_000_000 });
      recordings.set(tabId, { entries: new Map(), order: [] });
      scheduleDetach(tabId);
    } else if (record === false && recordings.has(tabId)) {
      recordings.delete(tabId);
      await cdp(tabId, "Network.disable").catch(() => undefined);
    }

    const rec = recordings.get(tabId);
    const info = await pageInfo(tabId);

    if (requestId) {
      const e = rec?.entries.get(requestId);
      if (!rec || !e) throw new ToolError("BAD_ARGS", `No recorded request ${requestId}. Bodies are only kept for requests recorded with record=true.`);
      let res: { body: string; base64Encoded: boolean };
      try {
        res = await cdp(tabId, "Network.getResponseBody", { requestId });
      } catch (err) {
        throw new ToolError("BAD_ARGS", `Chrome no longer has the body of ${requestId}: ${err instanceof Error ? err.message : err}`);
      }
      const MAX_BODY = 50_000;
      const body = res.base64Encoded
        ? { binaryBytes: Math.floor((res.body.length * 3) / 4), truncated: false }
        : { text: res.body.slice(0, MAX_BODY), truncated: res.body.length > MAX_BODY };
      return {
        ...info,
        source: "recording",
        recording: true,
        entries: [],
        total: 0,
        body: { requestId, url: e.url, mimeType: e.mimeType ?? "", ...body },
      };
    }

    const q = urlPattern?.toLowerCase();
    if (rec) {
      const list = rec.order.map((id) => rec.entries.get(id)!).filter((e) => e && (!q || e.url.toLowerCase().includes(q)));
      const entries = list.slice(-limit).map((e) => {
        const ms = e.end !== undefined ? `${Math.round((e.end - e.start) * 1000)}ms` : "pending";
        const status = e.error ? `FAILED ${e.error}` : (e.status ?? "…");
        return `[${e.id}] ${e.method} ${status} ${(e.type ?? "").toLowerCase()} ${kb(e.bytes)} ${ms} ${clip(e.url, 300)}`;
      });
      return { ...info, source: "recording", recording: true, entries, total: list.length };
    }

    const history = await inPage<{ entries: Array<{ url: string; type: string; status: number; bytes: number; ms: number }> }>(
      tabId,
      "resourceHistory",
    );
    const list = history.entries.filter((e) => !q || e.url.toLowerCase().includes(q));
    const entries = list
      .slice(-limit)
      .map((e) => `${e.status || "???"} ${e.type} ${e.bytes ? kb(e.bytes) : "cached"} ${e.ms}ms ${clip(e.url, 300)}`);
    return { ...info, source: "history", recording: false, entries, total: list.length };
  },
};

function hostOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").hostname;
  } catch {
    return "";
  }
}

/** Tools that read or act on a page's content, so they need the site to be allowed. */
const PAGE_TOOLS = new Set<ToolName>([
  "navigate", "get_page_text", "read_page", "find", "click", "type", "press_key", "form_input",
  "screenshot", "console_logs", "network_requests", "upload_file",
]);

/** Runs before every tool: pause switch, tab ownership, blocked sites and the allowlist. Returns the site. */
async function guard(tool: ToolName, args: Record<string, unknown>, ctx: Ctx): Promise<string | undefined> {
  if (isPaused() && !ALLOWED_WHILE_PAUSED.has(tool)) {
    throw new ToolError("PAUSED", "The user paused the agent from the Browser Bridge extension. Wait until the user resumes it.");
  }
  let url: string | undefined;
  if ((tool === "tab_open" || tool === "navigate") && typeof args.url === "string") {
    if (tool === "navigate") await ownedTab(Number(args.tabId), ctx.agent);
    url = args.url;
  } else if (PAGE_TOOLS.has(tool)) {
    url = (await ownedTab(Number(args.tabId), ctx.agent)).url; // ownership first: never prompt about a tab the agent can't use
  }
  if (!url || !/^https?:/i.test(url)) return undefined;
  const host = hostOf(url);
  if (host) await ensureSiteAllowed(host, typeof args.tabId === "number" ? args.tabId : undefined, ctx.agent);
  return host || undefined;
}

/** What the on-page label says while each tool runs (click sets its own, with the target). */
const ACTIVITY_LABELS: Partial<Record<ToolName, string>> = {
  navigate: "opening a page",
  get_page_text: "reading the page",
  read_page: "reading the page",
  find: "looking for something",
  press_key: "pressing keys",
  form_input: "filling in a form",
  console_logs: "checking the console",
  network_requests: "checking network requests",
};

/**
 * Makes the agent visible: switches to its tab (if "Follow the agent" is on) and shows
 * the glow, label and cursor (if "Show what the agent is doing" is on). Never fails a tool.
 */
async function showActivity(tabId: number, label: string, point?: { x: number; y: number }, hold = false): Promise<boolean> {
  const prefs = await getPrefs();
  if (prefs.followAgent) {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (tab && !tab.active) await chrome.tabs.update(tabId, { active: true }).catch(() => undefined);
  }
  if (!prefs.showActivity) return false;
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    const group = tab && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE ? await chrome.tabGroups.get(tab.groupId).catch(() => undefined) : undefined;
    const agent = agentOfGroupTitle(group?.title);
    await inPage(tabId, "activity", { label, x: point?.x, y: point?.y, hold, agent });
    return true;
  } catch {
    return false; // e.g. a page Chrome won't let extensions touch
  }
}

async function handleRequest(id: string, tool: ToolName, args: unknown, agent: string): Promise<void> {
  const ctx: Ctx = { agent };
  const a = (args ?? {}) as Record<string, unknown>;
  let site: string | undefined;
  try {
    if (!Object.hasOwn(tools, tool)) throw new ToolError("BAD_ARGS", `Unknown tool: ${tool}`);
    site = await guard(tool, a, ctx);
    const label = ACTIVITY_LABELS[tool];
    if (label && typeof a.tabId === "number") await showActivity(a.tabId, label);
    const handler = tools[tool] as (x: unknown, c: Ctx) => Promise<unknown>;
    const result = await handler(a, ctx);
    send({ type: "response", id, ok: true, result });
    void audit({ time: new Date().toISOString(), agent, tool, site, tabId: a.tabId as number | undefined, detail: summarize(tool, a, result as Record<string, unknown>), outcome: "ok" });
  } catch (err) {
    const code: ErrorCode = err instanceof ToolError ? err.code : "INTERNAL";
    send({ type: "response", id, ok: false, error: { code, message: err instanceof Error ? err.message : String(err) } });
    // A refused tab_open/navigate never reached the page, so log the site it was aiming for.
    site ??= typeof a.url === "string" ? hostOf(a.url) || undefined : undefined;
    void audit({ time: new Date().toISOString(), agent, tool, site, tabId: a.tabId as number | undefined, detail: summarize(tool, a), outcome: code });
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener(
  (msg: { type?: string; code?: string; port?: number; id?: string; decision?: string; paused?: boolean }, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg.type === "status") {
    void getSettings().then((s) => sendResponse({ state, lastError, port: s.port, paired: !!s.token, paused: isPaused(), pendingApprovals: pendingApprovalCount() }));
    return true;
  }
  if (msg.type === "approval") {
    // Only the extension's own approval window may answer.
    const fromApprovalPage = sender.url?.startsWith(chrome.runtime.getURL("approve.html")) ?? false;
    sendResponse({ ok: fromApprovalPage && answerApproval(msg.id, msg.decision) });
    return undefined;
  }
  if (msg.type === "focusApproval") {
    void focusPendingApprovals().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "pause") {
    void setPaused(msg.paused === true).then(() => sendResponse({ ok: true, paused: isPaused() }));
    return true;
  }
  if (msg.type === "pair") {
    void pair(String(msg.code ?? "").trim(), Number(msg.port)).then(sendResponse);
    return true;
  }
  if (msg.type === "forget") {
    void forget().then(() => sendResponse({ ok: true }));
    return true;
  }
  return undefined;
  },
);

// Pausing stops everything at once: debugger sessions, recordings and pending prompts.
onPauseChange((p) => {
  setState(state, lastError); // refresh the badge
  if (!p) return;
  recordings.clear();
  for (const tabId of [...attached.keys()]) {
    clearTimeout(attached.get(tabId));
    attached.delete(tabId);
    chrome.debugger.detach({ tabId }).catch(() => undefined);
  }
});
// While an approval window waits: "?" on the toolbar badge, and a held label on the agent's tab.
onApprovalWaiting((tabId, waiting) => {
  setState(state, lastError);
  if (tabId === undefined) return;
  if (waiting) void showActivity(tabId, "waiting for your OK in the Browser Bridge window", undefined, true);
  else void showActivity(tabId, "continuing");
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-pause") void setPaused(!isPaused());
});
void loadPaused();

// Service workers sleep when idle; the alarm wakes this one to reconnect.
chrome.alarms.create("bb-keepalive", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "bb-keepalive") return;
  if (ws?.readyState === WebSocket.OPEN) send({ type: "ping" });
  else if (state !== "needs_pairing") void connect();
});
chrome.runtime.onStartup.addListener(() => void connect());
chrome.runtime.onInstalled.addListener(() => void connect());
void connect();
