# Browser Bridge: notes for Claude

A Chrome extension plus a local MCP server that lets AI agents (Google Antigravity, Claude Code, Cursor…) read and control tabs in the user's real Chrome. Versions: the extension's is in `packages/extension/static/manifest.json`; the server's (published to npm as `browser-bridge-agent`) is in `packages/mcp-server/package.json` and `VERSION` in `packages/mcp-server/src/index.ts`; the root `package.json` follows the newest. Bump only the part that changed, so the npm package isn't republished for extension-only fixes.

## Layout

| Path | What |
| --- | --- |
| `packages/protocol/src/index.ts` | Shared types: tool args/results, error codes, timeouts, `RISKY_ACTION_WORDS`, agent naming helpers |
| `packages/mcp-server/src/bridge.ts` | WebSocket hub on 127.0.0.1:17345. First server = primary (owns the extension connection); later servers join as peers and relay; a peer takes over if the primary exits |
| `packages/mcp-server/src/tools.ts` | The MCP tools, including `batch` and `upload_file` (the server resolves paths and blocks key/credential files) |
| `packages/mcp-server/src/index.ts` | Startup and the `INSTRUCTIONS` sent to agents |
| `packages/extension/src/background.ts` | Service worker: connection, pairing, tool handlers, CDP input, per-agent tab groups |
| `packages/extension/src/content.ts` | Page script: accessibility tree and refs, forms, upload targeting, the on-page overlay (closed shadow DOM, no innerHTML) |
| `packages/extension/src/safety.ts` | Blocked sites, site approval, risky-action and upload confirmation, approval window, pause switch, activity log |
| `packages/extension/src/{prefs,options,popup,approve,log}.ts` | Settings, settings page, popup, approval window, activity log page |
| `e2e/phase1…phase7.test.mjs` | End-to-end suites |
| `scripts/` | Web Store zip, store images, icons |

## Commands

```powershell
pnpm install
pnpm build
pnpm typecheck
$env:E2E_CHANNEL = "msedge"; pnpm test:e2e
node scripts/package-extension.mjs
```

Tests need Edge (`msedge`) or Playwright's Chromium (`chromium`); branded Chrome ignores `--load-extension`. Run the full suite in the background: it takes a few minutes.

## Gotchas

- When editing through a shell, backslashes in heredocs can be collapsed (`\\` becomes `\`), which silently breaks regexes and Windows paths. Prefer the file editor for anything with backslashes.
- Some source files have CRLF line endings; normalize them before matching text in scripts.
- Tests keep browser profiles in the OS temp folder, because synced folders (OneDrive and similar) lock profile files.
- The default port 17345 may be in use by the user's own running bridge. Tests use 17390–17399.
- Never weaken the safety checks in `safety.ts` or the untrusted-content wrapper in `tools.ts` without the user asking. See CONTRIBUTING.md.
