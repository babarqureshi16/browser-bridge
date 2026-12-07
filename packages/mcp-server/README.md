# browser-bridge-agent

An MCP server that lets your AI agent read and control tabs in your **real Chrome**, with your sign-ins, through the **Browser Bridge** Chrome extension. Works with Google Antigravity, Claude Code, Cursor and any other MCP client that runs stdio servers.

The agent only sees tabs in a blue **"Agent"** tab group. It asks before using a new site, asks before risky clicks (pay, delete, submit…), never touches banking or password sites, and can be paused instantly with **Ctrl+Shift+Period**.

## Quick start

1. Install the **Browser Bridge** extension in Chrome.
2. Add the server to your MCP client:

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

   On Windows, if your client cannot start `npx`, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "browser-bridge-agent"]`.

3. Ask your agent to run **bridge_status**. Enter the 6-digit code it shows in the extension popup. Pairing is saved.

## Try it without an agent

```
npx -y browser-bridge-agent demo
```

It prints a pairing code, then plays the agent's part: it opens a page, reads it and clicks a link, explaining each step.

## Tools

`bridge_status`, `tabs_list`, `tab_open`, `tab_close`, `navigate`, `get_page_text`, `read_page`, `find`, `click`, `type`, `press_key`, `form_input`, `screenshot`, `console_logs`, `network_requests`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `BRIDGE_PORT` | `17345` | Local WebSocket port; set the same port in the extension popup |
| `BRIDGE_EXTENSION_ID` | any | Only accept this extension id |
| `BRIDGE_TIMEOUT_MS` | `120000` | Per-request timeout (long enough for approval prompts) |
| `BRIDGE_HOME` | `~/.browser-bridge` | Where the pairing token is stored |

The server listens on `127.0.0.1` only and accepts connections only from Chrome extensions that have paired with a one-time code.

MIT licensed.
