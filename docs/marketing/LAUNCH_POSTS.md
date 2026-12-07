# Launch posts

Ready to copy. Post them yourself, from your own accounts, ideally all on the same day once the Chrome Web Store listing is live (swap in the store link where it says `[store link]`; until then use the GitHub link).

**Ground rules that keep posts welcome (and your accounts safe):**

- Say you built it ("I made…"). Communities punish hidden self-promotion.
- One post per community. Don't cross-post the same text everywhere in an hour, and never paste it into other people's bug reports or threads that aren't asking for a tool.
- Reply to every comment in the first few hours; that's what pushes a post up.
- Read each subreddit's rules first; some allow self-promotion only on certain days or in a weekly thread.
- Lead with the problem, show the GIF, keep claims accurate.

Links to use:
- GitHub: https://github.com/babarqureshi16/browser-bridge
- Website: https://babarqureshi16.github.io/browser-bridge/
- Antigravity guide: https://github.com/babarqureshi16/browser-bridge/blob/main/docs/ANTIGRAVITY.md
- npm: https://www.npmjs.com/package/browser-bridge-agent
- Demo GIF (upload it as media where you can): `docs/images/demo.gif`

---

## Hacker News: Show HN

**Title** (80 characters max):

> Show HN: Browser Bridge – let any AI agent use your real Chrome, with approvals

**Text:**

> I built Browser Bridge because the agents I use each come with their own browser story. Google Antigravity's browser agent runs in a separate Chrome profile with none of my sign-ins, and I wanted one tool that any agent could use in my everyday Chrome.
>
> It's a Chrome extension plus a small local MCP server (npm: browser-bridge-agent). Any MCP client (Antigravity, Claude Code, Cursor, Claude Desktop) can open tabs, read pages as an accessibility tree, click and type with real input events, fill forms, upload files, and read console and network logs.
>
> Things I cared about:
> - Several agents at once: each gets its own tab group ("Agent · Claude", "Agent · Antigravity") and can't touch the others' tabs.
> - Safety lives in the extension, not the agent: per-site approval, banking and password-manager sites always blocked, a confirmation before clicks like Pay, Delete or Publish, no typing into password or card fields, a pause hotkey, and an activity log.
> - Visible: a glow around the agent's tab, a label saying what it's doing, and a cursor that moves to each click.
> - Built for slow agents: a batch tool runs several steps per agent turn.
> - Local only: the server listens on 127.0.0.1 and pairs with a one-time code. No accounts, servers or analytics.
>
> Try it without an agent: `npx -y browser-bridge-agent demo` pairs with the extension and walks through opening a page, reading it and clicking a link.
>
> MIT licensed. I'd love feedback, especially on the safety model and on what's missing.
> https://github.com/babarqureshi16/browser-bridge

---

## Reddit

### Antigravity communities (the main audience)

Check the subreddit's rules and flair first.

**Title:**

> I made a free extension so Antigravity can use your everyday Chrome (with your sign-ins) instead of its separate profile

**Body:**

> Antigravity's browser agent runs in its own Chrome profile, so it isn't signed in to anything: every dashboard, CMS or Google account means logging in again inside the agent's browser.
>
> I built **Browser Bridge** to fix that for my own work. It's a Chrome extension plus a small MCP server you add to Antigravity's `mcp_config.json` (`npx -y browser-bridge-agent`). Then you just say *"using my Chrome, …"* and Antigravity works in your normal Chrome, in its own tab group, with the accounts you're already logged in to.
>
> You stay in control: it asks before using a new site and before clicks like Pay, Delete or Publish; banking and password sites are always blocked; there's a pause hotkey and an activity log; and you can watch it work (glow, label, moving cursor).
>
> [GIF]
>
> Setup guide for Antigravity: https://github.com/babarqureshi16/browser-bridge/blob/main/docs/ANTIGRAVITY.md
> Free and open source (MIT). Feedback very welcome.

### r/ClaudeAI or r/ClaudeCode

**Title:**

> I built an MCP browser extension that Claude Code and Antigravity can use at the same time, each in its own tab group

**Body:**

> Browser Bridge is a Chrome extension plus an MCP server (`npx -y browser-bridge-agent`). I use Claude Code and Antigravity side by side, so I made them share one Chrome without stepping on each other: each agent gets its own colour-coded tab group and can't touch the other's tabs.
>
> It has the safety bits I wanted for a browser with my real sign-ins: per-site approval, a confirm before Pay/Delete/Publish-type clicks, banking and password sites blocked, a pause hotkey, an activity log, and a visible cursor while it works. There's also a `batch` tool so the agent can do several steps in one turn.
>
> [GIF]
>
> MIT, free: https://github.com/babarqureshi16/browser-bridge
> Try it without an agent: `npx -y browser-bridge-agent demo`

### r/mcp

**Title:**

> Browser Bridge: an MCP server + Chrome extension for driving your real Chrome (17 tools, multi-agent, approvals)

**Body:**

> Tools: tab_open, navigate, read_page (accessibility tree with refs), find, click, type, press_key, form_input, upload_file, screenshot, console_logs, network_requests, batch, and a few more.
>
> Design notes: the first server instance owns a localhost WebSocket and the extension connection; later instances join as peers, so several MCP clients share one Chrome. Each client gets its own tab group, named from the MCP client info. All safety checks run in the extension, so a confused agent can't switch them off. Page content goes back wrapped as untrusted data.
>
> 84 end-to-end checks in CI. MIT. https://github.com/babarqureshi16/browser-bridge

---

## X (Twitter) thread

> 1/ I built Browser Bridge: a free Chrome extension that lets any AI agent (Antigravity, Claude Code, Cursor) use your *real* Chrome, with your sign-ins, safely. 🧵 [GIF]
>
> 2/ Why: Antigravity's browser agent runs in a separate Chrome profile, so it's signed in to nothing. Browser Bridge lets it work in your everyday Chrome instead.
>
> 3/ Several agents at once: each gets its own tab group (Agent · Claude, Agent · Antigravity) and can't touch the others' tabs.
>
> 4/ You stay in control: approve each new site, confirm before Pay/Delete/Publish clicks, banking and password sites always blocked, pause with one hotkey, full activity log.
>
> 5/ Try it in 3 minutes, no agent needed: npx -y browser-bridge-agent demo
>
> 6/ Free and open source (MIT): github.com/babarqureshi16/browser-bridge
> Feedback and stars very welcome ⭐

---

## LinkedIn

> I just open-sourced **Browser Bridge**, a Chrome extension that lets AI agents work in your real browser.
>
> As a freelancer I use AI agents for repetitive browser work: dashboards, listings, CMS updates. The problem: Google Antigravity's browser agent runs in a separate Chrome profile with none of my sign-ins, and each tool has its own approach.
>
> Browser Bridge works with any MCP-compatible agent (Antigravity, Claude Code, Cursor…), runs in your everyday Chrome, and keeps you in control: approval for new sites, confirmation before risky clicks, a pause switch and a full activity log. Several agents can even work at once, each in its own tab group.
>
> It's free and MIT-licensed. If you work with AI agents, I'd love your feedback.
> 👉 https://github.com/babarqureshi16/browser-bridge
>
> #AI #AIAgents #Antigravity #ClaudeCode #MCP #OpenSource #Productivity

---

## Product Hunt (once the store listing is live)

- **Name:** Browser Bridge
- **Tagline** (60 characters max): `Let any AI agent use your real Chrome, safely`
- **Topics:** Chrome Extensions, Developer Tools, Artificial Intelligence, Productivity
- **Description:** Browser Bridge connects Google Antigravity, Claude Code, Cursor and other MCP agents to your everyday Chrome, with your sign-ins. Each agent works in its own tab group; you approve new sites and risky clicks; banking and password sites are always blocked; and you can watch every step. Free and open source.
- **First comment (maker):** the story from the LinkedIn post, plus "Try it without an agent: `npx -y browser-bridge-agent demo`".
- **Gallery:** `docs/images/demo.gif`, then the four screenshots in `docs/images/`.

---

## YouTube or short video (60–90 seconds)

1. **0–10 s:** "Antigravity's browser isn't signed in to anything. Here's how to let it use your real Chrome." Show Antigravity's separate browser at a login page.
2. **10–30 s:** Install: load the extension, paste the MCP config, run `bridge_status`, enter the code.
3. **30–60 s:** Ask Antigravity: "Using my Chrome, open my dashboard and summarise today." Show the orange/blue tab group, the glow, the cursor, the result.
4. **60–75 s:** Safety: the approval window for a new site, and the confirmation before a "Publish" click. Press Ctrl+Shift+Period to pause.
5. **75–90 s:** "Free and open source. Link below. Works with Claude Code and Cursor too, even at the same time."

Title idea: *Let Google Antigravity use your real Chrome (with your logins) – free extension*
