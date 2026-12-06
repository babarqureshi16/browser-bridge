// End-to-end test for Phase 3: screenshot, console_logs, network_requests.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase3.test.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
// Outside the repo: synced folders (OneDrive) lock browser profile files.
const tmp = join(tmpdir(), `browser-bridge-e2e-phase3-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17397;
const CODE = "975310";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const routes = {
  "/logs": [
    "text/html",
    `<!doctype html><title>Logs Test</title>
<body style="margin:0">
  <div style="height:300px;background:#d00">Red banner</div>
  <div style="height:3000px">Tall page</div>
  <script>
    console.log("hello log", 7);
    console.warn("careful now");
    console.error("bad thing", { code: 42 });
    setTimeout(() => { throw new Error("boom"); }, 0);
    fetch("/api/data").then(r => r.json()).then(d => console.log("got items", d.items.length));
    fetch("/missing");
  </script>
</body>`,
  ],
  "/api/data": ["application/json", JSON.stringify({ ok: true, items: [1, 2, 3] })],
};
const site = createServer((req, res) => {
  const route = routes[req.url ?? "/"];
  res.writeHead(route ? 200 : 404, { "content-type": route?.[0] ?? "text/plain" });
  res.end(route?.[1] ?? "not found");
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${site.address().port}`;

const client = new Client({ name: "e2e", version: "0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
    stderr: "ignore",
  }),
);
const raw = async (name, args = {}) => client.callTool({ name, arguments: args });
const call = async (name, args = {}) => {
  const r = await raw(name, args);
  return { error: !!r.isError, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
};
const ok = async (name, args) => {
  const r = await call(name, args);
  assert.equal(r.error, false, `${name} failed: ${r.text}`);
  return r.text;
};

const context = await chromium.launchPersistentContext(join(tmp, "profile"), {
  channel: process.env.E2E_CHANNEL || "chromium",
  headless: true,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

let passed = 0;
const step = async (name, fn) => {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
};

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (b64) => {
  const buf = Buffer.from(b64, "base64");
  assert.equal(buf.subarray(1, 4).toString(), "PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
};

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.fill("#port", String(PORT));
  await popup.fill("#code", CODE);
  await popup.click("#pairBtn");
  await popup.waitForFunction(() => document.querySelector("#status").dataset.state === "connected");
  // Phase 4 asks before using a new site; this suite tests other things, so pre-allow the test host.
  await popup.evaluate(() => chrome.storage.local.set({ allowedSites: { "127.0.0.1": "test" } }));

  const tabId = JSON.parse(await ok("tab_open", { url: `${base}/logs` })).tabId;
  await new Promise((r) => setTimeout(r, 500)); // let the fetches and the thrown error happen

  await step("viewport screenshot is a PNG in CSS pixels", async () => {
    const r = await raw("screenshot", { tabId });
    assert.equal(r.isError, undefined);
    const img = r.content.find((c) => c.type === "image");
    assert.equal(img.mimeType, "image/png");
    const size = pngSize(img.data);
    const note = r.content.find((c) => c.type === "text").text;
    assert.match(note, new RegExp(`Viewport screenshot of Logs Test .* ${size.width}x${size.height} CSS pixels`));
    assert.ok(size.width >= 300 && size.height >= 200 && size.height < 3000, JSON.stringify(size));
  });

  await step("full-page screenshot covers the whole tall page as JPEG", async () => {
    const r = await raw("screenshot", { tabId, fullPage: true });
    const img = r.content.find((c) => c.type === "image");
    assert.equal(img.mimeType, "image/jpeg");
    assert.ok(img.data.startsWith("/9j/"), "JPEG data");
    const [, , h] = /(\d+)x(\d+) CSS pixels/.exec(r.content.find((c) => c.type === "text").text);
    assert.ok(Number(h) >= 3300, `height ${h}`);
  });

  await step("console_logs includes messages logged before the agent looked", async () => {
    const t = await ok("console_logs", { tabId });
    assert.match(t, /\[log\] hello log 7/);
    assert.match(t, /\[warning\] careful now/);
    assert.match(t, /\[error\] bad thing \{"code":42\}/);
    assert.match(t, /\[error\] Uncaught Error: boom/);
    assert.match(t, /\[log\] got items 3/);
    assert.match(t, /<page_content>/);
  });

  await step("console_logs filters by errors and by pattern", async () => {
    const errors = await ok("console_logs", { tabId, onlyErrors: true });
    assert.match(errors, /bad thing/);
    assert.match(errors, /boom/);
    assert.doesNotMatch(errors, /hello log/);
    const careful = await ok("console_logs", { tabId, pattern: "CAREFUL" });
    assert.match(careful, /1 console message/);
    assert.match(await ok("console_logs", { tabId, pattern: "zzz" }), /No matching console messages/);
  });

  await step("network_requests history shows the page's requests with status", async () => {
    const t = await ok("network_requests", { tabId });
    assert.match(t, /Page history/);
    assert.match(t, /200 document .*\/logs/);
    assert.match(t, /200 fetch .*\/api\/data/);
    assert.match(t, /404 fetch .*\/missing/);
    assert.match(await ok("network_requests", { tabId, urlPattern: "missing" }), /1 request\(s\)/);
  });

  let dataId;
  await step("recording captures methods, ids and failures after a reload", async () => {
    assert.match(await ok("network_requests", { tabId, record: true }), /Recording is ON/);
    await ok("navigate", { tabId, direction: "reload" });
    await new Promise((r) => setTimeout(r, 500));
    const t = await ok("network_requests", { tabId });
    assert.match(t, /\] GET 200 document .*\/logs/);
    assert.match(t, /\] GET 404 fetch .*\/missing/);
    const line = t.split("\n").find((l) => l.includes("/api/data"));
    assert.ok(line, t);
    dataId = /^\[([^\]]+)\]/.exec(line)[1];
  });

  await step("a recorded response body can be read by requestId", async () => {
    const t = await ok("network_requests", { tabId, requestId: dataId });
    assert.match(t, /application\/json/);
    assert.match(t, /"items":\[1,2,3\]/);
    assert.match((await call("network_requests", { tabId, requestId: "nope" })).text, /BAD_ARGS/);
  });

  await step("record=false stops recording and falls back to history", async () => {
    assert.match(await ok("network_requests", { tabId, record: false }), /Page history/);
  });

  await step("Phase 2 tools still work on the same tab", async () => {
    const t = await ok("find", { tabId, query: "Red banner" });
    assert.match(t, /Red banner/);
  });

  console.log(`\nAll ${passed} Phase 3 checks passed.`);
} catch (err) {
  console.error(`\nFAILED after ${passed} passing checks:\n`, err);
  process.exitCode = 1;
} finally {
  await context.close();
  await client.close();
  site.closeAllConnections();
  site.close();
  // Never let a lingering handle (e.g. a browser keep-alive socket) hold the run open.
  setTimeout(() => process.exit(process.exitCode ?? 0), 2_000).unref();
}
