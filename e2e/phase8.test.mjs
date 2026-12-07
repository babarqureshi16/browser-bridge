// End-to-end test for `browser-bridge-agent demo`, the guided demo for reviewers and new users.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase8.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const tmp = join(tmpdir(), `browser-bridge-e2e-phase8-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17391;
const CODE = "112358";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const pages = {
  "/": `<!doctype html><title>Demo Home</title><main><h1>Demo home</h1><p>${"Some words. ".repeat(30)}</p><a href="/next">More information</a></main>`,
  "/next": `<!doctype html><title>Next Page</title><main><h1>Next page</h1></main>`,
};
const site = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(pages[req.url ?? "/"] ?? "not found");
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${site.address().port}/`;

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

let demo;
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.evaluate(() => chrome.storage.local.set({ allowedSites: { "127.0.0.1": "test" } }));

  let output = "";
  demo = spawn(process.execPath, [serverEntry, "demo", url], {
    env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
  });
  demo.stdout.on("data", (d) => (output += d));
  const exited = new Promise((r) => demo.on("exit", r));
  const waitFor = async (re, ms = 20_000) => {
    const end = Date.now() + ms;
    while (!re.test(output)) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${re} in:\n${output}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  await step("the demo explains how to pair and shows the code", async () => {
    await waitFor(/enter this pairing code: 112358/);
    assert.match(output, new RegExp(`port is ${PORT}`));
  });

  await step("after pairing, the demo opens, reads and clicks, then finishes", async () => {
    await popup.fill("#port", String(PORT));
    await popup.fill("#code", CODE);
    await popup.click("#pairBtn");
    await waitFor(/Demo finished/, 60_000);
    assert.match(output, /✓ Connected to the extension/);
    assert.match(output, /✓ Opened "Demo Home"/);
    assert.match(output, /✓ Read \d+ characters\. It starts: "Demo home Some words/);
    assert.match(output, /Step 3: clicking link "More information"/);
    assert.match(output, /✓ Clicked\. Now on "Next Page"/);
    assert.equal(await exited, 0);
  });

  await step("the demo's tab sits in its own 'Agent · Demo' group", async () => {
    const groups = await popup.evaluate(async () => (await chrome.tabGroups.query({})).map((g) => g.title));
    assert.ok(groups.includes("Agent · Demo"), JSON.stringify(groups));
  });

  console.log(`\nAll ${passed} demo checks passed.`);
} catch (err) {
  console.error(`\nFAILED after ${passed} passing checks:\n`, err);
  process.exitCode = 1;
} finally {
  demo?.kill();
  await context.close();
  site.closeAllConnections();
  site.close();
  setTimeout(() => process.exit(process.exitCode ?? 0), 2_000).unref();
}
