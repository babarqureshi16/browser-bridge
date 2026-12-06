import { RISKY_ACTION_WORDS } from "@bb/protocol";

// Injected into agent tabs (isolated world) on demand. Idempotent: the API is
// created once per document and kept on globalThis, so refs survive between calls
// until the page navigates.

type Failure = { bbError: { code: string; message: string } };
type Entry = { depth: number; el: Element; role?: string; name?: string; states?: string[]; text?: string };

const fail = (code: string, message: string): Failure => ({ bbError: { code, message } });

const INTERACTIVE = new Set([
  "button", "link", "checkbox", "radio", "textbox", "searchbox", "combobox", "listbox", "option",
  "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "switch", "slider", "spinbutton", "treeitem", "clickable",
]);
const STRUCTURE = new Set([
  "heading", "img", "navigation", "main", "banner", "contentinfo", "form", "dialog", "alertdialog", "alert",
  "list", "listitem", "table", "row", "cell", "columnheader", "region", "search", "complementary", "iframe",
]);
/** Roles whose name already contains their descendants' text. */
const NAME_FROM_CONTENT = new Set([...INTERACTIVE, "heading", "img"]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "svg", "SVG"]);
const MAX_ENTRIES = 5000;

function clean(s: string | null | undefined, max = 100): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim().replace(/"/g, "'");
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function isSecret(el: Element | null): boolean {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.type === "password") return true;
  const ac = (el.getAttribute("autocomplete") ?? "").toLowerCase();
  return /cc-number|cc-csc|current-password|new-password|one-time-code/.test(ac);
}

function implicitRole(el: Element, style: CSSStyleDeclaration): string | undefined {
  const tag = el.tagName.toLowerCase();
  switch (tag) {
    case "a":
      return el.hasAttribute("href") ? "link" : undefined;
    case "button":
    case "summary":
      return "button";
    case "select": {
      const s = el as HTMLSelectElement;
      return s.multiple || s.size > 1 ? "listbox" : "combobox";
    }
    case "textarea":
      return "textbox";
    case "input": {
      const t = (el as HTMLInputElement).type;
      if (t === "hidden") return undefined;
      const map: Record<string, string> = {
        checkbox: "checkbox", radio: "radio", button: "button", submit: "button", reset: "button",
        image: "button", file: "button", range: "slider", number: "spinbutton", search: "searchbox",
      };
      return map[t] ?? "textbox";
    }
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
      return "heading";
    case "img":
      return el.getAttribute("alt") ? "img" : undefined;
    case "nav": return "navigation";
    case "main": return "main";
    case "header": return "banner";
    case "footer": return "contentinfo";
    case "form": return "form";
    case "dialog": return "dialog";
    case "ul": case "ol": return "list";
    case "li": return "listitem";
    case "table": return "table";
    case "tr": return "row";
    case "td": return "cell";
    case "th": return "columnheader";
    case "option": return "option";
    case "aside": return "complementary";
    case "iframe": return "iframe";
  }
  if ((el as HTMLElement).isContentEditable && el.hasAttribute("contenteditable")) return "textbox";
  const tabindex = el.getAttribute("tabindex");
  if (tabindex !== null && Number(tabindex) >= 0) return "clickable";
  if (style.cursor === "pointer") {
    const parent = el.parentElement;
    if (!parent || getComputedStyle(parent).cursor !== "pointer") return "clickable";
  }
  return undefined;
}

function roleOf(el: Element, style: CSSStyleDeclaration): string | undefined {
  const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
  if (explicit && explicit !== "presentation" && explicit !== "none" && explicit !== "generic") return explicit;
  return implicitRole(el, style);
}

function nameOf(el: Element, role: string): string {
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = clean(by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? "").join(" "));
    if (t) return t;
  }
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return aria;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const label = clean(Array.from(el.labels ?? []).map((l) => l.innerText).join(" "));
    if (label) return label;
    if (el instanceof HTMLInputElement && ["button", "submit", "reset"].includes(el.type)) return clean(el.value || el.type);
    return clean(el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name"));
  }
  if (el instanceof HTMLImageElement) return clean(el.alt);
  if (role === "iframe") return clean(el.getAttribute("title") || el.getAttribute("src"), 80);
  if (!NAME_FROM_CONTENT.has(role)) return clean(el.getAttribute("title"));
  return clean((el as HTMLElement).innerText ?? el.textContent) || clean(el.getAttribute("title"));
}

function statesOf(el: Element, role: string): string[] {
  const s: string[] = [];
  if (role === "heading") s.push(`level=${/^H(\d)$/.exec(el.tagName)?.[1] ?? el.getAttribute("aria-level") ?? "?"}`);
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
    s.push(el.checked ? "checked" : "unchecked");
  } else {
    const ac = el.getAttribute("aria-checked");
    if (ac) s.push(ac === "true" ? "checked" : "unchecked");
  }
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") s.push("disabled");
  const expanded = el.getAttribute("aria-expanded");
  if (expanded) s.push(expanded === "true" ? "expanded" : "collapsed");
  if (el.getAttribute("aria-selected") === "true") s.push("selected");
  if ((el as HTMLInputElement).required) s.push("required");
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (!["checkbox", "radio", "button", "submit", "reset", "image"].includes(el.type)) {
      s.push(`value="${isSecret(el) ? (el.value ? "•••" : "") : clean(el.value, 60)}"`);
    }
  } else if (el instanceof HTMLSelectElement) {
    s.push(`value="${clean(el.selectedOptions[0]?.text, 60)}"`);
  } else if ((el as HTMLElement).isContentEditable && role === "textbox") {
    s.push(`value="${clean((el as HTMLElement).innerText, 60)}"`);
  }
  if (el instanceof HTMLAnchorElement && el.getAttribute("href")) s.push(`href=${clean(el.getAttribute("href"), 80)}`);
  return s;
}

function isRendered(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function collect(filter: "all" | "interactive"): Entry[] {
  const entries: Entry[] = [];

  const visitChildren = (parent: Node, depth: number, covered: boolean, visible: boolean) => {
    const kids: Node[] = [];
    if (parent instanceof Element && parent.shadowRoot) kids.push(...parent.shadowRoot.childNodes);
    kids.push(...parent.childNodes);
    for (const node of kids) {
      if (entries.length >= MAX_ENTRIES) return;
      if (node.nodeType === Node.TEXT_NODE) {
        if (filter === "all" && !covered && visible && parent instanceof Element) {
          const text = clean(node.textContent, 200);
          if (text) entries.push({ depth, el: parent, text });
        }
      } else if (node instanceof Element) {
        visit(node, depth, covered);
      }
    }
  };

  const visit = (el: Element, depth: number, covered: boolean) => {
    if (SKIP_TAGS.has(el.tagName)) return;
    const style = getComputedStyle(el);
    if (style.display === "none" || el.getAttribute("aria-hidden") === "true") return;
    const visible = style.visibility !== "hidden";
    const role = roleOf(el, style);
    let childDepth = depth;
    let childCovered = covered;
    if (role && visible && isRendered(el)) {
      const interactive = INTERACTIVE.has(role);
      if (interactive || (filter === "all" && !covered && STRUCTURE.has(role))) {
        entries.push({ depth, el, role, name: nameOf(el, role), states: statesOf(el, role) });
        childDepth = depth + 1;
        if (NAME_FROM_CONTENT.has(role)) childCovered = true;
      }
    }
    if (el.tagName === "IFRAME") return;
    visitChildren(el, childDepth, childCovered, visible);
  };

  if (document.body) visit(document.body, 0, false);
  return entries;
}

interface Store {
  next: number;
  byRef: Map<string, WeakRef<Element>>;
  byEl: WeakMap<Element, string>;
}

// --- activity overlay --------------------------------------------------------
// Built with DOM calls only (no innerHTML) so pages with Trusted Types, such as
// YouTube, accept it. It lives in a closed shadow root, is aria-hidden and ignores
// the mouse, so it never shows up in read_page, page text or click targeting.

interface Overlay {
  host: HTMLElement;
  root: ShadowRoot;
  label: HTMLElement;
  cursor: SVGSVGElement;
  timer?: ReturnType<typeof setTimeout>;
}
let overlay: Overlay | undefined;
const OVERLAY_IDLE_MS = 3 * 60_000;

const OVERLAY_CSS = `
  .glow { position: fixed; inset: 0; border: 3px solid rgba(76,141,246,.9); box-shadow: inset 0 0 28px rgba(76,141,246,.5); animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { box-shadow: inset 0 0 46px rgba(76,141,246,.8); } }
  .label { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); background: #1a4fd6; color: #fff;
    font: 600 13px system-ui, sans-serif; padding: 7px 14px; border-radius: 999px; box-shadow: 0 6px 18px rgba(0,0,0,.25);
    white-space: nowrap; max-width: 80vw; overflow: hidden; text-overflow: ellipsis; }
  .cursor { position: fixed; left: 0; top: 0; width: 26px; height: 26px; transition: transform .35s cubic-bezier(.3,.7,.4,1); filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
  .ripple { position: fixed; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; border: 3px solid #ffd54a; animation: rip .5s ease-out forwards; }
  @keyframes rip { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }
`;

function ensureOverlay(): Overlay {
  if (overlay?.host.isConnected) return overlay;
  const host = document.createElement("div");
  host.id = "__bb_overlay";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = OVERLAY_CSS;
  const glow = document.createElement("div");
  glow.className = "glow";
  const label = document.createElement("div");
  label.className = "label";
  const NS = "http://www.w3.org/2000/svg";
  const cursor = document.createElementNS(NS, "svg");
  cursor.setAttribute("class", "cursor");
  cursor.setAttribute("viewBox", "0 0 24 24");
  cursor.style.display = "none";
  const arrow = document.createElementNS(NS, "path");
  arrow.setAttribute("d", "M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.4 L18 13.4 Z");
  arrow.setAttribute("fill", "#ffd54a");
  arrow.setAttribute("stroke", "#1a3fa8");
  arrow.setAttribute("stroke-width", "1.6");
  arrow.setAttribute("stroke-linejoin", "round");
  cursor.append(arrow);
  root.append(style, glow, label, cursor);
  document.documentElement.append(host);
  overlay = { host, root, label, cursor };
  return overlay;
}

function removeOverlay(): void {
  if (overlay) clearTimeout(overlay.timer);
  overlay?.host.remove();
  overlay = undefined;
}

function createApi() {
  const store: Store = { next: 1, byRef: new Map(), byEl: new WeakMap() };

  const refFor = (el: Element): string => {
    let ref = store.byEl.get(el);
    if (!ref) {
      ref = `ref_${store.next++}`;
      store.byEl.set(el, ref);
      store.byRef.set(ref, new WeakRef(el));
    }
    return ref;
  };

  const resolve = (ref: string): Element | Failure => {
    const el = store.byRef.get(ref)?.deref();
    if (!el || !el.isConnected) {
      return fail("REF_NOT_FOUND", `${ref} is not on the page any more (the page changed or navigated). Call read_page or find again.`);
    }
    return el;
  };

  const format = (e: Entry): string => {
    const pad = "  ".repeat(e.depth);
    if (e.text !== undefined) return `${pad}text "${e.text}"`;
    const name = e.name ? ` "${e.name}"` : "";
    const states = e.states?.length ? ` ${e.states.join(" ")}` : "";
    return `${pad}${e.role}${name} [${refFor(e.el)}]${states}`;
  };

  const describe = (el: Element): string => {
    const style = getComputedStyle(el);
    const role = roleOf(el, style) ?? el.tagName.toLowerCase();
    const name = nameOf(el, NAME_FROM_CONTENT.has(role) ? role : "clickable");
    return name ? `${role} "${name}"` : role;
  };

  const page = () => ({ title: document.title, url: location.href });

  /** The words a user would read on the control this element belongs to. */
  const controlWords = (el: Element): string => {
    const control = el.closest("button, a, input, select, summary, [role='button'], [role='link'], [role='menuitem'], [role='tab']") ?? el;
    const parts = [describe(control), control.getAttribute("title") ?? "", control.getAttribute("aria-label") ?? ""];
    if (control instanceof HTMLInputElement) parts.push(control.value);
    return parts.join(" ");
  };
  const isRisky = (el: Element) => RISKY_ACTION_WORDS.test(controlWords(el));

  const editable = (el: Element): boolean =>
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "reset", "image", "file", "hidden", "range", "color"].includes(el.type)) ||
    (el as HTMLElement).isContentEditable;

  const valueOf = (el: Element): string =>
    isSecret(el)
      ? "•••"
      : el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.value
        : el instanceof HTMLSelectElement
          ? (el.selectedOptions[0]?.text ?? "")
          : ((el as HTMLElement).innerText ?? "");

  return {
    readPage(filter: "all" | "interactive", maxChars: number) {
      const entries = collect(filter);
      const lines: string[] = [];
      let size = 0;
      let truncated = entries.length >= MAX_ENTRIES;
      for (const e of entries) {
        const line = format(e);
        if (size + line.length + 1 > maxChars) {
          truncated = true;
          break;
        }
        lines.push(line);
        size += line.length + 1;
      }
      return { ...page(), tree: lines.join("\n"), truncated, elementCount: lines.length };
    },

    find(query: string) {
      const q = query.toLowerCase();
      const matches = collect("all").filter((e) => {
        const hay = e.text ?? `${e.role} ${e.name} ${e.states?.join(" ")}`;
        return hay.toLowerCase().includes(q);
      });
      // Text matches point at their parent element so they can be clicked.
      const lines = matches.slice(0, 20).map((e) => {
        const line = format({ ...e, depth: 0 });
        return e.text !== undefined ? `${line} in ${describe(e.el)} [${refFor(e.el)}]` : line;
      });
      return { ...page(), matches: lines, total: matches.length };
    },

    clickTarget(ref: string) {
      const el = resolve(ref);
      if ("bbError" in el) return el;
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return fail("NOT_EDITABLE", `${describe(el)} is not visible, so it cannot be clicked.`);
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const covered = hit && hit !== el && !el.contains(hit) && !hit.contains(el) ? describe(hit) : null;
      // Judge both the element asked for and whatever will actually receive the click.
      return { x, y, desc: describe(el), covered, risky: isRisky(el) || (!!hit && isRisky(hit)) };
    },

    describeAt(x: number, y: number) {
      const hit = document.elementFromPoint(x, y);
      return hit ? { desc: describe(hit), risky: isRisky(hit) } : { desc: "nothing (outside the page)", risky: false };
    },

    /** Pressing Enter in a form field submits the form; that is risky when its submit button is. */
    enterRisk(): string | null {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const form = (el as HTMLInputElement).form ?? el.closest("form");
      if (!form) return null;
      const submitters = Array.from(form.querySelectorAll("button, input[type='submit'], input[type='image']")).filter(
        (b) => !(b instanceof HTMLButtonElement) || b.type === "submit",
      );
      const risky = submitters.find((b) => isRisky(b));
      return risky ? `press Enter in ${describe(el)}, which submits the form (${describe(risky)})` : null;
    },

    domClick(ref: string) {
      const el = resolve(ref);
      if ("bbError" in el) return el;
      (el as HTMLElement).click();
      return true;
    },

    focusForTyping(ref: string | null, clear: boolean) {
      let el: Element | null;
      if (ref) {
        const found = resolve(ref);
        if ("bbError" in found) return found;
        el = found;
      } else {
        el = document.activeElement;
        if (!el || el === document.body) return fail("NOT_EDITABLE", "No field has focus. Pass the ref of the field to type into.");
      }
      if (isSecret(el)) return fail("SECRET_FIELD", "Typing into password, card-number or one-time-code fields is not allowed. Ask the user to fill it in.");
      if (!editable(el)) return fail("NOT_EDITABLE", `${describe(el)} is not a text field.`);
      const h = el as HTMLElement;
      h.scrollIntoView({ block: "center", behavior: "instant" });
      h.focus();
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (clear) el.select();
        else {
          try {
            el.setSelectionRange(el.value.length, el.value.length);
          } catch {
            // some input types (email, number) don't support selection ranges
          }
        }
      } else {
        const range = document.createRange();
        range.selectNodeContents(el);
        if (!clear) range.collapse(false);
        const sel = getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      return { desc: describe(el) };
    },

    /** Checks a field can be typed into and returns where to click it (scrolled into view). */
    typeTarget(ref: string) {
      const el = resolve(ref);
      if ("bbError" in el) return el;
      if (isSecret(el)) return fail("SECRET_FIELD", "Typing into password, card-number or one-time-code fields is not allowed. Ask the user to fill it in.");
      if (!editable(el)) return fail("NOT_EDITABLE", `${describe(el)} is not a text field.`);
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return { desc: describe(el), x: null, y: null };
      // Click near the end of the text, where a person would click to add to it.
      return { desc: describe(el), x: r.left + Math.min(r.width - 6, Math.max(r.width / 2, r.width - 24)), y: r.top + r.height / 2 };
    },

    /** The focused field's value, plus any complaint the page shows about it (e.g. a wrong date format). */
    focusedValue() {
      const el = document.activeElement;
      if (!el || el === document.body) return { desc: "page", value: undefined, problem: undefined };
      const problems: string[] = [];
      if ((el as HTMLInputElement).validationMessage) problems.push((el as HTMLInputElement).validationMessage);
      for (const attr of ["aria-errormessage", "aria-describedby"]) {
        for (const id of (el.getAttribute(attr) ?? "").split(/\s+/).filter(Boolean)) {
          const t = clean(el.ownerDocument.getElementById(id)?.textContent, 160);
          if (t && (attr === "aria-errormessage" || el.getAttribute("aria-invalid") === "true")) problems.push(t);
        }
      }
      if (el.getAttribute("aria-invalid") === "true" && problems.length === 0) problems.push("the page marked this field as invalid");
      return { desc: describe(el), value: valueOf(el), problem: problems.length ? [...new Set(problems)].join("; ") : undefined };
    },

    setValue(ref: string, value: string | number | boolean) {
      const el = resolve(ref);
      if ("bbError" in el) return el;
      if (isSecret(el)) return fail("SECRET_FIELD", "Filling password, card-number or one-time-code fields is not allowed. Ask the user to fill it in.");
      if ((el as HTMLInputElement).disabled) return fail("NOT_EDITABLE", `${describe(el)} is disabled.`);
      const fire = () => {
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      if (el instanceof HTMLSelectElement) {
        const want = String(value).toLowerCase();
        const opt = Array.from(el.options).find((o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want);
        if (!opt) {
          const choices = Array.from(el.options).map((o) => o.text.trim()).join(", ");
          return fail("BAD_ARGS", `No option "${value}". Choices: ${choices}`);
        }
        el.value = opt.value;
        fire();
        return { target: describe(el), value: opt.text.trim() };
      }

      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        const want = typeof value === "boolean" ? value : ["true", "1", "yes", "on", "checked"].includes(String(value).toLowerCase());
        if (el.checked !== want) el.click(); // a real click runs the page's own handlers
        return { target: describe(el), value: el.checked ? "checked" : "unchecked" };
      }

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        // Use the native setter so frameworks like React notice the change.
        const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, String(value));
        fire();
        return { target: describe(el), value: el.value };
      }

      if ((el as HTMLElement).isContentEditable) {
        (el as HTMLElement).innerText = String(value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return { target: describe(el), value: (el as HTMLElement).innerText };
      }

      return fail("NOT_EDITABLE", `${describe(el)} is not a form field.`);
    },

    /**
     * Works out how to upload through `ref`: a file field (itself, its label's field, or one
     * inside it) is marked for the debugger to fill; anything else is a button to click.
     */
    uploadTarget(ref: string) {
      const el = resolve(ref);
      if ("bbError" in el) return el;
      const isFile = (n: Element | null | undefined): n is HTMLInputElement => n instanceof HTMLInputElement && n.type === "file";
      const input = isFile(el)
        ? el
        : el instanceof HTMLLabelElement && isFile(el.control)
          ? el.control
          : (el.querySelector("input[type='file']") as HTMLInputElement | null);
      if (input) {
        const marker = crypto.randomUUID();
        input.setAttribute("data-bb-upload", marker);
        return { kind: "input", marker, multiple: input.multiple, desc: describe(el) };
      }
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return fail("NOT_EDITABLE", `${describe(el)} is not visible, so it cannot be clicked.`);
      return { kind: "other", x: r.left + r.width / 2, y: r.top + r.height / 2, multiple: true, desc: describe(el) };
    },

    /** If the page has exactly one file field, marks it (used when a button opened no picker). */
    soleFileInput() {
      const inputs = document.querySelectorAll<HTMLInputElement>("input[type='file']");
      if (inputs.length !== 1) return { marker: null };
      const marker = crypto.randomUUID();
      inputs[0]!.setAttribute("data-bb-upload", marker);
      return { marker, multiple: inputs[0]!.multiple };
    },

    uploadCleanup() {
      for (const n of document.querySelectorAll("[data-bb-upload]")) n.removeAttribute("data-bb-upload");
      return true;
    },

    /** Shows the agent at work: a glow around the page, a label, and a cursor that glides to (x, y). */
    activity(opts: { label: string; x?: number; y?: number; hold?: boolean; agent?: string }) {
      const o = ensureOverlay();
      o.label.textContent = `${opts.agent ?? "Browser Bridge agent"} · ${opts.label}`;
      if (opts.x !== undefined && opts.y !== undefined) {
        const { x, y } = opts;
        if (o.cursor.style.display === "none") {
          o.cursor.style.transform = `translate(${innerWidth / 2}px, ${innerHeight - 60}px)`;
          o.cursor.style.display = "block";
          void o.cursor.getBoundingClientRect(); // start the glide from there
        }
        o.cursor.style.transform = `translate(${x}px, ${y}px)`;
        setTimeout(() => {
          const ring = document.createElement("div");
          ring.className = "ripple";
          ring.style.left = `${x}px`;
          ring.style.top = `${y}px`;
          o.root.append(ring);
          setTimeout(() => ring.remove(), 600);
        }, 380);
      }
      clearTimeout(o.timer);
      // Agents think for a minute or more between steps, so stay up across those gaps;
      // a held overlay (waiting for the user's OK) stays until the next update.
      if (!opts.hold) o.timer = setTimeout(removeOverlay, OVERLAY_IDLE_MS);
      return true;
    },

    /** Removes the overlay, e.g. so it doesn't show up in screenshots. */
    activityHide() {
      removeOverlay();
      return true;
    },

    /** Requests made since the page loaded, from the browser's Resource Timing buffer. */
    resourceHistory() {
      const nav = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      const entries = [...nav, ...res].map((e) => ({
        url: e.name,
        type: e instanceof PerformanceNavigationTiming ? "document" : e.initiatorType,
        status: (e as PerformanceResourceTiming & { responseStatus?: number }).responseStatus ?? 0,
        bytes: e.transferSize,
        ms: Math.round(e.duration),
        start: Math.round(e.startTime),
      }));
      return { ...page(), entries };
    },
  };
}

declare const __BUILD_ID__: string;
type Api = ReturnType<typeof createApi> & { __build: string };
const g = globalThis as typeof globalThis & { __bb?: Api };
// Keep refs across calls, but replace an API left behind by an older build of the extension.
if (g.__bb?.__build !== __BUILD_ID__) g.__bb = Object.assign(createApi(), { __build: __BUILD_ID__ });
