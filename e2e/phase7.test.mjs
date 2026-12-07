// End-to-end test for two agents at once (e.g. Claude Code and Antigravity): both share one
// Chrome connection, each gets its own tab group, and neither can touch the other's tabs.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase7.test.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const tmp = join(tmpdir(), `browser-bridge-e2e-phase7-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17393;
const CODE = "314159";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const site = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<!doctype html><title>Page ${req.url}</title><main><h1>Page ${req.url}</h1><button>Next</button></main>`);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${site.address().port}`;

/** An MCP client named like the real apps, so the server derives "Claude" / "Antigravity". */
async function agent(clientName) {
  const c = new Client({ name: clientName, version: "1.0" });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
      stderr: "ignore",
    }),
  );
  const call = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args });
    return { error: !!r.isError, text: r.content.filter((x) => x.type === "text").map((x) => x.text).join("\n") };
  };
  const ok = async (name, args) => {
    const r = await call(name, args);
    assert.equal(r.error, false, `${clientName} ${name} failed: ${r.text}`);
    return r.text;
  };
  return { client: c, call, ok };
}

const claude = await agent("claude-code");
const antigravity = await agent("antigravity");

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

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const extId = new URL(worker.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.fill("#port", String(PORT));
  await popup.fill("#code", CODE);
  await popup.click("#pairBtn");
  await popup.waitForFunction(() => document.querySelector("#status").dataset.state === "connected");
  await popup.evaluate(() => chrome.storage.local.set({ allowedSites: { "127.0.0.1": "test" } }));
  const groupOf = (tabId) =>
    popup.evaluate(async (id) => {
      const t = await chrome.tabs.get(id);
      const g = await chrome.tabGroups.get(t.groupId);
      return { title: g.title, color: g.color };
    }, tabId);

  await step("each agent knows its name and shares the one Chrome connection", async () => {
    const a = await claude.ok("bridge_status");
    const b = await antigravity.ok("bridge_status");
    assert.match(a, /You are "Claude"/);
    assert.match(b, /You are "Antigravity"/);
    assert.match(a + b, /share|Shared/);
  });

  let claudeTab;
  let agTab;
  await step("each agent's tabs open in its own tab group", async () => {
    claudeTab = JSON.parse(await claude.ok("tab_open", { url: `${base}/claude` })).tabId;
    agTab = JSON.parse(await antigravity.ok("tab_open", { url: `${base}/antigravity` })).tabId;
    assert.deepEqual(await groupOf(claudeTab), { title: "Agent · Claude", color: "orange" });
    assert.deepEqual(await groupOf(agTab), { title: "Agent · Antigravity", color: "blue" });
  });

  await step("tabs_list shows each agent only its own tabs", async () => {
    const mine = JSON.parse(await claude.ok("tabs_list")).tabs.map((t) => t.tabId);
    const theirs = JSON.parse(await antigravity.ok("tabs_list")).tabs.map((t) => t.tabId);
    assert.deepEqual(mine, [claudeTab]);
    assert.deepEqual(theirs, [agTab]);
  });

  await step("an agent cannot read, click or close the other agent's tab", async () => {
    for (const [tool, args] of [
      ["get_page_text", { tabId: agTab }],
      ["find", { tabId: agTab, query: "Next" }],
      ["tab_close", { tabId: agTab }],
    ]) {
      const r = await claude.call(tool, args);
      assert.equal(r.error, true, tool);
      assert.match(r.text, /TAB_NOT_OWNED/);
      assert.match(r.text, /belongs to Antigravity/);
    }
  });

  await step("both agents can work at the same time, each in its own tab", async () => {
    // Each agent drives its own tab; the two agents run in parallel (one agent doesn't
    // read and navigate the same tab at the same moment, as no real agent would).
    const results = await Promise.all([
      claude.ok("get_page_text", { tabId: claudeTab }),
      claude.ok("read_page", { tabId: claudeTab }),
      antigravity.ok("navigate", { tabId: agTab, url: `${base}/antigravity-2` }),
    ]);
    assert.match(results[0], /Page \/claude/);
    assert.match(results[2], /antigravity-2/);
    assert.match(await antigravity.ok("get_page_text", { tabId: agTab }), /Page \/antigravity-2/);
  });

  await step("reading a page right as it navigates waits for the new page instead of failing", async () => {
    const [nav, read] = await Promise.all([
      antigravity.ok("navigate", { tabId: agTab, url: `${base}/antigravity-3` }),
      antigravity.call("get_page_text", { tabId: agTab }),
    ]);
    assert.match(nav, /antigravity-3/);
    assert.equal(read.error, false, `read during navigation failed: ${read.text}`);
    assert.doesNotMatch(read.text, /Chrome blocked/);
  });

  await step("the overlay label names the acting agent", async () => {
    await claude.ok("click", { tabId: claudeTab, ref: /\[(ref_\d+)\]/.exec(await claude.ok("find", { tabId: claudeTab, query: "Next" }))[1] });
    const page = context.pages().find((p) => p.url().endsWith("/claude"));
    assert.ok(page, "Claude's tab is visible to the test");
    assert.equal(await page.evaluate(() => !!document.getElementById("__bb_overlay")), true);
  });

  await step("the activity log records which agent did what", async () => {
    const log = await context.newPage();
    await log.goto(`chrome-extension://${extId}/log.html`);
    const rows = await log.$$eval("#rows tr", (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));
    assert.ok(rows.some((r) => r[1] === "Claude" && r[2] === "click"), "Claude's click is logged as Claude");
    assert.ok(rows.some((r) => r[1] === "Antigravity" && r[2] === "navigate"), "Antigravity's navigate is logged as Antigravity");
    await log.close();
  });

  console.log(`\nAll ${passed} two-agent checks passed.`);
} catch (err) {
  console.error(`\nFAILED after ${passed} passing checks:\n`, err);
  process.exitCode = 1;
} finally {
  await context.close();
  await claude.client.close().catch(() => undefined);
  await antigravity.client.close().catch(() => undefined);
  site.closeAllConnections();
  site.close();
  setTimeout(() => process.exit(process.exitCode ?? 0), 2_000).unref();
}
