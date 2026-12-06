// The approval window. Everything shown comes from the query string and is set
// with textContent, so page-supplied words (a button label) can never inject markup.
const params = new URLSearchParams(location.search);
const id = params.get("id") ?? "";
const kind = params.get("kind");
const host = params.get("host") ?? "";
const detail = params.get("detail") ?? "";
const agent = params.get("agent") || "The agent";

const byId = (x: string) => document.getElementById(x)!;
const what = byId("what");

function line(text: string, bold = false): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  if (bold) span.className = "host";
  return span;
}

if (kind === "site") {
  byId("title").textContent = "Let the agent use this site?";
  what.append(line(agent, true), line(" wants to read and control pages on "), line(host, true), line("."));
  byId("site-buttons").hidden = false;
} else {
  byId("title").textContent = "Allow this action?";
  what.append(line("On "), line(host, true), line(", "), line(agent, true), line(` wants to ${detail}.`));
  byId("action-buttons").hidden = false;
}

async function answer(decision: string): Promise<void> {
  await chrome.runtime.sendMessage({ type: "approval", id, decision });
  window.close();
}

byId("allow-session").addEventListener("click", () => void answer("session"));
byId("allow-always").addEventListener("click", () => void answer("always"));
byId("deny-site").addEventListener("click", () => void answer("deny"));
byId("allow-once").addEventListener("click", () => void answer("once"));
byId("deny-action").addEventListener("click", () => void answer("deny"));
