import type { DesktopBridge } from "../../../shared/types/desktop.js";
import { healthResponseSchema } from "../../../shared/validations/health.js";

declare global {
  interface Window {
    otTa?: DesktopBridge;
  }
}

async function requestHealth(
  signal: AbortSignal | undefined,
  request: typeof fetch,
) {
  const response = await request("/api/health", {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) throw new Error("Backend health check failed.");
  return response.json() as Promise<unknown>;
}

export async function getBackendHealth(
  signal?: AbortSignal,
  request: typeof fetch = fetch,
  bridge: Pick<DesktopBridge, "getHealth"> | undefined = globalThis.window
    ?.otTa,
) {
  signal?.throwIfAborted();
  // The desktop origin must fail closed if its preload is missing.
  if (!bridge && globalThis.location?.protocol === "otta:") {
    throw new Error("Desktop connection unavailable.");
  }

  let payload: unknown;
  if (bridge && signal) {
    let onAbort: () => void = () => {};
    try {
      payload = await Promise.race([
        new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
        }),
        bridge.getHealth(),
      ]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  } else {
    payload = await (bridge
      ? bridge.getHealth()
      : requestHealth(signal, request));
  }
  const result = healthResponseSchema.safeParse(payload);
  if (!result.success) throw new Error("Invalid backend health response.");
  return result.data;
}
