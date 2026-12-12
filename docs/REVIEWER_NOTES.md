# Notes for Chrome Web Store reviewers

Paste the text below into the dashboard's field for reviewer notes or test instructions when submitting. It's plain text on purpose (no formatting), and about 2,100 characters; if the field is shorter, use the short version at the end.

---

## For the dashboard's Test instructions field (500 characters max)

The dashboard's **Access > Test instructions > Additional instructions** box takes at most 500 characters. Paste this (467 characters):

```
TEST (3 min, no AI account needed): install Node.js 20+ and this extension. In a terminal run: npx -y browser-bridge-agent demo
Enter the 6-digit code it prints in the extension popup (port 17345) and click Pair. The demo acts as an AI agent: it opens example.com in an "Agent · Demo" tab group (click Allow in the Browser Bridge window), reads the page and clicks a link. Then see popup > Activity log and Settings. Source: github.com/babarqureshi16/browser-bridge
```

## Full version

```
HOW TO TEST BROWSER BRIDGE (about 3 minutes)

Browser Bridge lets an AI agent that runs on the user's own computer (Google Antigravity, Claude Code, Cursor or any MCP client) control tabs in the user's Chrome. The extension does nothing until such an agent connects through a small local program, so we added a demo mode that plays the agent's part. No AI account is needed.

1. Install Node.js 20 or newer from https://nodejs.org (it includes npx).
2. Install this extension and pin its icon from the puzzle-piece menu.
3. In a terminal (Command Prompt, PowerShell or Terminal), run:
   npx -y browser-bridge-agent demo
4. The terminal prints a 6-digit pairing code. Click the extension icon, keep the port at 17345, enter the code and click Pair.
5. The demo then acts like an agent:
   - it opens https://example.com in a new tab group named "Agent · Demo";
   - Chrome shows a small Browser Bridge window asking to allow the site: click "Allow until Chrome restarts";
   - it reads the page text and the list of links and buttons;
   - it clicks the "More information" link (you will see a blue glow, a label at the bottom saying what it does, and a yellow cursor; Chrome's "started debugging" bar appears because clicks are sent as real input through chrome.debugger);
   - each step is explained in the terminal.

Things to look at afterwards:
- Popup > Activity log: every step, with time, site and result.
- Popup > Settings: site approval, confirmation before risky clicks (Pay, Delete, Publish...), upload folders.
- Ctrl+Shift+Period, or Pause agent in the popup, stops everything at once.
- Banking, payment and password-manager sites are always refused.

Why the permissions are needed:
- debugger: real mouse and keyboard input, screenshots, console and network logs, and attaching files the user approved, only in the agent's own tabs; released after 3 minutes idle.
- Access to all sites: the agent may work on any site the user asks for, so sites can't be listed in advance. Each new site still needs the user's approval in the extension.

The extension only connects to 127.0.0.1 after pairing. It downloads and runs no remote code, and has no servers, analytics or ads. Source code: https://github.com/babarqureshi16/browser-bridge
```

---

## Short version (about 900 characters)

```
TEST: install Node.js 20+ (nodejs.org). Install the extension and pin it. In a terminal run: npx -y browser-bridge-agent demo
Enter the 6-digit code it prints into the extension popup (port 17345) and click Pair. The demo plays the part of an AI agent: it opens example.com in an "Agent · Demo" tab group (allow the site in the Browser Bridge window), reads the page and clicks a link, with a visible cursor and label. Each step is explained in the terminal. Then see Popup > Activity log and Popup > Settings.
debugger is used for real input, screenshots and console/network logs in the agent's own tabs only. All-sites access is needed because the agent may work on any site the user asks for; each new site still requires the user's approval. Only connects to 127.0.0.1 after pairing; no remote code, servers, analytics or ads. Source: https://github.com/babarqureshi16/browser-bridge
```

---

## Before submitting, check

- [ ] `browser-bridge-agent` is published on npm (the demo command needs it). Test it on a clean machine or folder: `npx -y browser-bridge-agent demo`.
- [ ] The GitHub repository is public, so the source link works.
- [ ] The privacy policy URL loads: https://babarqureshi16.github.io/browser-bridge/privacy.html
