import type { ErrorCode } from "@bb/protocol";

export class ToolError extends Error {
  /** Set when the page navigated during the call, so the caller may retry once. */
  pageChanged?: boolean;

  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}
