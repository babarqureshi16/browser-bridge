# Changelog

## 1.4.1

- Server (`browser-bridge-agent`): listed in the official MCP Registry as `io.github.babarqureshi16/browser-bridge`. No change in behaviour.

### Extension

- When a page navigates while the agent is reading it (a redirect, or a click that loads a new page), the extension now waits for the new page and retries once, instead of failing with a misleading "Chrome blocked access to this page" error.
- Test reliability fixes for CI.

## 1.4.0

- `browser-bridge-agent demo`: a guided demo that pairs and then acts like an agent (opens a page, reads it, clicks a link), explaining each step. No AI agent needed; made for store reviewers and first-time users.
- A small support card in the popup (star, support, Pro updates), at most once per browser session and only after the extension has been used a few times. Turn it off in Settings.
- Settings page: an About section with the project links.
- A landing page and web privacy policy in `docs/` for GitHub Pages, and a demo GIF in the README.
- Store listing updated for a free launch.

## 1.3.0

- Several agents at once, each in its own colour-coded tab group (**Agent · Claude**, **Agent · Antigravity**…). Agents can't use each other's tabs.
- Agent names appear in the on-page label, the approval windows and the activity log. Set a custom name with `BRIDGE_AGENT_NAME`.
- Fixed: pairing could time out when it coincided with a background reconnect.

## 1.2.0

- New `batch` tool: several steps in one agent turn.
- `type` clicks into the field with the real mouse first and reports when the page rejects the value.
- Approval prompts: `NO_ANSWER` when nobody responds (instead of a "no"), a **?** badge, a **Show it** button in the popup, taskbar flashing, and 2½ minutes to answer.
- The debugger stays attached while the agent works, so Chrome's debugging bar no longer flickers between steps.
- Faster page calls: the page script is injected only when needed.

## 1.1.0

- New `upload_file` tool, with upload folders and blocking of key, credential and browser-profile files.
- Settings page: site access mode, risky-action prompts, upload folders, watching the agent, and a searchable list of allowed sites.
- On-page activity: glow, label and animated cursor. Optional "Follow the agent".
- Several agent windows share one server and connection, with automatic takeover.
- Leaner token use: server instructions for agents, and `read_page` lists only controls by default.

## 1.0.0

- First release: 15 tools for tabs, page reading, clicking, typing, forms, screenshots, console and network logs.
- Safety: site approval, blocked sites, confirmation before risky clicks, pause switch, activity log, secret-field refusal.
- Packaged for npm (`browser-bridge-agent`) and the Chrome Web Store.
