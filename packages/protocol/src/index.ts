// Shared types for the MCP server <-> Chrome extension bridge.
// Kept dependency-free so the extension bundle stays small.

export const DEFAULT_PORT = 17345;
/** Long enough for the user to answer an approval prompt in Chrome (below Antigravity's 180 s tool limit). */
export const REQUEST_TIMEOUT_MS = 170_000;
export const APPROVAL_TIMEOUT_MS = 150_000;
export const AGENT_GROUP_TITLE = "Agent";

/** Each agent works in its own tab group, titled like "Agent · Claude". */
export const groupTitleFor = (agent: string) => `${AGENT_GROUP_TITLE} · ${agent}`;

/** A short, readable agent name from an MCP client name such as "claude-code" or "Antigravity". */
export function friendlyAgentName(clientName: string | undefined): string {
  const n = (clientName ?? "").trim();
  if (/claude/i.test(n)) return "Claude";
  if (/antigravity|gemini/i.test(n)) return "Antigravity";
  if (/cursor/i.test(n)) return "Cursor";
  if (/windsurf|codeium/i.test(n)) return "Windsurf";
  if (/vs ?code|copilot/i.test(n)) return "VS Code";
  const cleaned = n.replace(/[^\w .-]/g, "").slice(0, 24).trim();
  return cleaned || "Agent";
}

/** Words on a control that mean a click may send, spend, delete or publish something. Such clicks need the user's OK. */
export const RISKY_ACTION_WORDS =
  /\b(send|submit|pay|pay now|purchase|buy|buy now|place order|order now|checkout|check out|delete|remove|publish|post|transfer|withdraw|donate|subscribe|unsubscribe|confirm|deactivate|close account|cancel (?:subscription|account|order|membership))\b/i;

export interface TabInfo {
  tabId: number;
  title: string;
  url: string;
  active: boolean;
  status?: string;
}

export interface ToolArgs {
  tabs_list: Record<string, never>;
  tab_open: { url?: string; active?: boolean };
  tab_close: { tabId: number };
  navigate: { tabId: number; url?: string; direction?: "back" | "forward" | "reload" };
  get_page_text: { tabId: number; maxChars?: number };
  read_page: { tabId: number; filter?: "all" | "interactive"; maxChars?: number };
  find: { tabId: number; query: string };
  click: { tabId: number; ref?: string; x?: number; y?: number };
  type: { tabId: number; text: string; ref?: string; clear?: boolean };
  press_key: { tabId: number; keys: string };
  form_input: { tabId: number; ref: string; value: string | number | boolean };
  screenshot: { tabId: number; fullPage?: boolean; format?: "png" | "jpeg"; quality?: number };
  console_logs: { tabId: number; onlyErrors?: boolean; pattern?: string; limit?: number };
  network_requests: { tabId: number; urlPattern?: string; limit?: number; record?: boolean; requestId?: string };
  /** The server resolves and checks the paths; the extension receives absolute paths with name and size. */
  upload_file: { tabId: number; ref: string; files: UploadFileInfo[] };
}

export interface UploadFileInfo {
  path: string;
  name: string;
  size: number;
}

export interface ResponseBody {
  requestId: string;
  url: string;
  mimeType: string;
  text?: string;
  binaryBytes?: number;
  truncated: boolean;
}

export interface PageRef {
  title: string;
  url: string;
}

export interface ToolResults {
  tabs_list: { tabs: TabInfo[] };
  tab_open: TabInfo;
  tab_close: { closed: number };
  navigate: TabInfo;
  get_page_text: {
    tabId: number;
    title: string;
    url: string;
    text: string;
    truncated: boolean;
    totalChars: number;
  };
  read_page: PageRef & { tree: string; truncated: boolean; elementCount: number };
  find: PageRef & { matches: string[]; total: number };
  click: PageRef & { clicked: string; method: "cdp" | "dom"; warning?: string };
  /** problem: what the page says is wrong with the value, if anything. */
  type: { target: string; value?: string; problem?: string };
  press_key: PageRef & { pressed: string[] };
  form_input: { target: string; value: string };
  screenshot: PageRef & {
    /** base64 image data */
    data: string;
    mimeType: string;
    /** CSS pixels; for viewport shots these match click x,y */
    width: number;
    height: number;
    fullPage: boolean;
    broughtToFront: boolean;
  };
  console_logs: PageRef & { entries: string[]; total: number };
  network_requests: PageRef & {
    source: "recording" | "history";
    recording: boolean;
    entries: string[];
    total: number;
    body?: ResponseBody;
  };
  upload_file: PageRef & { target: string; files: string[]; method: "input" | "chooser" | "page-input" };
}

export type ToolName = keyof ToolArgs;

export type ErrorCode =
  | "NOT_CONNECTED"
  | "TIMEOUT"
  | "TAB_NOT_FOUND"
  | "TAB_NOT_OWNED"
  | "RESTRICTED_URL"
  | "BAD_ARGS"
  | "REF_NOT_FOUND"
  | "SECRET_FIELD"
  | "NOT_EDITABLE"
  | "SITE_BLOCKED"
  | "USER_DENIED"
  | "NO_ANSWER"
  | "PAUSED"
  | "FILE_NOT_ALLOWED"
  | "INTERNAL";

export interface ToolErrorPayload {
  code: ErrorCode;
  message: string;
}

/** Messages the MCP server sends to the extension. */
export type ServerToExtension =
  | { type: "welcome"; serverVersion: string }
  | { type: "paired"; token: string }
  | { type: "rejected"; reason: string }
  /** agent: which AI agent asked (e.g. "Claude", "Antigravity"); each gets its own tab group. */
  | { type: "request"; id: string; tool: ToolName; args: unknown; agent: string }
  | { type: "ping" }
  | { type: "pong" };

/** Messages the extension sends to the MCP server. */
export type ExtensionToServer =
  | { type: "hello"; token: string; extensionVersion: string }
  | { type: "pair"; code: string; extensionVersion: string }
  | { type: "response"; id: string; ok: true; result: unknown }
  | { type: "response"; id: string; ok: false; error: ToolErrorPayload }
  | { type: "ping" }
  | { type: "pong" };
