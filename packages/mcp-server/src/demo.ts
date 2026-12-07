// `browser-bridge-agent demo [url]`: shows the extension working without any AI agent.
// It pairs, then acts like an agent: opens a page, reads it, and clicks a link, explaining
// each step in the terminal. Made for Chrome Web Store reviewers and first-time users.
import { Bridge, BridgeError } from "./bridge.js";

const AGENT = "Demo";
const say = (line = "") => process.stdout.write(`${line}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runDemo(bridge: Bridge, url: string, version: string): Promise<number> {
  say(`Browser Bridge ${version}: demo`);
  say("This acts like an AI agent so you can see the extension work. Nothing outside the demo tab is touched.");
  say();

  try {
    let status = await bridge.status();
    let explained = false;
    const deadline = Date.now() + 10 * 60_000;
    while (!status.connected) {
      if (status.error) {
        say(`Error: ${status.error}`);
        return 1;
      }
      if (!explained && status.pairingCode) {
        say("Connect the extension:");
        say("  1. Click the Browser Bridge icon in Chrome's toolbar (pin it from the puzzle-piece menu).");
        say(`  2. Check the port is ${status.port} and enter this pairing code: ${status.pairingCode}`);
        say("  3. Click Pair.");
        say();
        say("Waiting for the extension... (already paired before? it connects by itself)");
        explained = true;
      }
      if (Date.now() > deadline) {
        say("Gave up waiting for the extension after 10 minutes.");
        return 1;
      }
      await sleep(1_000);
      status = await bridge.status();
    }
    say("✓ Connected to the extension.");
    say();

    say(`Step 1: opening ${url} in a new tab group called "Agent · ${AGENT}".`);
    say('        If Chrome asks whether to allow the site, click "Allow until Chrome restarts".');
    const tab = await bridge.call("tab_open", { url, active: true }, AGENT);
    say(`✓ Opened "${tab.title}".`);
    say();

    say("Step 2: reading the page.");
    const text = await bridge.call("get_page_text", { tabId: tab.tabId, maxChars: 2_000 }, AGENT);
    const preview = text.text.replace(/\s+/g, " ").trim().slice(0, 140);
    say(`✓ Read ${text.totalChars} characters. It starts: "${preview}${text.totalChars > 140 ? "…" : ""}"`);
    const page = await bridge.call("read_page", { tabId: tab.tabId }, AGENT);
    say(`✓ Found ${page.elementCount} buttons, links and fields.`);
    say();

    const linkLine = page.tree.split("\n").find((l) => /^\s*link /.test(l));
    const ref = linkLine ? /\[(ref_\d+)\]/.exec(linkLine)?.[1] : undefined;
    if (linkLine && ref) {
      const label = linkLine.trim().replace(/ \[ref_\d+\].*$/, "");
      say(`Step 3: clicking ${label}. Watch the yellow cursor and the label at the bottom of the page.`);
      say("        If it leads to a new site, Chrome may ask again.");
      const click = await bridge.call("click", { tabId: tab.tabId, ref }, AGENT);
      say(`✓ Clicked. Now on "${click.title}".`);
      say();
    }

    say("Demo finished.");
    say("  • Popup > Activity log lists every step above.");
    say("  • Popup > Settings shows the safety options.");
    say("  • Press Ctrl+Shift+Period (or Pause agent in the popup) to stop an agent at any time.");
    say();
    say("To connect a real AI agent, add browser-bridge-agent to its MCP settings: see the README.");
    return 0;
  } catch (err) {
    if (err instanceof BridgeError) {
      const hint =
        err.code === "USER_DENIED"
          ? " (you chose Don't allow, so the demo stopped, which is exactly what an agent would do)"
          : err.code === "NO_ANSWER"
            ? " (the approval window wasn't answered in time; run the demo again and watch for it)"
            : "";
      say(`Stopped: ${err.code}: ${err.message}${hint}`);
    } else {
      say(`Stopped: ${err instanceof Error ? err.message : String(err)}`);
    }
    return 1;
  }
}
