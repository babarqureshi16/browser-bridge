// Renders the extension icons from SVG to PNG with a headless browser.
// Run: E2E_CHANNEL=msedge node scripts/make-icons.mjs   (or chromium)
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const dir = resolve(import.meta.dirname, "../packages/extension/static/icons");
const big = readFileSync(join(dir, "icon.svg"), "utf8");
const small = readFileSync(join(dir, "icon-small.svg"), "utf8");

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "chromium", headless: true });
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const svg = size <= 16 ? small : big;
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: join(dir, `icon-${size}.png`), omitBackground: true });
  await page.close();
  console.log(`icon-${size}.png`);
}
await browser.close();
