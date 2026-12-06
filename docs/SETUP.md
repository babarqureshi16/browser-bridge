# Set up Browser Bridge

About 5 minutes. You need Chrome and Node.js 20 or newer ([nodejs.org](https://nodejs.org)).

## 1. Install the extension

**From the Chrome Web Store:** open the Browser Bridge listing and click **Add to Chrome**.

**Or from source:** run `pnpm install && pnpm build`, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `packages/extension/dist`.

Pin the blue bridge icon to the toolbar. Its badge shows **!** until you pair.

## 2. Add the server to your agent

The server is the npm package `browser-bridge-agent`. Your agent starts it automatically; there is nothing to run by hand.

### Google Antigravity

In the agent panel open **… > MCP Servers > Manage MCP Servers > View raw config** (or edit `~/.gemini/config/mcp_config.json`) and add:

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

Then restart the server from the MCP Servers panel.

### Claude Code

```powershell
claude mcp add --scope user browser-bridge -- npx -y browser-bridge-agent
```

You can use Claude Code and Antigravity at the same time: they share the one pairing, and each works in its own tab group (**Agent · Claude**, **Agent · Antigravity**).

### Cursor

Add the same `mcpServers` entry as Antigravity to `~/.cursor/mcp.json`.

### Claude Desktop

Add the same `mcpServers` entry to `claude_desktop_config.json` (Settings > Developer > Edit Config), then restart Claude Desktop.

**Windows tip:** if your agent reports it cannot start `npx`, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "browser-bridge-agent"]`.

## 3. Pair (once)

1. Ask your agent: **"Run bridge_status."** It replies with a 6-digit code.
2. Click the Browser Bridge icon, check the port is **17345**, type the code and click **Pair**.
3. The badge turns green **ON** and the popup says **Paired**. Pairing is saved, so you never do this again.

## 4. First use

Ask your agent something like *"Open example.com and summarise it."*

- A tab opens in a blue **Agent** tab group. The agent can only see tabs in this group. To share one of your tabs, drag it into the group.
- The first time it uses a site, a small window asks you: **Allow until Chrome restarts**, **Always allow**, or **Don't allow**.
- Before risky clicks (Pay, Buy, Delete, Submit, Publish…) it asks again.
- While the agent works, Chrome shows a "started debugging this browser" bar. That is expected; it stays while the agent works and disappears 3 minutes after it stops.
- If an approval window opens while you are in another app, the toolbar badge shows **?** and the window flashes on the taskbar. Click **Show it** in the popup to bring it forward.

## Using it from Antigravity

You don't need a special command. Antigravity picks tools from what you ask, so mention the browser in plain words: *"Using my Chrome, open studio.youtube.com and upload C:/Users/me/Videos/clip.mp4"*. Antigravity also has its own built-in browser, so saying "my Chrome" steers it to Browser Bridge.

To make it faster and cheaper, preload the main tools so Antigravity doesn't have to look them up first. Add this inside the server entry in `mcp_config.json`:

```json
"tools": {
  "tab_open": { "eager": true }, "find": { "eager": true }, "read_page": { "eager": true },
  "click": { "eager": true }, "type": { "eager": true }, "get_page_text": { "eager": true }, "upload_file": { "eager": true },
  "batch": { "eager": true }
}
```

While it works you'll see a blue glow around its tab, a label at the bottom saying what it's doing, and a yellow cursor that moves to each click.

## Making it faster

Most of the time in a browser task is the agent thinking between steps (often a minute or more per step), not the browser. Two things help:

- Ask for the whole job in one message, with the details: *"Using my Chrome, upload C:/Videos/clip.mp4 to YouTube as a Short titled 'X', description 'Y', scheduled for Dec 3 at 13:00."*
- The agent can send several steps at once with the `batch` tool; the server's instructions tell it to. Add `"batch": { "eager": true }` to the preloaded tools so it sees it.

## Uploading files

Ask with the full path, for example *"upload C:/Users/me/Videos/clip.mp4"*. The agent clicks the site's upload button and the file is attached without the file picker appearing. To skip the confirmation each time, add the folder in **Settings > File uploads**. Key, credential and browser-profile files are always refused.

## Staying in control

| You want to… | Do this |
| --- | --- |
| Stop the agent right now | Click **Pause agent** in the popup, or press **Ctrl+Shift+Period** |
| See what it did | Popup > **Activity log** |
| Stop always allowing a site | Popup > **Settings** > Always-allowed sites (searchable) |
| Stop being asked about sites or risky clicks | Popup > **Settings** (both default to asking) |
| Disconnect for good | Popup > **Forget pairing** |

Banking, payment, crypto, account and password-manager sites are always blocked, and the agent never types into password or card fields.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Badge stays **OFF** | The server isn't running. Restart it from your agent's MCP settings. |
| "Wrong pairing code" | Ask for `bridge_status` again; the code changes each time the server restarts until you pair. |
| Two agent windows open | Fine: the second shares the first one's Chrome connection automatically. |
| Screenshot briefly switches tabs | Chrome doesn't paint hidden tabs, so the agent's tab is shown for a moment, then your tab comes back. |
| The pause shortcut doesn't work | Another app or extension uses it. Set a new one at `chrome://extensions/shortcuts`. |
