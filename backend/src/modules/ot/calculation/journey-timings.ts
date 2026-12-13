import type {
  CivilDate,
  CivilDateTime,
} from "../../../../../shared/types/ot/common.js";
import { isCivilDateTime, signedCivilMinutes } from "./civil-time.js";

export interface JourneyTimingInput {
  readonly scheduledDepartureAt: CivilDateTime | null;
  readonly actualDepartureAt: CivilDateTime | null;
  readonly manualDepartureAt?: CivilDateTime | null;
  readonly scheduledArrivalAt: CivilDateTime | null;
  readonly actualArrivalAt: CivilDateTime | null;
}

export type LateMemo =
  | { readonly state: "required"; readonly date: CivilDate }
  | { readonly state: "not-required" | "unknown"; readonly date: null };

export type JourneyTimingResult =
  | {
      readonly ok: true;
      readonly recordedDepartureAt: CivilDateTime | null;
      readonly recordedArrivalAt: CivilDateTime | null;
      readonly departureDelayMinutes: number | null;
      readonly arrivalDelayMinutes: number | null;
      readonly lateMemo: LateMemo;
    }
  | {
      readonly ok: false;
      readonly code: "INVALID_SOURCE_TIMESTAMP" | "BACKWARDS_SOURCE_INTERVAL";
      readonly field: keyof JourneyTimingInput;
    }
  | { readonly ok: false; readonly code: "BACKWARDS_RECORDED_INTERVAL" };

const sourceFields = [
  "scheduledDepartureAt",
  "actualDepartureAt",
  "manualDepartureAt",
  "scheduledArrivalAt",
  "actualArrivalAt",
] as const;
export const arrivalToleranceMinutes = 15;
export const departureReviewMinutes = 60;

export function calculateJourneyTimings(
  input: JourneyTimingInput,
): JourneyTimingResult {
  for (const field of sourceFields) {
    const value = input[field];
    if (value != null && !isCivilDateTime(value))
      return { ok: false, code: "INVALID_SOURCE_TIMESTAMP", field };
  }

  const {
    scheduledDepartureAt,
    actualDepartureAt,
    scheduledArrivalAt,
    actualArrivalAt,
  } = input;
  const sourceIntervals = [
    ["scheduledArrivalAt", scheduledArrivalAt, scheduledDepartureAt],
    ["actualArrivalAt", actualArrivalAt, actualDepartureAt],
  ] as const;
  for (const [field, arrival, departure] of sourceIntervals) {
    const difference = signedCivilMinutes(arrival, departure);
    if (difference !== null && difference < 0)
      return { ok: false, code: "BACKWARDS_SOURCE_INTERVAL", field };
  }

  const departureDelayMinutes = signedCivilMinutes(
    actualDepartureAt,
    scheduledDepartureAt,
  );
  const arrivalDelayMinutes = signedCivilMinutes(
    actualArrivalAt,
    scheduledArrivalAt,
  );
  const lateMemo: LateMemo = {
    state: arrivalDelayMinutes === null ? "unknown" : "not-required",
    date: null,
  };
  const recordedDepartureAt =
    input.manualDepartureAt ?? scheduledDepartureAt ?? actualDepartureAt;
  const recordedArrivalAt =
    arrivalDelayMinutes !== null &&
    arrivalDelayMinutes <= arrivalToleranceMinutes
      ? scheduledArrivalAt
      : actualArrivalAt;

  const recordedInterval = signedCivilMinutes(
    recordedArrivalAt,
    recordedDepartureAt,
  );
  if (recordedInterval !== null && recordedInterval < 0)
    return { ok: false, code: "BACKWARDS_RECORDED_INTERVAL" };

  return {
    ok: true,
    recordedDepartureAt,
    recordedArrivalAt,
    departureDelayMinutes,
    arrivalDelayMinutes,
    lateMemo,
  };
}
