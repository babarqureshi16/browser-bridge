interface AuditEntry {
  time: string;
  agent?: string;
  tool: string;
  site?: string;
  detail: string;
  outcome: string;
}

const rows = document.getElementById("rows")!;

function cell(text: string, className = ""): HTMLTableCellElement {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

async function render(): Promise<void> {
  const { auditLog = [] } = (await chrome.storage.local.get("auditLog")) as { auditLog?: AuditEntry[] };
  rows.replaceChildren(
    ...[...auditLog].reverse().map((e) => {
      const tr = document.createElement("tr");
      tr.append(
        cell(new Date(e.time).toLocaleString(), "time"),
        cell(e.agent ?? ""),
        cell(e.tool),
        cell(e.site ?? ""),
        cell(e.detail, "detail"),
        cell(e.outcome === "ok" ? "ok" : e.outcome, e.outcome === "ok" ? "ok" : "err"),
      );
      return tr;
    }),
  );
  if (auditLog.length === 0) {
    const tr = document.createElement("tr");
    const td = cell("No activity yet.");
    td.colSpan = 6;
    tr.append(td);
    rows.append(tr);
  }
}

document.getElementById("export")!.addEventListener("click", async () => {
  const { auditLog = [] } = await chrome.storage.local.get("auditLog");
  const url = URL.createObjectURL(new Blob([JSON.stringify(auditLog, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `browser-bridge-log-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("clear")!.addEventListener("click", async () => {
  if (!confirm("Clear the activity log?")) return;
  await chrome.storage.local.set({ auditLog: [] });
  await render();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.auditLog) void render();
});
void render();
