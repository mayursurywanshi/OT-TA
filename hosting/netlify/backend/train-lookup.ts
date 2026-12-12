import {
  gatewayPath,
  gatewayTokenPattern,
  trainLookupRequest,
} from "../../../shared/validations/train/online-lookup.js";
import {
  createGatewayLookupRunner,
  hostedLookupEndpoint,
} from "../../../backend/src/electron/ipc/train/gateway-client.js";
import { personalGatewayOrigin } from "../../../backend/src/electron/ipc/train/online-lookup.credential.js";
import { lookupError } from "../../../backend/src/modules/train/online-lookup/provider.js";

const endpoint = hostedLookupEndpoint(personalGatewayOrigin);
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const maxRequestBytes = 512;

export type HostedTrainLookup = ReturnType<typeof createHostedTrainLookup>;

export function createHostedTrainLookup(
  settings: () => { enabled?: string; origin?: string; token?: string },
  fetcher: typeof fetch = fetch,
) {
  const runner = endpoint && createGatewayLookupRunner(endpoint, fetcher);
  let busy = false;

  return async (request: Request) => {
    const capability =
      new URL(request.url).pathname === gatewayPath + "/capability";
    if (request.method !== (capability ? "GET" : "POST"))
      return new Response(null, {
        status: 405,
        headers: { ...headers, Allow: capability ? "GET" : "POST" },
      });
    const config = settings();
    const token =
      config.enabled === "true" &&
      config.origin === personalGatewayOrigin &&
      config.token &&
      gatewayTokenPattern.test(config.token)
        ? config.token
        : undefined;
    if (capability) {
      const ready = Boolean(token && runner);
      return Response.json(
        { available: ready, configured: ready },
        { headers },
      );
    }

    const failure = (code: Parameters<typeof lookupError>[0], status = 200) =>
      Response.json(lookupError(code), { status, headers });
    if (!token || !runner) return failure("disabled");
    const length = Number(request.headers.get("Content-Length"));
    if (length > maxRequestBytes) return failure("invalid-request", 413);

    let parsed: ReturnType<typeof trainLookupRequest.safeParse>;
    try {
      if (!request.body) return failure("invalid-request", 400);
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > maxRequestBytes) {
            void reader.cancel().catch(() => {});
            return failure("invalid-request", 413);
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      parsed = trainLookupRequest.safeParse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
    } catch {
      return failure("invalid-request", 400);
    }
    if (!parsed.success) return failure("invalid-request", 400);
    if (request.signal.aborted) return failure("cancelled");
    if (busy) return failure("busy");

    busy = true;
    try {
      const result = await runner(
        parsed.data,
        request.signal,
        token,
        request.signal,
      );
      if (
        (result.kind === "found" &&
          (result.trainNumber !== parsed.data.trainNumber ||
            result.originServiceDate !== parsed.data.originServiceDate)) ||
        JSON.stringify(result).includes(token)
      )
        return failure("invalid-response");
      return Response.json(result, { headers });
    } catch {
      return failure(
        request.signal.aborted ? "cancelled" : "provider-unavailable",
      );
    } finally {
      busy = false;
    }
  };
}

export const disabledHostedTrainLookup = createHostedTrainLookup(() => ({}));
