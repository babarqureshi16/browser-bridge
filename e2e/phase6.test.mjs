// End-to-end test for v1.2: approval timeouts vs. a real "no", the pending-approval
// signals, cursor-first typing with validation feedback, the long-lived overlay,
// and the batch tool.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase6.test.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const tmp = join(tmpdir(), `browser-bridge-e2e-phase6-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17394;
const CODE = "975319";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const pages = {
  "/form": `<!doctype html><title>Schedule</title>
<main>
  <h1>Schedule video</h1>
  <label for="date">Date</label>
  <input id="date" aria-describedby="date-err" onmousedown="this.dataset.clicked = event.isTrusted ? 'trusted' : 'synthetic'"
    oninput="const ok = /^[A-Z][a-z]{2} \\d{1,2}, \\d{4}$/.test(this.value); this.setAttribute('aria-invalid', String(!ok));
             document.getElementById('date-err').textContent = ok ? '' : 'Enter a date like Dec 3, 2026';">
  <span id="date-err"></span>
  <label for="title">Title</label><input id="title">
  <button onclick="document.getElementById('out').textContent = 'Saved: ' + document.getElementById('title').value + ' on ' + document.getElementById('date').value">Save</button>
  <button onclick="document.getElementById('out').textContent = 'DELETED'">Delete video</button>
  <p id="out">Nothing yet</p>
</main>`,
};
const site = createServer((req, res) => {
  const body = pages[req.url ?? "/"];
  res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
  res.end(body ?? "not found");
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
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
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

  const tabId = JSON.parse(await ok("tab_open", { url: `${base}/form` })).tabId;
  const agentPage = () => context.pages().find((p) => p.url().endsWith("/form"));
  let tree = await ok("read_page", { tabId });
  const refOf = (re) => /\[(ref_\d+)\]/.exec(tree.split("\n").find((l) => re.test(l)))[1];

  await step("type clicks into the field with a real mouse click first", async () => {
    await ok("type", { tabId, ref: refOf(/textbox "Title"/), text: "Plane crash" });
    await ok("type", { tabId, ref: refOf(/textbox "Date"/), text: "Dec 3, 2026" });
    assert.equal(await agentPage().evaluate(() => document.getElementById("date").dataset.clicked), "trusted");
  });

  await step("type reports when the page rejects the value's format", async () => {
    const bad = await ok("type", { tabId, ref: refOf(/textbox "Date"/), text: "3 Dec 2026", clear: true });
    assert.match(bad, /Field now contains: "3 Dec 2026"/);
    assert.match(bad, /problem with this value: Enter a date like Dec 3, 2026/);
    const good = await ok("type", { tabId, ref: refOf(/textbox "Date"/), text: "Dec 3, 2026", clear: true });
    assert.doesNotMatch(good, /problem/);
  });

  await step("the overlay stays up between slow agent steps", async () => {
    await new Promise((r) => setTimeout(r, 6_000)); // longer than the old 4 s
    assert.equal(await agentPage().evaluate(() => !!document.getElementById("__bb_overlay")), true);
  });

  await step("batch runs several steps in one call", async () => {
    const r = await ok("batch", {
      tabId,
      steps: [
        { tool: "type", args: { ref: refOf(/textbox "Title"/), text: "GTA 6 short", clear: true } },
        { tool: "click", args: { ref: refOf(/button "Save"/) } },
        { tool: "get_page_text", args: { maxChars: 1000 } },
      ],
    });
    assert.match(r, /Step 1\/3 type: Typed into textbox "Title"/);
    assert.match(r, /Step 2\/3 click: Clicked button "Save"/);
    assert.match(r, /Step 3\/3 get_page_text: [\s\S]*Saved: GTA 6 short on Dec 3, 2026/);
  });

  await step("batch stops at the first error and says which steps did not run", async () => {
    const r = await call("batch", {
      tabId,
      steps: [
        { tool: "find", args: { query: "Save" } },
        { tool: "click", args: { ref: "ref_99999" } },
        { tool: "click", args: { ref: refOf(/button "Save"/) } },
      ],
    });
    assert.equal(r.error, true);
    assert.match(r.text, /Step 2\/3 click: REF_NOT_FOUND/);
    assert.match(r.text, /Stopped at step 2; steps 3-3 were not run/);
    const bad = await call("batch", { tabId, steps: [{ tool: "type", args: { text: 5 } }] });
    assert.match(bad.text, /bad arguments/);
  });

  await step("an unanswered approval is NO_ANSWER (not a no), with ? on the badge and a popup banner", async () => {
    await popup.evaluate(() => chrome.storage.local.set({ approvalTimeoutMs: 4_000 }));
    const prompt = context.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html") });
    const pending = call("click", { tabId, ref: refOf(/button "Delete video"/) });
    await prompt;
    await popup.waitForFunction(() => !document.getElementById("pending").hidden);
    assert.equal(await popup.evaluate(() => chrome.action.getBadgeText({})), "?");
    const r = await pending; // nobody clicks anything
    assert.equal(r.error, true);
    assert.match(r.text, /NO_ANSWER/);
    assert.match(r.text, /not a no/);
    assert.doesNotMatch(await ok("get_page_text", { tabId }), /DELETED/);
    await popup.waitForFunction(() => document.getElementById("pending").hidden);
    assert.notEqual(await popup.evaluate(() => chrome.action.getBadgeText({})), "?");
  });

  await step("an explicit 'Don't allow' is still USER_DENIED", async () => {
    await popup.evaluate(() => chrome.storage.local.set({ approvalTimeoutMs: 30_000 }));
    const prompt = context.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html") });
    const pending = call("click", { tabId, ref: refOf(/button "Delete video"/) });
    const page = await prompt;
    await page.waitForLoadState();
    // The approval window closes itself on click, which can beat Playwright's post-click checks on fast machines.
    await page.click("#deny-action").catch((e) => { if (!/closed/i.test(String(e))) throw e; });
    assert.match((await pending).text, /USER_DENIED/);
  });

  console.log(`\nAll ${passed} v1.2 checks passed.`);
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
