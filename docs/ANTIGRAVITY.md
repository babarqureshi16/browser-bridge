# Browser Bridge for Google Antigravity

**Let Antigravity work in your everyday Chrome, with the accounts you're already signed in to.**

## The problem

Antigravity's built-in browser agent runs in a [separate Chrome profile](https://antigravity.google/docs/ide/separate-chrome-profile). That keeps it isolated, but it also means it shares none of your cookies or sign-ins: Seller Central, your CMS, client dashboards, Google accounts, internal tools… you have to log in to each one again inside the agent's browser, and some sites ask for verification codes every time.

## What Browser Bridge changes

| | Antigravity's built-in browser | With Browser Bridge |
| --- | --- | --- |
| Browser | A separate Chrome profile | Your everyday Chrome profile |
| Sign-ins | Log in again inside the agent's profile | Uses the accounts you're already signed in to |
| Which tabs the agent sees | Its own browser | Only its own **Agent · Antigravity** tab group, never your other tabs |
| New sites | | You approve each site the first time (or allow all) |
| Risky clicks (Pay, Delete, Publish…) | | You're asked first |
| Banking and password sites | | Always blocked |
| What it did | | An activity log, plus a glow and cursor while it works |
| Other agents | | Claude Code, Cursor and others can use the same Chrome at once, each in its own tab group |

Use both: Antigravity's own browser for testing your app on localhost, and Browser Bridge when the agent needs your real, signed-in accounts.

## Set up (about 5 minutes)

1. **Install the extension** from the Chrome Web Store (link coming soon), or download the zip from the [latest release](https://github.com/babarqureshi16/browser-bridge/releases/latest) and load it with **Load unpacked** in `chrome://extensions` (Developer mode on).

2. **Add the server to Antigravity.** In the agent panel open **… > MCP Servers > Manage MCP Servers > View raw config** (or edit `~/.gemini/config/mcp_config.json`) and add:

   ```json
   {
     "mcpServers": {
       "browser-bridge": {
         "command": "npx",
         "args": ["-y", "browser-bridge-agent"],
         "tools": {
           "tab_open": { "eager": true },
           "find": { "eager": true },
           "read_page": { "eager": true },
           "click": { "eager": true },
           "type": { "eager": true },
           "get_page_text": { "eager": true },
           "upload_file": { "eager": true },
           "batch": { "eager": true }
         }
       }
     }
   }
   ```

   The `eager` list preloads the tools you'll use most, so Antigravity doesn't have to look each one up first. That saves a step and tokens on every new tool.

   On Windows, if Antigravity can't start `npx`, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "browser-bridge-agent"]`.

3. **Restart the server** from the MCP Servers panel.

4. **Pair once.** Ask Antigravity: *"Run bridge_status."* Type the 6-digit code it gives you into the Browser Bridge popup. The pairing is saved.

## Asking Antigravity to use it

Antigravity has its own browser too, so say which one you mean: **"using my Chrome"**.

- *"Using my Chrome, open Seller Central and list today's unshipped orders."*
- *"Using my Chrome, open our WordPress admin and draft a post titled … with this text: …"*
- *"Using my Chrome, upload C:/Videos/clip.mp4 to YouTube Studio as a draft titled …"*
- *"Using my Chrome, check the analytics dashboard and summarise last week."*

Give the whole job in one message. Antigravity thinks for a while between steps, and with the full picture it can send several actions at once with the `batch` tool.

## Tips

- **Speed:** most of the time in a browser task is the agent thinking between steps. One detailed request beats several small ones.
- **Watch it:** keep **Follow the agent** on in Settings to see its tab, or turn it off to keep working in other tabs.
- **Stay in control:** **Ctrl+Shift+Period** pauses everything. The popup's **Activity log** shows each step.
- **Several Antigravity windows** share the one connection automatically.
- **Respect each site's terms.** Many sites limit automated use; for high-volume work (for example Amazon or YouTube publishing), their official APIs are the safer route.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Antigravity uses its own browser instead | Say "using my Chrome" or "with Browser Bridge" |
| "NOT_CONNECTED" | Click the extension icon; if it says Not paired, ask for `bridge_status` and enter the code |
| Badge stays OFF | Restart the server in Antigravity's MCP Servers panel |
| An approval window didn't appear | Check the toolbar badge: **?** means one is waiting; click **Show it** in the popup |

More: [README](../README.md) · [Full setup guide](SETUP.md) · [Report an issue](https://github.com/babarqureshi16/browser-bridge/issues)
