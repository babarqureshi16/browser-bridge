// stdout carries the MCP protocol, so every log line must go to stderr.
export function log(message: string): void {
  process.stderr.write(`[chrome-bridge] ${message}\n`);
}
