import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_PORT, REQUEST_TIMEOUT_MS } from "@bb/protocol";
import { Bridge } from "./bridge.js";
import { runDemo } from "./demo.js";
import { log } from "./log.js";
import { bridgeHome, loadOrCreateToken } from "./token.js";
import { registerTools } from "./tools.js";

const VERSION = "1.4.1";

/** Sent to the MCP client once at startup; clients that support it add it to the agent's context. */
const INSTRUCTIONS = `Browser Bridge controls the user's real Chrome (their sign-ins), only in tabs of your own tab group ("Agent · <your name>"); other agents may be using the same Chrome in their own groups.
Work in few, small steps:
- Start with tab_open, or tabs_list to reuse an open agent tab. Call bridge_status only if a tool says NOT_CONNECTED.
- To act on a page, prefer find with a few words (smallest result), else read_page (lists controls only by default). Use the refs it returns.
- Each of your turns is slow, so when you know the next few actions, send them together with batch (e.g. click field, type, click field, type, click Next) instead of one call per action.
- Click, type and press_key report the page you end up on; don't re-read the whole page after every action, only when you need new refs.
- If type reports a problem with the value (e.g. a date format), fix the format before moving on.
- Use get_page_text to read content, with maxChars when you need only part. Use screenshot only when layout or images matter.
- To upload, call upload_file with the ref of the upload button or field; don't click the button first.
- USER_DENIED, SITE_BLOCKED and PAUSED are the user's decisions: stop and tell the user. Never retry them or work around them.
- NO_ANSWER means the user did not see the approval window in Chrome: tell them, and retry once they say they are ready.`;

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  return n;
}

async function main(): Promise<void> {
  const bridge = new Bridge({
    host: "127.0.0.1",
    port: intEnv("BRIDGE_PORT", DEFAULT_PORT),
    token: loadOrCreateToken(),
    timeoutMs: intEnv("BRIDGE_TIMEOUT_MS", REQUEST_TIMEOUT_MS),
    serverVersion: VERSION,
    allowedExtensionId: process.env.BRIDGE_EXTENSION_ID || undefined,
    pairingCode: process.env.BRIDGE_PAIRING_CODE || undefined,
  });
  await bridge.start();

  // `browser-bridge-agent demo [url]`: a guided demo with no AI agent needed.
  if (process.argv[2] === "demo") {
    const code = await runDemo(bridge, process.argv[3] ?? "https://example.com/", VERSION);
    bridge.stop();
    process.exit(code);
  }

  const server = new McpServer({ name: "browser-bridge", version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, bridge);
  await server.connect(new StdioServerTransport());
  log(`MCP server v${VERSION} ready (state in ${bridgeHome()})`);

  const shutdown = () => {
    bridge.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);
}

main().catch((err: unknown) => {
  log(`fatal: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
});
