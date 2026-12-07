// End-to-end test for the v1.1 features: settings (site mode, risky prompts, follow, activity),
// the activity overlay, upload_file, shared servers for several agent windows, and the
// server's instructions to the agent.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase5.test.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
// Outside the repo: synced folders (OneDrive) lock browser profile files.
const tmp = join(tmpdir(), `browser-bridge-e2e-phase5-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17395;
const CODE = "246802";

rmSync(tmp, { recursive: true, force: true });
const uploadsDir = join(tmp, "uploads");
const otherDir = join(tmp, "other");
const secretDir = join(tmp, ".ssh");
for (const d of [uploadsDir, otherDir, secretDir]) mkdirSync(d, { recursive: true });
const clip = join(uploadsDir, "clip.mp4");
const thumb = join(uploadsDir, "thumb.png");
const notes = join(otherDir, "notes.txt");
const key = join(secretDir, "id_rsa");
writeFileSync(clip, Buffer.alloc(1234, 1));
writeFileSync(thumb, Buffer.alloc(77, 2));
writeFileSync(notes, "hello");
writeFileSync(key, "-----BEGIN KEY-----");

const pages = {
  "/upload": `<!doctype html><title>Upload Test</title>
<main>
  <h1>Upload</h1>
  <label for="direct">Attach files</label><input id="direct" type="file" multiple onchange="show(this)">
  <button id="pick" onclick="document.getElementById('hidden').click()">Select files</button>
  <input id="hidden" type="file" style="display:none" onchange="show(this)">
  <button onclick="this.textContent='Account deleted'">Delete account</button>
  <p id="out">No files yet</p>
</main>
<script>function show(i) { document.getElementById('out').textContent = i.id + ': ' + [...i.files].map(f => f.name + ' ' + f.size).join(', '); }</script>`,
};
const site = createServer((req, res) => {
  const body = pages[req.url ?? "/"];
  res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
  res.end(body ?? "not found");
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const port = site.address().port;
const base = `http://127.0.0.1:${port}`;
const other = `http://localhost:${port}`;

async function startServer() {
  const c = new Client({ name: "e2e", version: "0" });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
      stderr: "ignore",
    }),
  );
  return c;
}
const callWith = async (c, name, args = {}) => {
  const r = await c.callTool({ name, arguments: args });
  return { error: !!r.isError, text: r.content.filter((x) => x.type === "text").map((x) => x.text).join("\n") };
};
let client = await startServer();
const call = (name, args) => callWith(client, name, args);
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

async function withApproval(button, fn) {
  const prompt = context.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html"), timeout: 15_000 });
  const pending = fn();
  const page = await prompt;
  await page.waitForLoadState();
  const text = await page.textContent("body");
  // The approval window closes itself on click, which can beat Playwright's post-click checks on fast machines.
  await page.click(button).catch((e) => { if (!/closed/i.test(String(e))) throw e; });
  return { result: await pending, promptText: text };
}
async function noPrompt(fn) {
  let opened = false;
  const onPage = (p) => p.url().includes("approve.html") && (opened = true);
  context.on("page", onPage);
  try {
    return await fn();
  } finally {
    context.off("page", onPage);
    assert.equal(opened, false, "an approval window opened unexpectedly");
  }
}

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
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${extId}/options.html`);
  const tabActive = (id) => popup.evaluate(async (t) => (await chrome.tabs.get(t)).active, id);

  await step("the server gives the agent short usage instructions", async () => {
    assert.match(client.getInstructions() ?? "", /prefer find/);
    assert.match(client.getInstructions() ?? "", /Never retry/);
  });

  await step("'Allow all sites' skips site prompts, but blocked sites stay blocked", async () => {
    await settings.check("input[name=siteMode][value=all]");
    await popup.waitForFunction(() => document.querySelector("#site-summary").textContent.includes("all allowed"));
    await noPrompt(async () => {
      const opened = JSON.parse(await ok("tab_open", { url: `${other}/upload` }));
      await ok("tab_close", { tabId: opened.tabId });
      const blocked = await call("tab_open", { url: "https://www.paypal.com/" });
      assert.match(blocked.text, /SITE_BLOCKED/);
    });
  });

  let tabId;
  let tree;
  const refOf = (re) => /\[(ref_\d+)\]/.exec(tree.split("\n").find((l) => re.test(l)))[1];
  await step("with 'Follow the agent' on, its tab comes to the front", async () => {
    tabId = JSON.parse(await ok("tab_open", { url: `${base}/upload` })).tabId;
    assert.equal(await tabActive(tabId), true);
    tree = await ok("read_page", { tabId });
    assert.match(tree, /button "Attach files" \[ref_\d+\]/, "file fields read as buttons");
    assert.doesNotMatch(tree, /heading/, "read_page lists only controls by default");
  });

  await step("'Don't ask' for risky actions lets a Delete click through", async () => {
    await settings.check("input[name=confirmRisky][value=no]");
    await new Promise((r) => setTimeout(r, 200));
    await noPrompt(() => ok("click", { tabId, ref: refOf(/button "Delete account"/) }));
    assert.match(await ok("get_page_text", { tabId }), /Account deleted/);
  });

  await step("the activity overlay shows on the page but never in what the agent reads", async () => {
    await ok("click", { tabId, ref: refOf(/button "Select files"/) }).catch(() => undefined); // any action
    const agentPage = context.pages().find((p) => p.url().endsWith("/upload"));
    assert.ok(agentPage, "agent tab is visible to the test");
    assert.equal(await agentPage.evaluate(() => !!document.getElementById("__bb_overlay")), true);
    const text = await ok("get_page_text", { tabId });
    const controls = await ok("read_page", { tabId, filter: "all" });
    for (const t of [text, controls]) assert.doesNotMatch(t, /Browser Bridge agent/);
  });

  await step("an upload from outside the upload folders asks first, even with risky prompts off", async () => {
    const { result, promptText } = await withApproval("#allow-once", () =>
      call("upload_file", { tabId, ref: refOf(/button "Attach files"/), paths: [notes] }),
    );
    assert.match(promptText, /upload notes\.txt \(5 B\)/);
    assert.equal(result.error, false, result.text);
    assert.match(await ok("get_page_text", { tabId }), /direct: notes\.txt 5/);
  });

  await step("files inside an upload folder go straight through a file field", async () => {
    await settings.fill("#uploadFolders", uploadsDir);
    await settings.locator("#uploadFolders").blur();
    await new Promise((r) => setTimeout(r, 200));
    const r = await noPrompt(() => ok("upload_file", { tabId, ref: refOf(/button "Attach files"/), paths: [clip, thumb] }));
    assert.match(r, /Uploaded clip\.mp4, thumb\.png/);
    assert.match(await ok("get_page_text", { tabId }), /direct: clip\.mp4 1234, thumb\.png 77/);
  });

  await step("a 'Select files' button that opens the file picker is handled", async () => {
    const r = await noPrompt(() => ok("upload_file", { tabId, ref: refOf(/button "Select files"/), paths: [clip] }));
    assert.match(r, /through button "Select files"/);
    assert.match(await ok("get_page_text", { tabId }), /hidden: clip\.mp4 1234/);
  });

  await step("several files into a single-file picker is refused", async () => {
    const r = await call("upload_file", { tabId, ref: refOf(/button "Select files"/), paths: [clip, thumb] });
    assert.match(r.text, /one file at a time/);
  });

  await step("key and credential files are never uploaded; missing files are reported", async () => {
    assert.match((await call("upload_file", { tabId, ref: refOf(/button "Attach files"/), paths: [key] })).text, /FILE_NOT_ALLOWED/);
    assert.match((await call("upload_file", { tabId, ref: refOf(/button "Attach files"/), paths: [join(tmp, "nope.mp4")] })).text, /File not found/);
  });

  await step("uploads appear in the activity log", async () => {
    const log = await context.newPage();
    await log.goto(`chrome-extension://${extId}/log.html`);
    assert.match(await log.textContent("#rows"), /uploaded clip\.mp4, thumb\.png/);
    await log.close();
  });

  await step("with 'Follow the agent' off, new agent tabs stay in the background", async () => {
    await settings.uncheck("#followAgent");
    await new Promise((r) => setTimeout(r, 200));
    const bg = JSON.parse(await ok("tab_open", { url: `${base}/upload` })).tabId;
    assert.equal(await tabActive(bg), false);
    await ok("get_page_text", { tabId: bg });
    assert.equal(await tabActive(bg), false);
    await ok("tab_close", { tabId: bg });
  });

  let second;
  await step("a second agent window shares the same Chrome connection", async () => {
    second = await startServer();
    const status = await callWith(second, "bridge_status");
    assert.match(status.text, /Connected/);
    assert.match(status.text, /shares the connection/);
    const r = await callWith(second, "get_page_text", { tabId });
    assert.equal(r.error, false, r.text);
    assert.match((await call("bridge_status")).text, /Shared with 1 other agent window/);
  });

  await step("both windows can work at the same time", async () => {
    const results = await Promise.all([
      call("get_page_text", { tabId }),
      callWith(second, "read_page", { tabId }),
      call("tabs_list"),
      callWith(second, "find", { tabId, query: "Attach" }),
    ]);
    for (const r of results) assert.equal(r.error, false, r.text);
  });

  await step("when the first window closes, the second takes over and Chrome reconnects", async () => {
    await client.close();
    client = second;
    const deadline = Date.now() + 25_000;
    let text = "";
    while (Date.now() < deadline) {
      text = (await callWith(second, "bridge_status")).text;
      if (text.startsWith("Connected") && !/shares the connection/.test(text)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.match(text, /^Connected/);
    assert.doesNotMatch(text, /shares the connection/);
    const r = await callWith(second, "get_page_text", { tabId });
    assert.equal(r.error, false, r.text);
  });

  console.log(`\nAll ${passed} v1.1 checks passed.`);
} catch (err) {
  console.error(`\nFAILED after ${passed} passing checks:\n`, err);
  process.exitCode = 1;
} finally {
  await context.close();
  await client.close().catch(() => undefined);
  site.closeAllConnections();
  site.close();
  // Never let a lingering handle (e.g. a browser keep-alive socket) hold the run open.
  setTimeout(() => process.exit(process.exitCode ?? 0), 2_000).unref();
}
