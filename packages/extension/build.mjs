import { build } from "esbuild";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

await build({
  entryPoints: { background: "src/background.ts", popup: "src/popup.ts", content: "src/content.ts", approve: "src/approve.ts", log: "src/log.ts", options: "src/options.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome116",
  // Lets the background tell whether a page still runs an older copy of content.js.
  define: { __BUILD_ID__: JSON.stringify(String(Date.now())) },
  logLevel: "info",
});

for (const file of ["manifest.json", "popup.html", "approve.html", "log.html", "options.html"]) copyFileSync(`static/${file}`, `dist/${file}`);
cpSync("static/icons", "dist/icons", { recursive: true, filter: (src) => !src.endsWith(".svg") });
console.log("Extension built to packages/extension/dist (load it unpacked in chrome://extensions)");
