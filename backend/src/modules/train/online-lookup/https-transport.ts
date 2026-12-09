import type {
  TrainLookupDiagnostic,
  TrainLookupErrorCode,
} from "../../../../../shared/types/train/online-lookup.js";
import { lookupTrainNumber } from "../../../../../shared/validations/train/online-lookup.js";
import { z } from "zod";
import { networkFailure } from "./provider.js";
import { withinRailJsonLimits } from "./json-limits.js";

const origin = "https://ir.railcore.tech";
export type RailEndpoint = { train: string; date?: string };
export type RailReply =
  | { ok: true; data: unknown }
  | {
      ok: false;
      code:
        | TrainLookupErrorCode
        | "no-run"
        | "train-not-found"
        | "no-historical-data";
      retryAfterSeconds?: number;
    };
export type RailTransport = (
  endpoint: RailEndpoint,
  signal: AbortSignal,
) => Promise<RailReply>;

function buildUrl(endpoint: RailEndpoint) {
  if (
    !lookupTrainNumber.safeParse(endpoint.train).success ||
    (endpoint.date !== undefined &&
      !z.iso.date().safeParse(endpoint.date).success)
  )
    return null;
  return (
    origin +
    "/v1/trains/" +
    endpoint.train +
    (endpoint.date === undefined ? "/schedule" : "/live?date=" + endpoint.date)
  );
}

function retryAfter(value: string | null) {
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds)
    ? Math.min(86400, Math.max(0, seconds))
    : undefined;
}

export function mockableRailTransport(
  fetcher: typeof fetch,
  key: string,
  onConnectionFailure?: (reason: TrainLookupDiagnostic["reason"]) => void,
): RailTransport {
  return async (endpoint, signal) => {
    const url = buildUrl(endpoint);
    if (!url) return { ok: false, code: "invalid-request" };
    if (signal.aborted) return { ok: false, code: "cancelled" };
    const timeout = AbortSignal.timeout(12_000);
    const combined = AbortSignal.any([signal, timeout]);
    try {
      const response = await fetcher(url, {
        method: "GET",
        signal: combined,
        redirect: "error",
        credentials: "omit",
        headers: { Accept: "application/json", "X-RailCore-Key": key },
      });
      if (
        response.redirected ||
        (response.url && response.url !== url) ||
        (response.status >= 300 && response.status < 400)
      ) {
        await response.body?.cancel();
        return { ok: false, code: "invalid-response" };
      }
      if (!response.ok && response.status !== 404) {
        await response.body?.cancel();
        const codes: Partial<
          Record<number, Extract<RailReply, { ok: false }>["code"]>
        > = {
          401: "authentication",
          402: "quota",
          403: "permission",
          429: "rate-limited",
        };
        return {
          ok: false,
          code: codes[response.status] ?? "provider-unavailable",
          retryAfterSeconds: retryAfter(response.headers.get("Retry-After")),
        };
      }
      const missing = (): RailReply => ({
        ok: false,
        code: endpoint.date ? "no-run" : "train-not-found",
      });
      const mediaType = response.headers
        .get("Content-Type")
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase();
      if (mediaType !== "application/json") {
        await response.body?.cancel();
        return response.status === 404
          ? missing()
          : { ok: false, code: "invalid-response" };
      }
      const limit = 1024 * 1024;
      if (Number(response.headers.get("Content-Length")) > limit) {
        await response.body?.cancel();
        return { ok: false, code: "invalid-response" };
      }
      const reader = response.body?.getReader();
      if (!reader)
        return response.status === 404
          ? missing()
          : { ok: false, code: "invalid-response" };
      const chunks: Uint8Array[] = [];
      let length = 0;
      for (;;) {
        const result = await reader.read();
        if (result.done) break;
        length += result.value.length;
        if (length > limit) {
          await reader.cancel();
          return { ok: false, code: "invalid-response" };
        }
        chunks.push(result.value);
      }
      const text = Buffer.concat(chunks).toString("utf8");
      if (!withinRailJsonLimits(text))
        return { ok: false, code: "invalid-response" };
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return response.status === 404 && length === 0
          ? missing()
          : { ok: false, code: "invalid-response" };
      }
      if (response.status === 404) {
        const error = z
          .object({ error: z.object({ code: z.string() }) })
          .safeParse(body);
        switch (error.data?.error.code) {
          case "TRAIN_NOT_FOUND":
            return { ok: false, code: "train-not-found" };
          case "HISTORICAL_DATA_UNAVAILABLE":
            return { ok: false, code: "no-historical-data" };
          default:
            return missing();
        }
      }
      return { ok: true, data: body };
    } catch (error) {
      if (signal.aborted) return { ok: false, code: "cancelled" };
      const reason = timeout.aborted ? "timeout" : networkFailure(error);
      onConnectionFailure?.(reason);
      return { ok: false, code: reason === "timeout" ? "timeout" : "offline" };
    }
  };
}

// There is no live fetch binding in this build. No environment or credential can opt in.
export const productionRailTransport: RailTransport = async () => ({
  ok: false,
  code: "disabled",
});
