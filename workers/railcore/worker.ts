import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  gatewayPath,
  gatewayTokenPattern,
  trainLookupRequest,
} from "../../shared/validations/train/online-lookup.js";
import { mockableRailTransport } from "../../backend/src/modules/train/online-lookup/https-transport.js";
import { railCoreProvider } from "../../backend/src/modules/train/online-lookup/railcore-adapter.js";
import { lookupError } from "../../backend/src/modules/train/online-lookup/provider.js";

interface WorkerEnv {
  OTTA_LOOKUP_APPROVED?: string;
  RAILCORE_API_KEY?: string;
  OTTA_GATEWAY_TOKEN_SHA256?: string;
  LOOKUP_LIMIT?: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
}

function reply(code: Parameters<typeof lookupError>[0], status: number) {
  return Response.json(lookupError(code), {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readLookup(request: Request) {
  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    Number(request.headers.get("Content-Length")) > 512 ||
    !request.body
  )
    return;
  const stream = request.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const item = await stream.read();
    if (item.done) break;
    size += item.value.byteLength;
    if (size > 512) {
      await stream.cancel();
      return;
    }
    chunks.push(item.value);
  }
  try {
    const checked = trainLookupRequest.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    return checked.success ? checked.data : undefined;
  } catch {
    return;
  }
}

export function createWorker(fetcher: typeof fetch) {
  return {
    async fetch(request: Request, env: WorkerEnv) {
      const url = new URL(request.url);
      if (
        url.protocol !== "https:" ||
        url.pathname !== gatewayPath ||
        url.search
      )
        return reply("invalid-request", 404);
      if (request.method !== "POST") return reply("invalid-request", 405);

      const {
        OTTA_LOOKUP_APPROVED,
        RAILCORE_API_KEY,
        OTTA_GATEWAY_TOKEN_SHA256,
        LOOKUP_LIMIT,
      } = env;
      if (
        OTTA_LOOKUP_APPROVED !== "1" ||
        !RAILCORE_API_KEY ||
        !/^[A-Za-z0-9_-]{16,256}$/.test(RAILCORE_API_KEY) ||
        !OTTA_GATEWAY_TOKEN_SHA256 ||
        !/^[a-f0-9]{64}$/i.test(OTTA_GATEWAY_TOKEN_SHA256) ||
        !LOOKUP_LIMIT
      )
        return reply("disabled", 503);
      const authorization = request.headers.get("Authorization");
      const token = authorization?.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";
      if (
        !gatewayTokenPattern.test(token) ||
        !timingSafeEqual(
          createHash("sha256").update(token).digest(),
          Buffer.from(OTTA_GATEWAY_TOKEN_SHA256, "hex"),
        )
      )
        return reply("authentication", 401);

      try {
        const query = await readLookup(request);
        if (!query) return reply("invalid-request", 400);
        const upstream = mockableRailTransport(fetcher, RAILCORE_API_KEY);
        const provider = railCoreProvider(async (endpoint, signal) => {
          // A schedule fallback counts as another provider request.
          const { success } = await LOOKUP_LIMIT.limit({ key: "single-user" });
          return success
            ? upstream(endpoint, signal)
            : { ok: false, code: "rate-limited" };
        });
        const deadline = AbortSignal.timeout(25_000);
        // The adapter validates normalized provider data before returning it.
        const result = await provider.lookup(
          query,
          AbortSignal.any([request.signal, deadline]),
        );
        if (deadline.aborted) return reply("timeout", 504);
        if (
          result.kind === "found" &&
          (result.trainNumber !== query.trainNumber ||
            result.originServiceDate !== query.originServiceDate)
        )
          return reply("invalid-response", 502);

        const body = JSON.stringify(result);
        if (body.includes(RAILCORE_API_KEY) || body.includes(token))
          return reply("invalid-response", 502);
        return new Response(body, {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        });
      } catch {
        return reply("provider-unavailable", 502);
      }
    },
  };
}
