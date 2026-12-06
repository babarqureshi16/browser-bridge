# Contributing to Browser Bridge

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Getting set up

```powershell
pnpm install
pnpm build
pnpm typecheck
```

Load `packages/extension/dist` in `chrome://extensions` (Developer mode, **Load unpacked**) and point an MCP client at `packages/mcp-server/dist/index.cjs`. See [docs/SETUP.md](docs/SETUP.md).

## Tests

Every change should keep the end-to-end suites passing:

```powershell
$env:E2E_CHANNEL = "msedge"; pnpm test:e2e
```

The suites start the real server, load the extension into a headless browser, pair, and drive the tools against a local page. Use Microsoft Edge (`msedge`) or Playwright's Chromium (`npx playwright install chromium`, then `E2E_CHANNEL=chromium`); branded Google Chrome ignores `--load-extension`.

New features need a test. Copy the structure of an existing suite in `e2e/`, and give it its own port (17390–17399) and temp folder.

## Where things live

- `packages/protocol`: the message and tool types shared by server and extension. Change these first.
- `packages/mcp-server/src/tools.ts`: tool definitions the agent sees. Descriptions matter: agents read them.
- `packages/extension/src/background.ts`: tool handlers in the extension.
- `packages/extension/src/content.ts`: code that runs inside pages. It must not use `innerHTML` (pages with Trusted Types reject it).
- `packages/extension/src/safety.ts`: approvals, blocked sites, pause, activity log.

## Safety rules for changes

Browser Bridge acts in people's real, signed-in browsers. Pull requests must not:

- weaken the blocked-site list, the secret-field refusal, the upload checks or the approval flow without discussion in an issue first;
- let page content reach the agent without the untrusted-content wrapper;
- open the WebSocket beyond `127.0.0.1` or accept web-page origins;
- store typed text or form values in the activity log;
- add analytics, remote code or network calls to third parties.

## Pull requests

- Keep each pull request focused on one change, and describe what you tested.
- Run `pnpm typecheck` and the e2e suites before opening it.
- Update `README.md`, `docs/` and `CHANGELOG.md` when behaviour changes.

## Reporting bugs

Open an issue with your OS, Chrome version, MCP client (Antigravity, Claude Code…), what you asked the agent, and what happened. The extension's activity log (popup > **Activity log** > Export JSON) helps; check it for anything private before attaching it.
