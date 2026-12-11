import { Buffer } from "node:buffer";
import {
  gatewayPath,
  gatewayTokenPattern,
  isPrivateGatewayAddress,
  trainLookupRequest,
  trainLookupResult,
} from "../../../../../shared/validations/train/online-lookup.js";
import {
  lookupError,
  networkFailure,
} from "../../../modules/train/online-lookup/provider.js";
import type {
  TrainLookupDiagnostic,
  TrainLookupErrorCode,
} from "../../../../../shared/types/train/online-lookup.js";
import type { RunLookup } from "./online-lookup.ipc.js";

function lookupEndpoint(
  origin: string | undefined,
  allowedHost: (host: string) => boolean,
) {
  if (!origin) return;
  try {
    const url = new URL(origin);
    if (
      url.protocol === "https:" &&
      allowedHost(url.hostname) &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    )
      return new URL(gatewayPath, url).href;
  } catch {
    // Invalid deployment settings leave lookup disabled.
  }
}

export function privateLookupEndpoint(origin: string | undefined) {
  return lookupEndpoint(origin, isPrivateGatewayAddress);
}

export function hostedLookupEndpoint(origin: string | undefined) {
  const endpoint = lookupEndpoint(origin, (host) =>
    /^otta-railcore(?:-test)?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(
      host,
    ),
  );
  return endpoint && !new URL(endpoint).port ? endpoint : undefined;
}

export function createGatewayLookupRunner(
  endpoint: string,
  fetcher: typeof fetch,
): RunLookup {
  const hosted =
    endpoint.endsWith(gatewayPath) &&
    hostedLookupEndpoint(endpoint.slice(0, -gatewayPath.length)) === endpoint;
  return async (input, signal, token) => {
    const request = trainLookupRequest.safeParse(input);
    if (!request.success) return lookupError("invalid-request");
    if (!gatewayTokenPattern.test(token))
      return lookupError("credential-unavailable");
    const deadline = AbortSignal.timeout(28_000);
    const fail = (
      code: TrainLookupErrorCode,
      reason: TrainLookupDiagnostic["reason"],
      httpStatus?: number,
    ) =>
      lookupError(code, {
        hop: "gateway",
        reason,
        ...(httpStatus && { httpStatus }),
      });
    let responseReceived = false;
    try {
      const response = await fetcher(endpoint, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request.data),
        signal: AbortSignal.any([signal, deadline]),
      });
      responseReceived = true;
      if (response.redirected || (response.url && response.url !== endpoint)) {
        await response.body?.cancel().catch(() => undefined);
        return fail("invalid-response", "response");
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (hosted && response.headers.get("cf-error-type") === "1102")
          return lookupError("provider-unavailable");
        if (response.status === 401 || response.status === 403)
          return fail("authentication", "authentication");
        if (response.status === 407) return fail("offline", "proxy");
        if (response.status === 504) return fail("timeout", "timeout");
        if (response.status === 429) return lookupError("busy");
        return fail(
          "provider-unavailable",
          "http",
          response.status >= 400 && response.status <= 599
            ? response.status
            : undefined,
        );
      }
      if (
        response.headers
          .get("content-type")
          ?.split(";", 1)[0]
          ?.trim()
          .toLowerCase() !== "application/json" ||
        !response.body
      ) {
        await response.body?.cancel().catch(() => undefined);
        return fail("invalid-response", "response");
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      const limit = 16_384;
      let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > limit) {
          await reader.cancel();
          return fail("invalid-response", "response");
        }
        chunks.push(value);
      }
      try {
        const result = trainLookupResult.safeParse(
          JSON.parse(Buffer.concat(chunks).toString("utf8")),
        );
        if (!result.success) return fail("invalid-response", "response");
        if (
          result.data.kind !== "error" ||
          result.data.code === "cancelled" ||
          result.data.code === "busy" ||
          result.data.code === "quota" ||
          result.data.code === "rate-limited"
        )
          return result.data;
        const reason =
          result.data.code === "timeout"
            ? "timeout"
            : result.data.code === "authentication"
              ? "authentication"
              : result.data.code === "permission"
                ? "permission"
                : result.data.code === "offline"
                  ? "connection"
                  : result.data.code === "invalid-response"
                    ? "response"
                    : "http";
        return { ...result.data, diagnostic: { hop: "railcore", reason } };
      } catch {
        return fail("invalid-response", "response");
      }
    } catch (error) {
      if (signal.aborted) return lookupError("cancelled");
      const reason = deadline.aborted ? "timeout" : networkFailure(error);
      if (reason === "timeout") return fail("timeout", "timeout");
      return responseReceived
        ? fail("invalid-response", "response")
        : fail("offline", reason);
    }
  };
}
