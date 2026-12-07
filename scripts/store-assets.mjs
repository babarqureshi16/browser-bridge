// Captures the real extension UI and composes Chrome Web Store images:
// four 1280x800 screenshots and a 440x280 promo tile, in release/store/.
// Run: pnpm build && E2E_CHANNEL=msedge node scripts/store-assets.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const tmp = join(root, ".e2e-tmp", "store");
const out = join(root, "release", "store");
const extensionPath = join(root, "packages/extension/dist");
const PORT = 17391;
const CODE = "112233";

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
mkdirSync(out, { recursive: true });

// A small demo shop for the agent to act on.
const shop = `<!doctype html><title>Demo Shop</title>
<main style="font-family:system-ui;padding:24px">
  <h1>Demo Shop</h1>
  <p>Blue running shoes, size 42. $79.</p>
  <label for="qty">Quantity</label> <input id="qty" value="1">
  <button>Add to wishlist</button>
  <button>Place order</button>
</main>`;
const site = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(shop);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
// A friendly host name for the screenshots, mapped to the local server below.
const base = `http://demo-shop.test:${site.address().port}`;

const client = new Client({ name: "store-assets", version: "0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "packages/mcp-server/dist/index.cjs")],
    env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
    stderr: "ignore",
  }),
);
const call = (name, args = {}) => client.callTool({ name, arguments: args });

const context = await chromium.launchPersistentContext(join(tmp, "profile"), {
  channel: process.env.E2E_CHANNEL || "chromium",
  headless: true,
  deviceScaleFactor: 2,
  args: [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    "--host-resolver-rules=MAP demo-shop.test 127.0.0.1",
  ],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const extUrl = (p) => `chrome-extension://${new URL(worker.url()).host}/${p}`;

const shots = {};
const grab = async (page, name, selector = "html") => {
  shots[name] = (await page.locator(selector).screenshot()).toString("base64");
};

// Pair, then capture the approval windows as the agent hits them.
const popup = await context.newPage();
await popup.setViewportSize({ width: 324, height: 560 });
await popup.goto(extUrl("popup.html"));
await popup.fill("#port", String(PORT));
await popup.fill("#code", CODE);
await popup.click("#pairBtn");
await popup.waitForFunction(() => document.querySelector("#status").dataset.state === "connected");

async function captureApproval(name, button, tool, args) {
  const prompt = context.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html") });
  const pending = call(tool, args);
  const page = await prompt;
  await page.setViewportSize({ width: 460, height: 230 });
  await page.waitForLoadState();
  await grab(page, name);
  // The approval window closes itself on click, which can beat Playwright's post-click checks on fast machines.
  await page.click(button).catch((e) => { if (!/closed/i.test(String(e))) throw e; });
  return pending;
}

const opened = await captureApproval("siteApproval", "#allow-always", "tab_open", { url: `${base}/` });
const tabId = JSON.parse(opened.content[0].text).tabId;
const tree = (await call("read_page", { tabId, filter: "interactive" })).content[0].text;
const ref = (re) => /\[(ref_\d+)\]/.exec(tree.split("\n").find((l) => re.test(l)))[1];
await call("type", { tabId, ref: ref(/textbox "Quantity"/), text: "2", clear: true });
await call("click", { tabId, ref: ref(/button "Add to wishlist"/) });
await captureApproval("actionApproval", "#deny-action", "click", { tabId, ref: ref(/button "Place order"/) });
await call("tab_open", { url: "https://www.paypal.com/" }); // blocked: shows up in the log

await popup.reload();
await popup.waitForFunction(() => document.querySelector("#site-summary").textContent.includes("1 always allowed"));
await grab(popup, "popup");

// The settings page, for the README.
const settings = await context.newPage();
await settings.setViewportSize({ width: 760, height: 1180 });
await settings.goto(extUrl("options.html"));
await settings.waitForFunction(() => document.querySelector("#sites").textContent.includes("demo-shop.test"));
await settings.screenshot({ path: join(out, "settings-page.png"), fullPage: true });

const log = await context.newPage();
await log.setViewportSize({ width: 900, height: 420 });
await log.goto(extUrl("log.html"));
await log.waitForSelector("#rows tr");
await grab(log, "log");

await context.close();
await client.close();
site.close();

// --- compose the store images ------------------------------------------------
const icon = readFileSync(join(root, "packages/extension/static/icons/icon-128.png")).toString("base64");
const img = (b64, style = "") => `<img src="data:image/png;base64,${b64}" style="${style}">`;
const frame = (b64, width) =>
  `<div style="background:#fff;border-radius:14px;box-shadow:0 20px 50px rgba(10,30,90,.35);overflow:hidden;width:${width}px">${img(b64, `width:${width}px;display:block`)}</div>`;

const slide = (title, lines, visual) => `<!doctype html><html><body style="margin:0;width:1280px;height:800px;
  background:linear-gradient(135deg,#4c8df6,#1a4fd6);font-family:'Segoe UI',system-ui,sans-serif;color:#fff;
  display:flex;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box">
  <div style="flex:0 0 470px">
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:28px">${img(icon, "width:56px;height:56px")}
      <span style="font-size:24px;font-weight:600;opacity:.95">Browser Bridge</span></div>
    <h1 style="font-size:46px;line-height:1.12;margin:0 0 24px;font-weight:700">${title}</h1>
    ${lines.map((l) => `<p style="font-size:21px;line-height:1.45;margin:0 0 10px;opacity:.92">${l}</p>`).join("")}
  </div>
  <div style="flex:1;display:flex;justify-content:center">${visual}</div>
</body></html>`;

const pages = {
  "screenshot-1-overview.png": slide(
    "Let your AI agent use your browser, safely",
    ["Works with Antigravity, Claude Code, Cursor and any MCP client.", "Each agent works only in its own tab group.", "Pause everything with Ctrl+Shift+Period."],
    frame(shots.popup, 340),
  ),
  "screenshot-2-site-approval.png": slide(
    "You approve every new site",
    ["The first time the agent visits a site, Chrome asks you.", "Banking, payment and password sites are always blocked."],
    frame(shots.siteApproval, 560),
  ),
  "screenshot-3-risky-actions.png": slide(
    "Risky clicks need your OK",
    ["Before the agent clicks Pay, Buy, Delete, Submit or Publish, you decide.", "Password and card fields are never filled by the agent."],
    frame(shots.actionApproval, 560),
  ),
  "screenshot-4-activity-log.png": slide(
    "See everything it did",
    ["Every action is logged with the site and the result.", "Typed text is never stored. Export as JSON any time."],
    frame(shots.log, 620),
  ),
};

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "chromium", headless: true });
for (const [file, html] of Object.entries(pages)) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(html);
  await page.screenshot({ path: join(out, file) });
  await page.close();
  console.log(file);
}
const tile = await browser.newPage({ viewport: { width: 440, height: 280 } });
await tile.setContent(`<!doctype html><html><body style="margin:0;width:440px;height:280px;
  background:linear-gradient(135deg,#4c8df6,#1a4fd6);font-family:'Segoe UI',system-ui,sans-serif;color:#fff;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px">
  ${img(icon, "width:96px;height:96px")}
  <div style="font-size:30px;font-weight:700">Browser Bridge</div>
  <div style="font-size:16px;opacity:.92">Your AI agent in Chrome, with your approval</div>
</body></html>`);
await tile.screenshot({ path: join(out, "promo-tile-440x280.png") });
console.log("promo-tile-440x280.png");
await browser.close();
console.log(`\nStore images in ${out}`);
