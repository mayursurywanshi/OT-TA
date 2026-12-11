import { z } from "zod";
import type {
  TrainLookupRequest,
  TrainLookupResult,
} from "../../../../../shared/types/train/online-lookup.js";
import { trainLookupResult } from "../../../../../shared/validations/train/online-lookup.js";
import { arrivalToleranceMinutes } from "../../ot/calculation/journey-timings.js";
import { lookupError } from "./provider.js";

const stop = z.object({
  stop_type: z.string(),
  station_code: z.string(),
  station_name: z.string(),
  scheduled_departure: z.unknown().optional(),
  scheduled_arrival: z.unknown().optional(),
  actual_departure: z.unknown().optional(),
  actual_arrival: z.unknown().optional(),
  departure_time: z.unknown().optional(),
  arrival_time: z.unknown().optional(),
  day: z.unknown().optional(),
  timing_basis: z.unknown().optional(),
  has_departed: z.unknown().optional(),
  has_arrived: z.unknown().optional(),
  is_diverted: z.unknown().optional(),
});
const train = z.object({
  train_number: z.string(),
  train_name: z.string(),
  source_station_code: z.string(),
  destination_station_code: z.string(),
  journey_date: z.unknown().optional(),
  status: z.unknown().optional(),
  freshness: z.unknown().optional(),
  rescheduled_minutes: z.unknown().optional(),
  cancellation: z
    .object({
      status: z.unknown().optional(),
      fully_cancelled: z.unknown().optional(),
    })
    .optional(),
  stations: z.unknown().optional(),
  stops: z.unknown().optional(),
});

const providerTimestamp = z.iso.datetime({ offset: true });
const providerFreshness = z.object({
  state: z.string().optional(),
});

function timing(value: unknown) {
  const parsed = providerTimestamp.safeParse(value);
  if (!parsed.success) return null;
  const raw = Date.parse(parsed.data);
  if (!Number.isFinite(raw)) return null;
  return { raw, at: new Date(raw + 19_800_000).toISOString().slice(0, 16) };
}

function referenceTime(date: string, day: unknown, clock: unknown) {
  if (
    typeof day !== "number" ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 14 ||
    typeof clock !== "string" ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock)
  )
    return null;
  const local = new Date(
    Date.parse(date + "T00:00:00Z") + (day - 1) * 86_400_000,
  );
  return timing(local.toISOString().slice(0, 10) + "T" + clock + ":00+05:30");
}

export function normalizeRailCore(
  payload: unknown,
  request: TrainLookupRequest,
  kind: "live" | "schedule",
  retrievedAt: string,
): TrainLookupResult {
  const parsed = train.safeParse(payload);
  if (!parsed.success) return lookupError("invalid-response");
  const data = parsed.data;
  const stations = kind === "live" ? data.stations : data.stops;
  const otherStations = kind === "live" ? data.stops : data.stations;
  if (!Array.isArray(stations) || stations.length > 1000)
    return lookupError("invalid-response");

  let from: z.infer<typeof stop> | undefined;
  let to: z.infer<typeof stop> | undefined;
  let diverted = false;
  for (const list of [stations, otherStations]) {
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length > 1000)
      return lookupError("invalid-response");
    for (const item of list) {
      if (
        !item ||
        typeof item.stop_type !== "string" ||
        typeof item.station_code !== "string" ||
        typeof item.station_name !== "string"
      )
        return lookupError("invalid-response");
      if (list !== stations) continue;
      diverted ||= item.is_diverted === true;
      if (item.stop_type !== "ORIGIN" && item.stop_type !== "DESTINATION")
        continue;
      const terminus = stop.safeParse(item);
      if (!terminus.success) return lookupError("invalid-response");
      if (item.stop_type === "ORIGIN") {
        if (from) return lookupError("invalid-response");
        from = terminus.data;
      } else {
        if (to) return lookupError("invalid-response");
        to = terminus.data;
      }
    }
  }
  if (
    data.train_number !== request.trainNumber ||
    (kind === "live" && data.journey_date !== request.originServiceDate) ||
    !from ||
    !to ||
    from.station_code !== data.source_station_code ||
    to.station_code !== data.destination_station_code ||
    from.station_code === to.station_code
  )
    return lookupError("invalid-response");

  const live = kind === "live";
  const sd = live
    ? timing(from.scheduled_departure)
    : referenceTime(request.originServiceDate, from.day, from.departure_time);
  const sa = live
    ? timing(to.scheduled_arrival)
    : referenceTime(request.originServiceDate, to.day, to.arrival_time);
  const acceptsDeparture =
    live && from.timing_basis === "reported" && from.has_departed === true;
  const acceptsArrival =
    live && to.timing_basis === "reported" && to.has_arrived === true;
  const ad = acceptsDeparture ? timing(from.actual_departure) : null;
  const aa = acceptsArrival ? timing(to.actual_arrival) : null;
  if (
    (live &&
      ((from.scheduled_departure != null && !sd) ||
        (to.scheduled_arrival != null && !sa))) ||
    (acceptsDeparture && from.actual_departure != null && !ad) ||
    (acceptsArrival && to.actual_arrival != null && !aa) ||
    (sd && sd.at.slice(0, 10) !== request.originServiceDate) ||
    (sd && sa && sa.raw < sd.raw) ||
    (ad && aa && aa.raw < ad.raw)
  )
    return lookupError("invalid-response");
  const raw = sa && aa ? aa.raw - sa.raw : null;
  const minute =
    sa && aa ? Math.floor(aa.raw / 60_000) - Math.floor(sa.raw / 60_000) : null;
  const boundary =
    raw !== null &&
    minute !== null &&
    raw > arrivalToleranceMinutes * 60_000 !== minute > arrivalToleranceMinutes;
  const midnight = !!(
    sa &&
    aa &&
    minute !== null &&
    minute <= arrivalToleranceMinutes &&
    sa.at.slice(0, 10) !== aa.at.slice(0, 10)
  );
  const shortTerminated = ["SHORT_TERMINATED", "SHORT-TERMINATED"].some(
    (status) => status === data.status || status === data.cancellation?.status,
  );
  const status = shortTerminated
    ? "short-terminated"
    : data.cancellation?.fully_cancelled === true ||
        ["CANCELLED", "PARTIALLY_CANCELLED"].includes(
          String(data.cancellation?.status),
        ) ||
        data.status === "CANCELLED"
      ? "cancelled"
      : data.status === "DIVERTED" || diverted
        ? "diverted"
        : data.status === "RESCHEDULED" ||
            (typeof data.rescheduled_minutes === "number" &&
              data.rescheduled_minutes !== 0)
          ? "rescheduled"
          : data.status === "COMPLETED"
            ? "completed"
            : data.status === "RUNNING"
              ? "running"
              : "unknown";
  const freshness = live
    ? providerFreshness.safeParse(data.freshness)
    : undefined;
  const sourceStale =
    freshness?.success && freshness.data.state?.toLowerCase() === "stale";
  const basis = live ? "dated-schedule" : "reference-timetable";
  const result = trainLookupResult.safeParse({
    kind: "found",
    trainNumber: data.train_number,
    trainName: data.train_name,
    originServiceDate: request.originServiceDate,
    origin: {
      role: "origin",
      code: from.station_code,
      name: from.station_name,
    },
    destination: {
      role: "destination",
      code: to.station_code,
      name: to.station_name,
    },
    scheduledDeparture: sd && { at: sd.at, basis },
    scheduledArrival: sa && { at: sa.at, basis },
    actualDeparture: ad && { at: ad.at, basis: "reported" },
    actualArrival: aa && { at: aa.at, basis: "reported" },
    actualCompleteness:
      ad && aa ? "complete" : ad || aa ? "partial" : "unavailable",
    status,
    provider: "railcore",
    retrievedAt,
    ...(sourceStale && { sourceStale: true }),
    arrivalBoundaryReviewRequired: boundary,
    arrivalDateReviewRequired: midnight,
    arrivalAutoApplyAllowed:
      live && !!(sa && aa) && status === "completed" && !boundary,
    arrivalDelay:
      raw !== null && minute !== null
        ? { rawMilliseconds: raw, normalizedMinutes: minute }
        : null,
  });
  return result.success ? result.data : lookupError("invalid-response");
}
