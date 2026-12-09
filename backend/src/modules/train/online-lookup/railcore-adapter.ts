import { z } from "zod";
import type {
  TrainLookupRequest,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";
import type { RailReply, RailTransport } from "./https-transport.js";
import { lookupError, type TrainLookupProvider } from "./provider.js";
import { normalizeRailCore } from "./railcore-response.js";

function failure(reply: Extract<RailReply, { ok: false }>): TrainLookupResult {
  if (
    reply.code === "no-run" ||
    reply.code === "train-not-found" ||
    reply.code === "no-historical-data"
  )
    return { kind: "unavailable", reason: reply.code };
  return {
    kind: "error",
    code: reply.code,
    ...(reply.retryAfterSeconds === undefined
      ? {}
      : { retryAfterSeconds: reply.retryAfterSeconds }),
  };
}

// HTTP success only means the transport decoded a bounded JSON body.
const envelope = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    data: z.record(z.string(), z.unknown()),
    error: z.undefined().optional(),
  }),
  z.object({
    success: z.literal(false),
    data: z.null().optional(),
    error: z.object({ code: z.string().min(1) }),
  }),
]);

function interpret(
  reply: RailReply,
  request: TrainLookupRequest,
  kind: "live" | "schedule",
  now: () => Date,
): TrainLookupResult {
  if (!reply.ok) return failure(reply);
  const parsed = envelope.safeParse(reply.data);
  if (!parsed.success) return lookupError("invalid-response");
  const body = parsed.data;
  if (body.success)
    return normalizeRailCore(body.data, request, kind, now().toISOString());

  switch (body.error.code) {
    case "TRAIN_NOT_FOUND":
      return { kind: "unavailable", reason: "train-not-found" };
    case "HISTORICAL_DATA_UNAVAILABLE":
      return { kind: "unavailable", reason: "no-historical-data" };
    case "NOT_FOUND":
      return {
        kind: "unavailable",
        reason: kind === "live" ? "no-run" : "train-not-found",
      };
    default:
      return lookupError("provider-unavailable");
  }
}

export function railCoreProvider(
  transport: RailTransport,
  now = () => new Date(),
): TrainLookupProvider {
  return {
    async lookup(request, signal) {
      const dated = await transport(
        { train: request.trainNumber, date: request.originServiceDate },
        signal,
      );
      if (signal.aborted) return lookupError("cancelled");
      const result = interpret(dated, request, "live", now);
      if (
        result.kind !== "found" ||
        (result.scheduledDeparture && result.scheduledArrival) ||
        !["completed", "running", "unknown"].includes(result.status)
      )
        return result;
      const reference = await transport({ train: request.trainNumber }, signal);
      if (signal.aborted) return lookupError("cancelled");
      const fallback = interpret(reference, request, "schedule", now);
      if (
        fallback.kind !== "found" ||
        fallback.origin.code !== result.origin.code ||
        fallback.destination.code !== result.destination.code
      )
        return result;
      const departure =
        result.scheduledDeparture ?? fallback.scheduledDeparture;
      const arrival = result.scheduledArrival ?? fallback.scheduledArrival;
      if (departure && arrival && arrival.at < departure.at) return result;
      return {
        ...result,
        scheduledDeparture: departure,
        scheduledArrival: arrival,
        // A reference departure does not change the dated arrival comparison.
        arrivalAutoApplyAllowed:
          result.arrivalAutoApplyAllowed && arrival?.basis === "dated-schedule",
      };
    },
  };
}
