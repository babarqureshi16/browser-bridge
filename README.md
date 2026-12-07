<p align="center">
  <img src="packages/extension/static/icons/icon-128.png" width="96" height="96" alt="Browser Bridge icon" />
</p>

<h1 align="center">Browser Bridge</h1>

<p align="center">
  <b>Let any AI agent use your real Chrome, safely.</b><br />
  Works with Google Antigravity, Claude Code, Cursor and every other MCP client, at the same time.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue.svg" /></a>
  <img alt="Version 1.4.1" src="https://img.shields.io/badge/version-1.4.1-informational.svg" />
  <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg" />
  <a href="https://www.npmjs.com/package/browser-bridge-agent"><img alt="npm" src="https://img.shields.io/npm/v/browser-bridge-agent.svg" /></a>
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-8A2BE2.svg" />
  <img alt="84 end-to-end checks" src="https://img.shields.io/badge/e2e%20checks-84%20passing-brightgreen.svg" />
  <a href="https://glama.ai/mcp/servers/babarqureshi16/browser-bridge"><img alt="Browser Bridge MCP server on Glama" src="https://glama.ai/mcp/servers/babarqureshi16/browser-bridge/badges/score.svg" /></a>
</p>

<p align="center">
  <img src="docs/images/demo.gif" width="760" alt="An agent searching a store and adding to cart through Browser Bridge, with the blue glow, the agent label and the moving cursor" />
  <br /><sub>A real session: Claude searches a demo store and adds to cart. The glow, label and cursor are Browser Bridge showing what the agent does.</sub>
</p>

Browser Bridge is a Chrome extension plus a small local server. Your agent can open pages, read them, click, type, fill forms, upload files, take screenshots and read console and network logs, in **your own Chrome with your own sign-ins**, while you stay in control.

> **Using Google Antigravity?** Its built-in browser agent runs in a [separate Chrome profile](https://antigravity.google/docs/ide/separate-chrome-profile) with none of your sign-ins. Browser Bridge lets Antigravity work in your everyday Chrome instead, with the accounts you're already logged in to. **[Antigravity setup guide →](docs/ANTIGRAVITY.md)**

## Why Browser Bridge

- **Any agent, not one vendor.** It speaks the Model Context Protocol, so Antigravity, Claude Code, Cursor, Claude Desktop and others can all use it.
- **Several agents at once.** Each agent gets its own colour-coded tab group (**Agent · Claude**, **Agent · Antigravity**) and can't touch the others' tabs.
- **Your real browser.** It uses your existing Chrome profile and sign-ins, not a separate automation browser.
- **Safety built into the extension**, where the agent can't switch it off: site approval, blocked banking and password sites, confirmation before Pay, Delete, Publish and similar clicks, a pause switch, and an activity log.
- **You can watch it work.** A glow around the agent's tab, a label saying what it's doing, and a cursor that moves to every click.
- **Built for slow agents.** A `batch` tool runs several steps in one agent turn, and the server tells agents how to work with fewer tokens.
- **File uploads.** It attaches files through a site's own "Select files" button, without the file picker appearing.

## How it works

```
Antigravity ──┐
Claude Code ──┼── MCP (stdio) ──► local server ──► WebSocket 127.0.0.1 ──► Chrome extension ──► your tabs
Cursor ───────┘                  (shared by all agents)
```

The first agent to start runs the server; other agents join it. The extension pairs once with a 6-digit code and remembers it.

<p align="center">
  <img src="docs/images/screenshot-1-overview.png" width="640" alt="Browser Bridge popup: connected, paired, pause button, site and risky-action summary" />
</p>

## Quick start

You need Chrome and Node.js 20 or newer.

1. **Install the extension.** Download `browser-bridge-extension-<version>.zip` from the [latest release](https://github.com/babarqureshi16/browser-bridge/releases/latest) and unzip it. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the unzipped folder. (Chrome Web Store listing coming soon.)

2. **Add the server to your agent.** It's on npm as [`browser-bridge-agent`](https://www.npmjs.com/package/browser-bridge-agent), so there's nothing to build. For Antigravity, Cursor or Claude Desktop, add this to the MCP config:

   ```json
   {
     "mcpServers": {
       "browser-bridge": {
         "command": "npx",
         "args": ["-y", "browser-bridge-agent"]
       }
     }
   }
   ```

   For Claude Code:

   ```powershell
   claude mcp add --scope user browser-bridge -- npx -y browser-bridge-agent
   ```

   On Windows, if your agent can't start `npx`, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "browser-bridge-agent"]`.

3. **Pair once.** Ask your agent to *"run bridge_status"*, then type the 6-digit code it shows into the extension popup.

4. **Try it.** *"Using my Chrome, open example.com and summarise it."*

No AI agent handy? Run `npx -y browser-bridge-agent demo`. It pairs, then plays the agent's part: it opens a page, reads it and clicks a link, explaining each step.

**From source:** `git clone https://github.com/babarqureshi16/browser-bridge.git`, then `pnpm install && pnpm build`. Load `packages/extension/dist` and use `node <repo>/packages/mcp-server/dist/index.cjs` as the server command.

The full guide, with every client and troubleshooting tips, is in [docs/SETUP.md](docs/SETUP.md).

### Find it in MCP directories

- **Official MCP Registry:** `io.github.babarqureshi16/browser-bridge`
- **Glama:** [glama.ai/mcp/servers/babarqureshi16/browser-bridge](https://glama.ai/mcp/servers/babarqureshi16/browser-bridge), where you can browse the server's tools and check its quality score before installing.

## Tools

| Tool | What it does |
| --- | --- |
| `bridge_status` | Whether Chrome is connected; if not, the pairing code |
| `tabs_list` | Your agent's own tabs |
| `tab_open` | Opens a URL in a new tab in your agent's group and waits for it to load |
| `tab_close` | Closes one of your agent's tabs |
| `navigate` | Loads a URL, or goes back, forward or reloads |
| `get_page_text` | The page's visible text, marked as untrusted content |
| `read_page` | The page's controls, one line each, with refs like `ref_12`; `filter=all` adds headings and text |
| `find` | Elements whose role, name, value or text match; up to 20 refs |
| `click` | Clicks a ref, or x,y coordinates, with real mouse events |
| `type` | Clicks into a field and types; reports when the page rejects the value (for example a wrong date format) |
| `press_key` | Keys such as `Enter`, `Tab Tab`, `ctrl+a Backspace` |
| `form_input` | Sets a select option, checkbox, radio or text field directly |
| `upload_file` | Uploads files through a file field or a "Select files" button |
| `screenshot` | The visible area (PNG, in click coordinates) or the whole page (JPEG) |
| `console_logs` | Console messages and uncaught errors, including ones logged before the agent looked |
| `network_requests` | Requests since the page loaded; `record=true` adds methods, failures and response bodies |
| `batch` | Runs several of the above in one call, stopping at the first error |

Clicks, typing and keys go through the Chrome DevTools Protocol, so pages receive real, trusted events. While the agent works, Chrome shows a "started debugging this browser" bar. It disappears 3 minutes after the agent stops.

## Safety

<p align="center">
  <img src="docs/images/screenshot-3-risky-actions.png" width="640" alt="Approval window asking before the agent clicks Place order" />
</p>

| Safeguard | What happens |
| --- | --- |
| **Site approval** | The first time an agent uses a site, a small window asks: *Allow until Chrome restarts*, *Always allow*, or *Don't allow*. |
| **Blocked sites** | Banking, payment, crypto, account-login and password-manager sites are always refused, even if you approve. The list is in [`safety.ts`](packages/extension/src/safety.ts). |
| **Confirm risky actions** | Before a click on Pay, Buy, Place order, Delete, Submit, Send, Publish, Post and similar, or Enter in a form that submits one, you're asked first. |
| **File uploads** | Files outside the folders you choose need your OK. Key, credential and browser-profile files are never uploaded. |
| **Secret fields** | The agent never types into password, card-number or one-time-code fields. |
| **Pause switch** | **Pause agent** in the popup, or **Ctrl+Shift+Period**, stops everything at once. |
| **Activity log** | Every action, with the agent's name, time, site and result. Typed text is never stored. |
| **Untrusted content** | Page content reaches the agent labelled as untrusted data, to blunt prompt injection. |
| **Local only** | The server listens on 127.0.0.1 and accepts only Chrome extensions that paired with a one-time code. No servers, accounts or analytics. |

If an approval window waits while you're in another app, the toolbar badge shows **?**, the window flashes on the taskbar, and the popup offers **Show it**. If you don't answer, the agent is told you didn't see it, not that you said no.

## Settings

<p align="center">
  <img src="docs/images/settings-page.png" width="420" alt="Settings page: site access, risky actions, file uploads, watching the agent, always-allowed sites" />
</p>

- **Site access:** ask before each new site (default), or allow all sites.
- **Risky actions:** ask first (default), or don't ask.
- **File uploads:** folders whose files upload without asking.
- **Watching the agent:** show the glow and cursor, and follow the agent's tab.
- **Always-allowed sites:** a searchable list, so hundreds of sites stay manageable.

## Several agents at once

- **One pairing, one connection.** The first agent's server owns the connection, and later ones join it. If it closes, another takes over and Chrome reconnects on its own.
- **Separate tab groups.** Each agent works only in its own group. An agent that tries another agent's tab gets `TAB_NOT_OWNED`, naming the owner. To hand a tab to an agent, drag it into that agent's group.
- **Names.** Agent names come from each MCP client (`claude-code` becomes Claude). Set your own with `"env": { "BRIDGE_AGENT_NAME": "Research bot" }`.

## Configuration

Environment variables for the server, set under `"env"` in the MCP config:

| Variable | Default | Purpose |
| --- | --- | --- |
| `BRIDGE_PORT` | `17345` | WebSocket port; set the same port in the extension popup |
| `BRIDGE_EXTENSION_ID` | any | Only accept this extension id (from `chrome://extensions`) |
| `BRIDGE_TIMEOUT_MS` | `170000` | Per-request timeout, long enough for approval prompts |
| `BRIDGE_HOME` | `~/.browser-bridge` | Where the pairing token is stored |
| `BRIDGE_AGENT_NAME` | from the client | The agent's display name and tab group |

## Known limits

- Only the top frame is read; content inside iframes is not.
- Coordinate clicks may land slightly off on pages zoomed away from 100%.
- Risky-action detection reads visible labels, so an unlabelled icon button that deletes something won't trigger a confirmation.
- Automating sites through their web pages can conflict with their terms. For regular publishing to YouTube or Meta, their official APIs are the better route.

## Development

```powershell
pnpm install
pnpm typecheck
pnpm build
$env:E2E_CHANNEL = "msedge"; pnpm test:e2e
```

`test:e2e` runs eight suites (84 checks). Each starts the real MCP server, loads the extension into a headless browser, pairs, and drives every tool against a local test site. Use `E2E_CHANNEL=msedge`, or `chromium` after `npx playwright install chromium`; branded Google Chrome no longer accepts `--load-extension`.

| Path | What |
| --- | --- |
| `packages/extension` | The Chrome extension (Manifest V3, TypeScript, esbuild) |
| `packages/mcp-server` | The MCP server, published to npm as `browser-bridge-agent` |
| `packages/protocol` | Types shared between the two |
| `e2e/` | End-to-end suites |
| `scripts/` | Web Store packaging, store images, icons |
| `docs/` | Setup, release, store listing, privacy policy |

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
