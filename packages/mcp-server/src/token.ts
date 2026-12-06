import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function bridgeHome(): string {
  return process.env.BRIDGE_HOME || join(homedir(), ".browser-bridge");
}

/** The pairing token survives restarts, so the extension only pairs once. */
export function loadOrCreateToken(): string {
  const dir = bridgeHome();
  const file = join(dir, "token");
  if (existsSync(file)) {
    const saved = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(saved)) return saved;
  }
  mkdirSync(dir, { recursive: true });
  const token = randomBytes(32).toString("hex");
  writeFileSync(file, token, { mode: 0o600 });
  return token;
}
