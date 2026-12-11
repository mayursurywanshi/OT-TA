import type { OnlineTrainLookupBridge } from "../../../../../shared/types/train/online-lookup.js";
import { gatewayPath } from "../../../../../shared/validations/train/online-lookup.js";

export type LookupTransport = Pick<
  OnlineTrainLookupBridge,
  "capability" | "lookup" | "cancel"
> &
  Partial<
    Pick<
      OnlineTrainLookupBridge,
      "credentialStatus" | "selectCredential" | "clearCredential"
    >
  >;

const pending = new Map<string, AbortController>();

export const webLookupTransport: LookupTransport = {
  async capability() {
    const response = await fetch(gatewayPath + "/capability", {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Lookup capability unavailable.");
    return response.json();
  },
  async lookup(request) {
    const controller = new AbortController();
    pending.set(request.requestId, controller);
    try {
      const response = await fetch(gatewayPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(30_000),
        ]),
      });
      return response.json();
    } finally {
      pending.delete(request.requestId);
    }
  },
  async cancel(requestId) {
    const controller = pending.get(requestId);
    controller?.abort();
    return { cancelled: Boolean(controller) };
  },
};
