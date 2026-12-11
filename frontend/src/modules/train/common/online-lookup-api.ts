import type {
  TrainLookupRequest,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";
import {
  lookupCapability,
  lookupCredentialStatus,
  trainLookupResult,
} from "../../../../../shared/validations/train/online-lookup.js";

import type { LookupTransport } from "./web-lookup-transport.js";

type LookupError = Extract<TrainLookupResult, { kind: "error" }>;
const cooldowns = new WeakMap<
  LookupTransport,
  { until: number; result: LookupError }
>();

export function createOnlineLookupApi(bridge?: LookupTransport) {
  function rateLimit() {
    const cooldown = bridge && cooldowns.get(bridge);
    if (!cooldown || cooldown.until <= Date.now()) return;
    return {
      ...cooldown.result,
      retryAfterSeconds: Math.ceil((cooldown.until - Date.now()) / 1000),
    };
  }

  return {
    rateLimit,
    async capability() {
      try {
        return lookupCapability.parse(await bridge?.capability());
      } catch {
        return { available: false, configured: false };
      }
    },
    async credential(
      action: "credentialStatus" | "selectCredential" | "clearCredential",
    ) {
      try {
        return lookupCredentialStatus.parse(await bridge?.[action]?.())
          .configured;
      } catch {
        return false;
      }
    },
    async lookup(request: TrainLookupRequest): Promise<TrainLookupResult> {
      const blocked = rateLimit();
      if (blocked) return blocked;
      try {
        const result = trainLookupResult.safeParse(
          await bridge?.lookup(request),
        );
        if (
          !result.success ||
          (result.data.kind === "found" &&
            (result.data.trainNumber !== request.trainNumber ||
              result.data.originServiceDate !== request.originServiceDate))
        )
          return { kind: "error", code: "invalid-response" };
        if (bridge && result.data.kind === "error") {
          const wait =
            result.data.retryAfterSeconds ??
            (result.data.code === "rate-limited" ? 60 : 0);
          if (
            wait > 0 &&
            ["rate-limited", "provider-unavailable", "timeout"].includes(
              result.data.code,
            )
          ) {
            const until = Date.now() + wait * 1000;
            if ((cooldowns.get(bridge)?.until ?? 0) < until)
              cooldowns.set(bridge, { until, result: result.data });
          }
        }
        return result.data;
      } catch {
        return { kind: "error", code: "provider-unavailable" };
      }
    },
    async cancel(requestId: string) {
      try {
        await bridge?.cancel(requestId);
      } catch {
        // Renderer invalidation still prevents stale results.
      }
    },
  };
}
