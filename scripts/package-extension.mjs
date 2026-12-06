// Builds the extension and zips it for upload to the Chrome Web Store.
// Run: node scripts/package-extension.mjs   -> release/browser-bridge-extension-<version>.zip
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ext = join(root, "packages/extension");
const dist = join(ext, "dist");

execFileSync("pnpm", ["--filter", "@bb/extension", "build"], { cwd: root, stdio: "inherit", shell: true });

const { version } = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));
const outDir = join(root, "release");
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `browser-bridge-extension-${version}.zip`);
rmSync(out, { force: true });

// Listing the entries (not ".") keeps manifest.json at the zip root, as the Web Store requires.
const entries = readdirSync(dist);
if (process.platform === "win32") {
  // Windows' own bsdtar writes zip with -a (Git Bash's GNU tar on PATH cannot).
  const tar = join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe");
  execFileSync(tar, ["-a", "-c", "-f", out, "-C", dist, ...entries], { stdio: "inherit" });
} else {
  execFileSync("zip", ["-r", "-q", out, ...entries], { cwd: dist, stdio: "inherit" });
}
console.log(`\nWeb Store package: ${out}`);
