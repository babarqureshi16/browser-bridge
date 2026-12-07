// Records a real Browser Bridge session (an agent searching a demo store and adding to cart)
// and writes docs/images/demo.gif for the README. Everything shown is the real extension:
// the glow, the label and the moving cursor.
// Run: pnpm build && E2E_CHANNEL=msedge node scripts/demo-gif.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import gifenc from "gifenc";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import pngjs from "pngjs";

const { GIFEncoder, quantize, applyPalette } = gifenc;
const { PNG } = pngjs;

const root = resolve(import.meta.dirname, "..");
const tmp = join(tmpdir(), `browser-bridge-demo-${process.pid}`);
const extensionPath = join(root, "packages/extension/dist");
const PORT = 17392;
const CODE = "202612";
const W = 800;
const H = 500;

rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const store = `<!doctype html><title>Demo Store</title>
<style>
  body { margin: 0; font: 15px system-ui, "Segoe UI", sans-serif; background: #f6f7fb; color: #1f2328; }
  header { display: flex; align-items: center; gap: 14px; background: #fff; padding: 14px 24px; border-bottom: 1px solid #e3e5ea; }
  header b { font-size: 19px; }
  header input { flex: 1; font: inherit; padding: 9px 12px; border: 1px solid #c4c7c5; border-radius: 8px; }
  header button { font: inherit; padding: 9px 16px; border: 0; border-radius: 8px; background: #1a4fd6; color: #fff; }
  .cart { margin-left: 8px; font-weight: 600; }
  main { padding: 22px 24px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .card { background: #fff; border-radius: 12px; padding: 14px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
  .img { height: 110px; border-radius: 8px; background: linear-gradient(135deg, #dbe6ff, #f2e7ff); margin-bottom: 10px; display: grid; place-items: center; font-size: 40px; }
  .card button { width: 100%; font: inherit; margin-top: 8px; padding: 8px; border-radius: 8px; border: 1px solid #1a4fd6; background: #fff; color: #1a4fd6; }
  #hint { color: #57606a; }
</style>
<header>
  <b>Demo Store</b>
  <input id="q" aria-label="Search products" placeholder="Search products">
  <button onclick="search()">Search</button>
  <span class="cart">Cart: <span id="count">0</span></span>
</header>
<main>
  <p id="hint">Popular this week</p>
  <div class="grid" id="grid"></div>
</main>
<script>
  const all = [["👟", "Trail running shoes", "$79"], ["🎒", "Day hiking backpack", "$54"], ["⌚", "GPS sports watch", "$129"],
               ["🧢", "Running cap", "$18"], ["🧦", "Trail socks, 3 pack", "$15"], ["🥤", "Insulated bottle", "$24"]];
  function render(items) {
    grid.innerHTML = items.map(([e, n, p]) => '<div class="card"><div class="img">' + e + '</div><b>' + n + '</b><div>' + p +
      '</div><button onclick="count.textContent = +count.textContent + 1; this.textContent = \\'Added ✓\\'">Add to cart</button></div>').join("");
  }
  function search() {
    const q = document.getElementById("q").value.toLowerCase();
    hint.textContent = 'Results for "' + q + '"';
    render(all.filter(([, n]) => q.split(/\\s+/).some((w) => n.toLowerCase().includes(w))));
  }
  render(all);
</script>`;
const site = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(store);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const url = `http://demo-store.test:${site.address().port}/`;

const client = new Client({ name: "claude-code", version: "demo" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "packages/mcp-server/dist/index.cjs")],
    env: { ...process.env, BRIDGE_PORT: String(PORT), BRIDGE_PAIRING_CODE: CODE, BRIDGE_HOME: join(tmp, "home") },
    stderr: "ignore",
  }),
);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${text}`);
  return text;
};

const context = await chromium.launchPersistentContext(join(tmp, "profile"), {
  channel: process.env.E2E_CHANNEL || "chromium",
  headless: true,
  viewport: { width: W, height: H },
  args: [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    "--host-resolver-rules=MAP demo-store.test 127.0.0.1",
  ],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const popup = await context.newPage();
await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
await popup.fill("#port", String(PORT));
await popup.fill("#code", CODE);
await popup.click("#pairBtn");
await popup.waitForFunction(() => document.querySelector("#status").dataset.state === "connected");
await popup.evaluate(() => chrome.storage.local.set({ allowedSites: { "demo-store.test": "demo" } }));

const tabId = JSON.parse(await call("tab_open", { url })).tabId;
const page = context.pages().find((p) => p.url().startsWith(url));
await page.setViewportSize({ width: W, height: H });

// Record frames continuously while the agent works.
const frames = [];
let recording = true;
const recorder = (async () => {
  while (recording) {
    const started = Date.now();
    frames.push({ png: await page.screenshot({ type: "png" }), at: started });
    await new Promise((r) => setTimeout(r, Math.max(0, 110 - (Date.now() - started))));
  }
})();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const refOf = (text, re) => /\[(ref_\d+)\]/.exec(text.split("\n").find((l) => re.test(l)))[1];

await pause(700);
let tree = await call("read_page", { tabId });
await call("type", { tabId, ref: refOf(tree, /textbox "Search products"/), text: "trail running" });
await pause(500);
await call("click", { tabId, ref: refOf(tree, /button "Search"/) });
await pause(700);
tree = await call("read_page", { tabId });
await call("click", { tabId, ref: refOf(tree, /button "Add to cart"/) });
await pause(1600);
recording = false;
await recorder;

// Encode: one palette per frame, delays from the real timing (capped so pauses stay short).
const gif = GIFEncoder();
for (const [i, f] of frames.entries()) {
  const { data, width, height } = PNG.sync.read(f.png);
  const palette = quantize(data, 256);
  const index = applyPalette(data, palette);
  const next = frames[i + 1]?.at ?? f.at + 1500;
  gif.writeFrame(index, width, height, { palette, delay: Math.min(next - f.at, 1500) });
}
gif.finish();
const out = join(root, "docs/images/demo.gif");
writeFileSync(out, gif.bytes());
console.log(`${frames.length} frames -> ${out} (${(gif.bytes().length / 1024).toFixed(0)} KB)`);

await context.close();
await client.close();
site.closeAllConnections();
site.close();
setTimeout(() => process.exit(0), 1_000).unref();
