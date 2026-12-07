import { LINKS } from "./links.js";
import { getPrefs, setPrefs } from "./prefs.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const savedEl = $("saved");
let savedTimer: ReturnType<typeof setTimeout> | undefined;

function saved(): void {
  savedEl.textContent = "Saved";
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => (savedEl.textContent = ""), 1500);
}

async function load(): Promise<void> {
  const p = await getPrefs();
  (document.querySelector(`input[name=siteMode][value=${p.siteMode}]`) as HTMLInputElement).checked = true;
  (document.querySelector(`input[name=confirmRisky][value=${p.confirmRisky ? "yes" : "no"}]`) as HTMLInputElement).checked = true;
  $<HTMLInputElement>("showActivity").checked = p.showActivity;
  $<HTMLInputElement>("followAgent").checked = p.followAgent;
  $<HTMLInputElement>("showSupportCard").checked = p.showSupportCard;
  $<HTMLTextAreaElement>("uploadFolders").value = p.uploadFolders.join("\n");
}

for (const input of document.querySelectorAll<HTMLInputElement>("input[name=siteMode]")) {
  input.addEventListener("change", async () => {
    await setPrefs({ siteMode: input.value as "ask" | "all" });
    saved();
  });
}
for (const input of document.querySelectorAll<HTMLInputElement>("input[name=confirmRisky]")) {
  input.addEventListener("change", async () => {
    await setPrefs({ confirmRisky: input.value === "yes" });
    saved();
  });
}
for (const [id, url] of [
  ["about-github", LINKS.github],
  ["about-support", LINKS.support],
  ["about-pro", LINKS.proWaitlist],
] as const) {
  if (!url) continue;
  const a = $<HTMLAnchorElement>(id);
  a.hidden = false;
  a.addEventListener("click", (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url });
  });
}

for (const id of ["showActivity", "followAgent", "showSupportCard"] as const) {
  $<HTMLInputElement>(id).addEventListener("change", async (e) => {
    await setPrefs({ [id]: (e.target as HTMLInputElement).checked });
    saved();
  });
}
$<HTMLTextAreaElement>("uploadFolders").addEventListener("change", async (e) => {
  const folders = (e.target as HTMLTextAreaElement).value
    .split("\n")
    .map((l) => l.trim().replace(/^"(.*)"$/, "$1"))
    .filter(Boolean);
  await setPrefs({ uploadFolders: folders });
  saved();
});

// --- always-allowed sites: searchable, so a list of hundreds stays usable ---

const sitesEl = $<HTMLUListElement>("sites");
const searchEl = $<HTMLInputElement>("site-search");

async function allowedSites(): Promise<Record<string, string>> {
  const { allowedSites = {} } = (await chrome.storage.local.get("allowedSites")) as { allowedSites?: Record<string, string> };
  return allowedSites;
}

async function renderSites(): Promise<void> {
  const all = await allowedSites();
  const q = searchEl.value.trim().toLowerCase();
  const hosts = Object.keys(all).sort();
  const shown = hosts.filter((h) => h.includes(q));
  $("site-count").textContent = hosts.length ? `(${hosts.length})` : "";
  $("no-sites").hidden = shown.length > 0;
  $("no-sites").textContent = hosts.length ? "No sites match." : "No sites yet.";
  sitesEl.hidden = shown.length === 0;
  sitesEl.replaceChildren(
    ...shown.map((host) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = host;
      const when = document.createElement("small");
      const date = new Date(all[host] ?? "");
      if (!Number.isNaN(date.getTime())) when.textContent = `since ${date.toLocaleDateString()}`;
      name.append(when);
      const remove = document.createElement("button");
      remove.className = "link";
      remove.textContent = "Remove";
      remove.addEventListener("click", async () => {
        const current = await allowedSites();
        delete current[host];
        await chrome.storage.local.set({ allowedSites: current });
      });
      li.append(name, remove);
      return li;
    }),
  );
}

searchEl.addEventListener("input", () => void renderSites());
$("clear-sites").addEventListener("click", async () => {
  const count = Object.keys(await allowedSites()).length;
  if (count && confirm(`Remove all ${count} always-allowed sites? The agent will ask again next time.`)) {
    await chrome.storage.local.set({ allowedSites: {} });
  }
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.allowedSites) void renderSites();
});

void load();
void renderSites();
