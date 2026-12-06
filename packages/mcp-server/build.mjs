import { build } from "esbuild";

// One self-contained CommonJS file, so the MCP config only needs `node dist/index.cjs`.
await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
  external: ["bufferutil", "utf-8-validate"],
  logLevel: "info",
});
