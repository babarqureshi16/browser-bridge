# Directories and lists

Where people look for MCP servers and agent tools. Each listing is a permanent source of visitors, so these are worth more than any single post. Submit them yourself; the exact text is below.

## Text to reuse

- **Name:** Browser Bridge
- **Short description** (one line): `Let any AI agent (Antigravity, Claude Code, Cursor) use your real Chrome, with your sign-ins, safely.`
- **Long description:** Browser Bridge is a Chrome extension plus a local MCP server. Agents can open tabs, read pages as an accessibility tree, click and type with real input, fill forms, upload files, take screenshots and read console and network logs, in the user's everyday Chrome. Several agents can work at once, each in its own tab group. The extension asks before new sites and risky clicks, always blocks banking and password sites, and logs every action.
- **Install:** `npx -y browser-bridge-agent` (plus the Chrome extension)
- **Repository:** https://github.com/babarqureshi16/browser-bridge
- **npm:** https://www.npmjs.com/package/browser-bridge-agent
- **Category:** Browser automation
- **License:** MIT
- **Logo:** `packages/extension/static/icons/icon-128.png`

## 1. Glama (do this first)

Glama is a large MCP directory, and the biggest awesome list requires a Glama listing before it accepts new entries.

1. Go to https://glama.ai/mcp/servers and use **Add server** (sign in with GitHub).
2. Submit the repository URL. Glama reads the README and the npm package.
3. When the listing exists, it gives you a **badge**. Send me the badge code and I'll add it to the README (the awesome list checks for that backlink).

## 2. awesome-mcp-servers (about 99,000 stars)

Repository: https://github.com/punkpeye/awesome-mcp-servers. Its CONTRIBUTING.md asks for a fork, a branch, one line in `README.md`, and the Glama backlink noted in the pull request.

**Section:** `### 📂 Browser Automation`, in alphabetical order by repository name (after the `a…` entries).

**Line to add** (📇 = TypeScript, 🏠 = runs locally, 🍎 🪟 🐧 = macOS, Windows, Linux):

```markdown
- [babarqureshi16/browser-bridge](https://github.com/babarqureshi16/browser-bridge) 📇 🏠 🍎 🪟 🐧 - Chrome extension + MCP server that lets any agent (Antigravity, Claude Code, Cursor) use your real, signed-in Chrome: accessibility-tree reading, real clicks and typing, forms, uploads, screenshots, console/network logs. Each agent gets its own tab group; site approval, risky-click confirmation and an activity log are enforced in the extension.
```

**Pull request title:** `Add babarqureshi16/browser-bridge`

**Pull request description:**

> Adds Browser Bridge to Browser Automation: a Chrome extension plus an MCP server (npm: `browser-bridge-agent`) that lets any MCP agent work in the user's everyday Chrome, each agent in its own tab group, with approvals and an activity log enforced in the extension. MIT licensed.
>
> Glama listing: <paste the Glama URL>
> Backlink: Glama badge in the README.

When the Glama listing is live, I can prepare this pull request for you to review before it's opened.

## 3. The official MCP Registry ✅ done

Listed as `io.github.babarqureshi16/browser-bridge` (server 1.4.1) at https://registry.modelcontextprotocol.io, the official catalogue that MCP clients and other directories read from. To update it after a new server release, bump `version` in `packages/mcp-server/server.json`, publish to npm, then run `mcp-publisher login github` and `mcp-publisher publish` back to back from `packages/mcp-server` (the login token expires within minutes). See `docs/RELEASE.md`.

## 4. Other directories (submit through each site's form)

| Directory | Where to submit |
| --- | --- |
| mcp.so | https://mcp.so (Submit) |
| Smithery | https://smithery.ai (add a server from GitHub) |
| PulseMCP | https://www.pulsemcp.com (Submit) |
| MCP Market | https://mcpmarket.com (Submit) |

Check each site's current submission page; these sites change their forms often.

## 5. Where people ask about this (answer, don't advertise)

The Google AI developer forum (https://discuss.ai.google.dev) has threads from Antigravity users asking how to let the browser agent use their own logged-in Chrome. When a thread is genuinely asking for that, a short, honest reply helps:

> I had the same problem, so I built a small open-source extension for it: Browser Bridge lets Antigravity work in your everyday Chrome through an MCP server, in its own tab group, with approval for new sites. Setup: https://github.com/babarqureshi16/browser-bridge/blob/main/docs/ANTIGRAVITY.md (disclosure: I made it)

Only where it answers the actual question, once per thread, with the disclosure. Don't post it in bug reports, in threads about other problems, or in vendors' issue trackers.
