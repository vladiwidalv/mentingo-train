import { HttpException } from "@nestjs/common";
import { UnrecoverableError } from "bullmq";

/** Keep transient provider failures retryable even when a generator wraps the SDK error. */
export function isPermanentPracticeError(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    if (error instanceof UnrecoverableError) return true;
    if (error instanceof Error && error.name === "AI_LoadAPIKeyError") return true;
    if (error instanceof HttpException) return isPermanentStatus(error.getStatus());
    if ("statusCode" in error && typeof error.statusCode === "number") {
      return isPermanentStatus(error.statusCode);
    }
    if ("status" in error && typeof error.status === "number") {
      return isPermanentStatus(error.status);
    }
    error = "cause" in error ? error.cause : undefined;
  }
  return false;
}

function isPermanentStatus(status: number) {
  return status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status);
}
