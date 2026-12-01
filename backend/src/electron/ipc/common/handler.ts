import { z } from "zod";
import type { IpcResult } from "../../../../../shared/types/ipc/result.js";
import { RegisterError } from "../../../modules/ot/common/ot.errors.js";
import { LookupError } from "../../../modules/train/common/lookup.errors.js";

export const numericId = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);
export const invalidRequest = () =>
  failure("REQUEST_ERROR", "The request could not be processed.");
export const unavailable = () =>
  failure("INTERNAL_ERROR", "Desktop database is unavailable.");

export function failure(code: string, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

export function isTrustedSender<
  W extends { isDestroyed(): boolean; mainFrame: F },
  F extends { url: string },
>(expected: W | undefined, sender: W, frame: F | null, url: string) {
  return (
    !!expected &&
    !expected.isDestroyed() &&
    sender === expected &&
    frame !== null &&
    frame === expected.mainFrame &&
    frame.url === url
  );
}

export function requestHandler<Args extends unknown[], Out>(
  input: z.ZodType<Args>,
  output: z.ZodType<Out>,
  run: (...args: Args) => unknown,
) {
  return (args: unknown[]): IpcResult<Out> => {
    const request = input.safeParse(args);
    if (!request.success) return invalidRequest();
    try {
      return { ok: true, data: output.parse(run(...request.data)) };
    } catch (error) {
      if (error instanceof RegisterError || error instanceof LookupError) {
        return {
          ok: false,
          error: {
            code: error.code,
            message: error.message,
            ...(error instanceof RegisterError && error.issues
              ? { issues: error.issues }
              : {}),
          },
        };
      }
      return failure("INTERNAL_ERROR", "An unexpected error occurred.");
    }
  };
}
