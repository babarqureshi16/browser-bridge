import { randomInt, timingSafeEqual } from "node:crypto";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type {
  ErrorCode,
  ExtensionToServer,
  ServerToExtension,
  ToolArgs,
  ToolErrorPayload,
  ToolName,
  ToolResults,
} from "@bb/protocol";
import { log } from "./log.js";

export class BridgeError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface BridgeOptions {
  host: string;
  port: number;
  /** Long-lived secret shared with the extension after pairing (and with other local servers). */
  token: string;
  timeoutMs: number;
  serverVersion: string;
  /** If set, only this extension id may connect. */
  allowedExtensionId?: string;
  /** Fixed pairing code (tests). Normally a random 6-digit code. */
  pairingCode?: string;
}

export interface BridgeStatus {
  port: number;
  /** primary: owns the port and the extension connection. peer: relays through the primary. */
  role: "primary" | "peer" | "starting";
  connected: boolean;
  extensionVersion?: string;
  pairingCode?: string;
  /** Other agent windows sharing this connection (primary only). */
  peers?: number;
  error?: string;
}

/** Messages between two local MCP servers sharing one extension connection. */
type PeerMessage =
  | { type: "peer_hello"; token: string }
  | { type: "peer_welcome" }
  | { type: "peer_request"; id: string; tool: ToolName; args: unknown; agent: string }
  | { type: "peer_response"; id: string; ok: true; result: unknown }
  | { type: "peer_response"; id: string; ok: false; error: ToolErrorPayload }
  | { type: "peer_status"; id: string }
  | { type: "peer_status_result"; id: string; status: BridgeStatus };

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const HANDSHAKE_MS = 10_000;
const PING_MS = 20_000;
const MAX_PAIR_FAILURES = 5;
const EXT_ORIGIN = "chrome-extension://";

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The local hub between MCP servers and the Chrome extension.
 *
 * The first server to start becomes the primary: it listens on 127.0.0.1:port and
 * holds the one extension connection. Servers started later (a second agent window,
 * another conversation, another MCP client) find the port taken and join as peers,
 * relaying their tool calls through the primary. If the primary exits, a peer takes
 * over the port and the extension reconnects to it on its own.
 */
export class Bridge {
  private role: BridgeStatus["role"] = "starting";
  private stopped = false;

  // primary
  private wss?: WebSocketServer;
  private socket?: WebSocket;
  private readonly peers = new Set<WebSocket>();
  private pairingCode: string;
  private pairFailures = 0;
  private extensionVersion?: string;
  private pingTimer?: NodeJS.Timeout;
  private fatalError?: string;

  // peer
  private upstream?: WebSocket;
  private retryTimer?: NodeJS.Timeout;

  private readonly pending = new Map<string, Pending>();
  private seq = 0;

  constructor(private readonly opts: BridgeOptions) {
    this.pairingCode = opts.pairingCode ?? newCode();
  }

  /** Resolves once this server is primary or a connected peer (or gave up with an error it will report). */
  async start(): Promise<void> {
    await this.becomePrimaryOrPeer();
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    this.failAll(new BridgeError("NOT_CONNECTED", "The MCP server is shutting down."));
    for (const p of this.peers) p.close(1001, "server shutting down");
    this.socket?.close(1001, "server shutting down");
    this.upstream?.close();
    this.wss?.close();
  }

  // -------------------------------------------------------------------------
  // Public API used by the tools
  // -------------------------------------------------------------------------

  /** agent: the calling agent's display name; the extension keeps each agent in its own tab group. */
  call<T extends ToolName>(tool: T, args: ToolArgs[T], agent: string): Promise<ToolResults[T]> {
    if (this.fatalError) return Promise.reject(new BridgeError("NOT_CONNECTED", this.fatalError));
    if (this.role === "peer") return this.callUpstream(tool, args, agent) as Promise<ToolResults[T]>;
    return this.callExtension(tool, args, agent);
  }

  async status(): Promise<BridgeStatus> {
    if (this.role === "peer" && this.upstream?.readyState === WebSocket.OPEN) {
      try {
        const s = await this.request<BridgeStatus>({ type: "peer_status", id: this.nextId() }, 5_000);
        return { ...s, role: "peer" };
      } catch {
        // fall through to a local answer
      }
    }
    return this.localStatus();
  }

  // -------------------------------------------------------------------------
  // Startup and failover
  // -------------------------------------------------------------------------

  private async becomePrimaryOrPeer(): Promise<void> {
    if (this.stopped) return;
    const listened = await this.listen();
    if (listened === "ok") return;
    if (listened === "error") return; // fatalError is set and reported by every tool
    const joined = await this.joinAsPeer();
    if (!joined) this.scheduleRetry(); // the port holder isn't ours or isn't answering yet
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    // Jitter, so two peers left behind by the same primary don't keep colliding.
    this.retryTimer = setTimeout(() => void this.becomePrimaryOrPeer(), 400 + randomInt(0, 600));
    this.retryTimer.unref();
  }

  private listen(): Promise<"ok" | "in-use" | "error"> {
    return new Promise((resolve) => {
      const wss = new WebSocketServer({
        host: this.opts.host,
        port: this.opts.port,
        maxPayload: 64 * 1024 * 1024,
        verifyClient: (info, cb) => {
          const ok = this.originAllowed(info.origin);
          if (!ok) log(`rejected connection from origin ${info.origin}`);
          cb(ok, 403, "Forbidden origin");
        },
      });
      wss.once("listening", () => {
        this.wss = wss;
        this.role = "primary";
        this.fatalError = undefined;
        log(`bridge listening on ws://${this.opts.host}:${this.opts.port}`);
        log(`pairing code: ${this.pairingCode}`);
        this.pingTimer = setInterval(() => {
          if (this.socket?.readyState === WebSocket.OPEN) this.sendExt(this.socket, { type: "ping" });
        }, PING_MS);
        this.pingTimer.unref();
        resolve("ok");
      });
      wss.once("error", (err: NodeJS.ErrnoException) => {
        wss.close();
        if (err.code === "EADDRINUSE") return resolve("in-use");
        this.fatalError = `Bridge failed: ${err.message}`;
        log(this.fatalError);
        resolve("error");
      });
      wss.on("connection", (ws, req) => this.onConnection(ws, req.headers.origin));
    });
  }

  private joinAsPeer(): Promise<boolean> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://${this.opts.host}:${this.opts.port}`); // no Origin header: marks a local server
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      const timer = setTimeout(() => {
        ws.terminate();
        finish(false);
      }, 5_000);
      ws.on("open", () => ws.send(JSON.stringify({ type: "peer_hello", token: this.opts.token } satisfies PeerMessage)));
      ws.on("message", (raw: RawData) => {
        let msg: PeerMessage;
        try {
          msg = JSON.parse(raw.toString()) as PeerMessage;
        } catch {
          return;
        }
        if (msg.type === "peer_welcome") {
          clearTimeout(timer);
          this.upstream = ws;
          this.role = "peer";
          log(`port ${this.opts.port} is held by another Browser Bridge server; sharing its Chrome connection`);
          finish(true);
        } else if (msg.type === "peer_response") {
          this.settle(msg.id, msg.ok ? { ok: true, value: msg.result } : { ok: false, error: msg.error });
        } else if (msg.type === "peer_status_result") {
          this.settle(msg.id, { ok: true, value: msg.status });
        }
      });
      ws.on("close", () => {
        clearTimeout(timer);
        const wasPeer = this.upstream === ws;
        if (wasPeer) {
          this.upstream = undefined;
          this.role = "starting";
          this.failAll(new BridgeError("NOT_CONNECTED", "The shared Browser Bridge server stopped during the request. Try again."));
          log("the shared server went away; taking over or rejoining");
          this.scheduleRetry();
        }
        finish(false);
      });
      ws.on("error", () => undefined); // close follows
    });
  }

  // -------------------------------------------------------------------------
  // Primary: connections from the extension and from peers
  // -------------------------------------------------------------------------

  /** Chrome extensions (with their origin) and local servers (no Origin header) may connect; web pages may not. */
  private originAllowed(origin: string | undefined): boolean {
    if (!origin) return true; // browsers always send Origin, so this can only be a local program; it must still know the token
    if (!origin.startsWith(EXT_ORIGIN)) return false;
    const id = origin.slice(EXT_ORIGIN.length);
    return !this.opts.allowedExtensionId || id === this.opts.allowedExtensionId;
  }

  private onConnection(ws: WebSocket, origin: string | undefined): void {
    const fromExtension = !!origin;
    let authed = false;
    const handshake = setTimeout(() => {
      if (!authed) ws.close(4001, "handshake timeout");
    }, HANDSHAKE_MS);

    ws.on("message", (raw: RawData) => {
      let msg: ExtensionToServer | PeerMessage;
      try {
        msg = JSON.parse(raw.toString()) as ExtensionToServer | PeerMessage;
      } catch {
        ws.close(4002, "bad json");
        return;
      }

      if (!authed) {
        if (!fromExtension) {
          if (msg.type === "peer_hello" && typeof msg.token === "string" && safeEqual(msg.token, this.opts.token)) {
            authed = true;
            clearTimeout(handshake);
            this.peers.add(ws);
            ws.send(JSON.stringify({ type: "peer_welcome" } satisfies PeerMessage));
            log(`another agent window joined (${this.peers.size} sharing)`);
          } else {
            ws.close(4006, "bad peer token");
          }
          return;
        }
        if (msg.type === "hello" && typeof msg.token === "string" && safeEqual(msg.token, this.opts.token)) {
          authed = true;
          clearTimeout(handshake);
          this.adopt(ws, msg.extensionVersion);
        } else if (msg.type === "pair" && typeof msg.code === "string" && safeEqual(msg.code.trim(), this.pairingCode)) {
          authed = true;
          clearTimeout(handshake);
          this.pairFailures = 0;
          this.sendExt(ws, { type: "paired", token: this.opts.token });
          log("extension paired");
          this.adopt(ws, msg.extensionVersion);
        } else if (msg.type === "pair") {
          if (++this.pairFailures >= MAX_PAIR_FAILURES) {
            this.pairingCode = newCode();
            this.pairFailures = 0;
            log(`too many wrong pairing codes; new pairing code: ${this.pairingCode}`);
          }
          this.sendExt(ws, { type: "rejected", reason: "Wrong pairing code." });
          ws.close(4004, "bad code");
        } else if (msg.type === "hello") {
          this.sendExt(ws, { type: "rejected", reason: "This server does not know the saved pairing. Pair again." });
          ws.close(4003, "bad token");
        } else {
          ws.close(4005, "handshake required");
        }
        return;
      }

      if (!fromExtension) {
        void this.servePeer(ws, msg as PeerMessage);
        return;
      }
      if (msg.type === "response") {
        this.settle(msg.id, msg.ok ? { ok: true, value: msg.result } : { ok: false, error: msg.error });
      } else if (msg.type === "ping") {
        this.sendExt(ws, { type: "pong" });
      }
    });

    ws.on("close", () => {
      clearTimeout(handshake);
      if (this.peers.delete(ws)) log(`an agent window left (${this.peers.size} sharing)`);
      if (this.socket === ws) {
        this.socket = undefined;
        log("extension disconnected");
        this.failAll(new BridgeError("NOT_CONNECTED", "The Chrome extension disconnected during the request."));
      }
    });
    ws.on("error", (err) => log(`socket error: ${err.message}`));
  }

  private async servePeer(ws: WebSocket, msg: PeerMessage): Promise<void> {
    const reply = (m: PeerMessage) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
    if (msg.type === "peer_status") {
      reply({ type: "peer_status_result", id: msg.id, status: this.localStatus() });
    } else if (msg.type === "peer_request") {
      try {
        const result = await this.callExtension(msg.tool, msg.args as never, typeof msg.agent === "string" ? msg.agent : "Agent");
        reply({ type: "peer_response", id: msg.id, ok: true, result });
      } catch (err) {
        const code: ErrorCode = err instanceof BridgeError ? err.code : "INTERNAL";
        reply({ type: "peer_response", id: msg.id, ok: false, error: { code, message: err instanceof Error ? err.message : String(err) } });
      }
    }
  }

  private adopt(ws: WebSocket, extensionVersion: string | undefined): void {
    const old = this.socket;
    if (old && old !== ws) {
      this.socket = undefined;
      this.failAll(new BridgeError("NOT_CONNECTED", "The Chrome extension reconnected during the request."));
      old.close(4000, "replaced by a newer connection");
    }
    this.socket = ws;
    this.extensionVersion = extensionVersion;
    this.sendExt(ws, { type: "welcome", serverVersion: this.opts.serverVersion });
    log(`extension connected (v${extensionVersion ?? "?"})`);
  }

  // -------------------------------------------------------------------------
  // Requests
  // -------------------------------------------------------------------------

  private nextId(): string {
    return `r-${process.pid}-${++this.seq}`;
  }

  private callExtension<T extends ToolName>(tool: T, args: ToolArgs[T], agent: string): Promise<ToolResults[T]> {
    const ws = this.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new BridgeError("NOT_CONNECTED", this.notConnectedMessage(this.localStatus())));
    }
    const id = this.nextId();
    return new Promise<ToolResults[T]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError("TIMEOUT", `${tool} timed out after ${this.opts.timeoutMs / 1000}s.`));
      }, this.opts.timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.sendExt(ws, { type: "request", id, tool, args, agent });
    });
  }

  private callUpstream(tool: ToolName, args: unknown, agent: string): Promise<unknown> {
    // A little longer than the primary's own timeout, so its TIMEOUT error wins.
    return this.request({ type: "peer_request", id: this.nextId(), tool, args, agent }, this.opts.timeoutMs + 5_000);
  }

  private request<T>(msg: Extract<PeerMessage, { id: string }>, timeoutMs: number): Promise<T> {
    const up = this.upstream;
    if (!up || up.readyState !== WebSocket.OPEN) {
      return Promise.reject(new BridgeError("NOT_CONNECTED", "Reconnecting to the shared Browser Bridge server. Try again in a moment."));
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(msg.id);
        reject(new BridgeError("TIMEOUT", `The request timed out after ${timeoutMs / 1000}s.`));
      }, timeoutMs);
      this.pending.set(msg.id, { resolve: resolve as (v: unknown) => void, reject, timer });
      up.send(JSON.stringify(msg));
    });
  }

  private settle(id: string, outcome: { ok: true; value: unknown } | { ok: false; error: ToolErrorPayload }): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (outcome.ok) p.resolve(outcome.value);
    else p.reject(new BridgeError(outcome.error.code, outcome.error.message));
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  private sendExt(ws: WebSocket, msg: ServerToExtension): void {
    ws.send(JSON.stringify(msg));
  }

  // -------------------------------------------------------------------------
  // Status
  // -------------------------------------------------------------------------

  private localStatus(): BridgeStatus {
    const connected = this.role === "primary" && this.socket?.readyState === WebSocket.OPEN;
    return {
      port: this.opts.port,
      role: this.role,
      connected,
      extensionVersion: connected ? this.extensionVersion : undefined,
      pairingCode: this.role === "primary" && !connected ? this.pairingCode : undefined,
      peers: this.role === "primary" ? this.peers.size : undefined,
      error: this.fatalError,
    };
  }

  notConnectedMessage(s: BridgeStatus): string {
    if (s.error) return `Bridge error: ${s.error}`;
    if (s.role === "starting") return "The Browser Bridge server is starting or reconnecting. Try again in a moment.";
    return (
      `The Chrome extension is not connected. Ask the user to click the Browser Bridge icon in Chrome, ` +
      `check the port is ${s.port}, and enter pairing code ${s.pairingCode ?? "(shown by bridge_status)"}.`
    );
  }
}
