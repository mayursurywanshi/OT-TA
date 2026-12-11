import type { TrainLookupResult } from "../../../../../shared/types/train/online-lookup.js";
import {
  lookupCancellation,
  lookupCapability,
  lookupCredentialStatus,
  lookupRequestId,
  trainLookupRequest,
  trainLookupResult,
} from "../../../../../shared/validations/train/online-lookup.js";
import { lookupError } from "../../../modules/train/online-lookup/provider.js";
import type { createCredentialSession } from "./online-lookup.credential.js";

export const onlineLookupActions = [
  "capability",
  "credential-status",
  "select-credential",
  "clear-credential",
  "lookup",
  "cancel",
] as const;
export type OnlineLookupAction = (typeof onlineLookupActions)[number];
type Session = ReturnType<typeof createCredentialSession>;
export type RunLookup = (
  input: unknown,
  signal: AbortSignal,
  key: string,
  credentialLifetime: AbortSignal,
) => Promise<TrainLookupResult>;

export function createOnlineLookupIpc(session: Session, run?: RunLookup) {
  const pending = new Map<string, AbortController>();
  return async (
    trusted: boolean,
    context: number,
    action: OnlineLookupAction,
    args: unknown[],
  ) => {
    if (!trusted || !Number.isSafeInteger(context) || context < 1)
      return lookupError("invalid-request");
    if (!["lookup", "cancel"].includes(action) && args.length)
      return lookupError("invalid-request");
    if (action === "capability")
      return lookupCapability.parse({
        available: run !== undefined,
        configured: run !== undefined && session.status().configured,
      });
    if (action === "credential-status")
      return lookupCredentialStatus.parse({
        configured: run !== undefined && session.status().configured,
      });
    if (action === "select-credential" || action === "clear-credential")
      return lookupCredentialStatus.parse(
        run === undefined
          ? { configured: false }
          : action === "select-credential"
            ? await session.select()
            : session.forget(),
      );
    if (action === "cancel") {
      const id = lookupRequestId.safeParse(args[0]);
      if (!id.success || args.length !== 1)
        return lookupError("invalid-request");
      const controller = pending.get(context + ":" + id.data);
      controller?.abort();
      return lookupCancellation.parse({ cancelled: controller !== undefined });
    }
    const request = trainLookupRequest.safeParse(args[0]);
    if (action !== "lookup" || !request.success || args.length !== 1)
      return lookupError("invalid-request");
    if (!run) return lookupError("disabled");
    const credential = session.current();
    if (!credential) return lookupError("credential-unavailable");
    const key = context + ":" + request.data.requestId;
    if (pending.has(key) || pending.size >= 8) return lookupError("busy");
    const controller = new AbortController();
    const signal = AbortSignal.any([credential.signal, controller.signal]);
    pending.set(key, controller);
    let cancel: (() => void) | undefined;
    try {
      const data = await Promise.race([
        run(request.data, signal, credential.key, credential.signal),
        new Promise<TrainLookupResult>((resolve) => {
          cancel = () => resolve(lookupError("cancelled"));
          if (signal.aborted) cancel();
          else signal.addEventListener("abort", cancel, { once: true });
        }),
      ]);
      if (signal.aborted) return lookupError("cancelled");
      const checked = trainLookupResult.safeParse(data);
      if (
        !checked.success ||
        (checked.data.kind === "found" &&
          (checked.data.trainNumber !== request.data.trainNumber ||
            checked.data.originServiceDate !== request.data.originServiceDate))
      )
        return lookupError("invalid-response");
      return JSON.stringify(checked.data).includes(credential.key)
        ? lookupError("invalid-response")
        : checked.data;
    } catch {
      return lookupError(signal.aborted ? "cancelled" : "provider-unavailable");
    } finally {
      if (cancel) signal.removeEventListener("abort", cancel);
      pending.delete(key);
    }
  };
}
