// End-to-end test for Phase 2: read_page, find, click, type, press_key, form_input.
// Run: pnpm build && E2E_CHANNEL=msedge node e2e/phase2.test.mjs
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
const tmp = join(tmpdir(), `browser-bridge-e2e-phase2-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const serverEntry = join(root, "packages/mcp-server/dist/index.cjs");
const PORT = 17398;
const CODE = "135791";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const pages = {
  "/form": `<!doctype html><title>Form Test</title>
<main>
  <h1>Signup</h1>
  <label for="name">Full name</label><input id="name">
  <label>Email <input id="email" type="email" placeholder="you@example.com"></label>
  <label for="pw">Password</label><input id="pw" type="password">
  <select id="plan" aria-label="Plan"><option value="free">Free</option><option value="pro">Pro</option></select>
  <label><input id="terms" type="checkbox"> I agree</label>
  <div id="fancy" style="cursor:pointer" onclick="this.textContent='Fancy clicked ' + (event.isTrusted ? 'trusted' : 'synthetic')">Fancy div</div>
  <button id="save" onclick="document.getElementById('out').textContent = 'Saved by ' + (event.isTrusted ? 'trusted' : 'synthetic') + ' click: ' + document.getElementById('name').value + ' / ' + document.getElementById('plan').value + ' / ' + document.getElementById('terms').checked">Save</button>
  <p id="out">Nothing yet</p>
  <p>Keys: <span id="keys"></span></p>
  <a href="/big">Go to the big button</a>
  <div style="display:none"><button>Hidden button</button></div>
</main>
<script>
  document.getElementById('name').addEventListener('keydown', e => {
    document.getElementById('keys').textContent += e.key + (e.isTrusted ? '' : '?') + ' ';
  });
</script>`,
  "/big": `<!doctype html><title>Big Button</title>
<button style="position:fixed;top:0;left:0;width:100%;height:120px" onclick="document.title='Big clicked'">Big</button>`,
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
  return { error: !!r.isError, text: r.content.map((c) => c.text).join("\n") };
};
const ok = async (name, args) => {
  const r = await call(name, args);
  assert.equal(r.error, false, `${name} failed: ${r.text}`);
  return r.text;
};
/** Pull the ref of the first tree line that matches. */
const refIn = (tree, pattern) => {
  const line = tree.split("\n").find((l) => pattern.test(l));
  assert.ok(line, `no line matching ${pattern} in:\n${tree}`);
  return /\[(ref_\d+)\]/.exec(line)[1];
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
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.fill("#port", String(PORT));
  await popup.fill("#code", CODE);
  await popup.click("#pairBtn");
  await popup.waitForFunction(() => document.querySelector("#status").dataset.state === "connected");
  // Phase 4 asks before using a new site; this suite tests other things, so pre-allow the test host.
  await popup.evaluate(() => chrome.storage.local.set({ allowedSites: { "127.0.0.1": "test" } }));

  // Opened in the background on purpose: real users keep working in other tabs.
  const tabId = JSON.parse(await ok("tab_open", { url: `${base}/form` })).tabId;
  const pageText = async () => ok("get_page_text", { tabId });

  let tree;
  await step("read_page interactive lists controls with refs, skips hidden ones", async () => {
    tree = await ok("read_page", { tabId, filter: "interactive" });
    for (const p of [/textbox "Full name" \[ref_\d+\]/, /textbox "Email" \[ref_\d+\]/, /combobox "Plan" \[ref_\d+\] value="Free"/,
      /checkbox "I agree" \[ref_\d+\] unchecked/, /button "Save" \[ref_\d+\]/, /clickable "Fancy div"/, /link "Go to the big button" \[ref_\d+\] href=\/big/]) {
      assert.match(tree, p);
    }
    assert.doesNotMatch(tree, /Hidden button/);
    assert.doesNotMatch(tree, /heading/);
  });

  await step("read_page all adds headings and text, nested", async () => {
    const all = await ok("read_page", { tabId, filter: "all" });
    assert.match(all, /main \[ref_\d+\]/);
    assert.match(all, /\n {2}heading "Signup" \[ref_\d+\] level=1/);
    assert.match(all, /text "Nothing yet"/);
  });

  await step("find returns matching elements with refs", async () => {
    const r = await ok("find", { tabId, query: "save" });
    assert.match(r, /1 match/);
    assert.match(r, /button "Save" \[ref_\d+\]/);
    assert.match(await ok("find", { tabId, query: "nothing yet" }), /text "Nothing yet" in paragraph|text "Nothing yet" in p/);
    assert.match(await ok("find", { tabId, query: "zzz-no-match" }), /No elements match/);
  });

  const nameRef = refIn(tree, /textbox "Full name"/);
  await step("type appends, and clear replaces", async () => {
    assert.match(await ok("type", { tabId, ref: nameRef, text: "Ada" }), /now contains: "Ada"/);
    assert.match(await ok("type", { tabId, ref: nameRef, text: " Lovelace" }), /now contains: "Ada Lovelace"/);
    assert.match(await ok("type", { tabId, ref: nameRef, text: "Grace Hopper", clear: true }), /now contains: "Grace Hopper"/);
  });

  await step("press_key sends trusted key events to the focused field", async () => {
    await ok("press_key", { tabId, keys: "End shift+a ctrl+a Backspace" });
    const t = await pageText();
    assert.match(t, /Keys: End Shift A Control a Backspace|Keys: End A a Backspace/);
    assert.doesNotMatch(t, /\?/);
    // ctrl+a then Backspace cleared the field
    const after = await ok("read_page", { tabId, filter: "interactive" });
    assert.match(after, /textbox "Full name" \[ref_\d+\] value=""/);
    await ok("type", { tabId, ref: nameRef, text: "Grace Hopper" });
  });

  await step("form_input sets a select and a checkbox", async () => {
    assert.match(await ok("form_input", { tabId, ref: refIn(tree, /combobox "Plan"/), value: "Pro" }), /to "Pro"/);
    assert.match(await ok("form_input", { tabId, ref: refIn(tree, /checkbox "I agree"/), value: true }), /to "checked"/);
    const bad = await call("form_input", { tabId, ref: refIn(tree, /combobox "Plan"/), value: "Enterprise" });
    assert.equal(bad.error, true);
    assert.match(bad.text, /Choices: Free, Pro/);
  });

  await step("password fields are refused for type and form_input", async () => {
    const pw = refIn(tree, /textbox "Password"/);
    assert.match((await call("type", { tabId, ref: pw, text: "hunter2" })).text, /SECRET_FIELD/);
    assert.match((await call("form_input", { tabId, ref: pw, value: "hunter2" })).text, /SECRET_FIELD/);
  });

  await step("click by ref fires a trusted click and the page sees the form state", async () => {
    assert.match(await ok("click", { tabId, ref: refIn(tree, /button "Save"/) }), /Clicked button "Save"/);
    assert.match(await pageText(), /Saved by trusted click: Grace Hopper \/ pro \/ true/);
  });

  await step("click works on a cursor:pointer div with no role", async () => {
    await ok("click", { tabId, ref: refIn(tree, /clickable "Fancy div"/) });
    assert.match(await pageText(), /Fancy clicked trusted/);
  });

  await step("clicking a link navigates and waits for the load", async () => {
    const r = await ok("click", { tabId, ref: refIn(tree, /link "Go to the big button"/) });
    assert.match(r, /Now at: Big Button/);
  });

  await step("old refs fail clearly after navigation", async () => {
    const r = await call("click", { tabId, ref: nameRef });
    assert.equal(r.error, true);
    assert.match(r.text, /REF_NOT_FOUND/);
  });

  await step("click by coordinates", async () => {
    assert.match(await ok("click", { tabId, x: 200, y: 50 }), /Clicked button "Big"/);
    assert.match(await ok("tabs_list"), /Big clicked/);
  });

  await step("bad arguments are rejected", async () => {
    assert.match((await call("click", { tabId })).text, /BAD_ARGS/);
    assert.match((await call("press_key", { tabId, keys: "hyper+x" })).text, /Unknown modifier/);
    assert.match((await call("click", { tabId, ref: "button" })).text, /ref_12/);
  });

  console.log(`\nAll ${passed} Phase 2 checks passed.`);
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
