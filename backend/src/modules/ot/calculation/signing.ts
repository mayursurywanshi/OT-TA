import type { CivilDateTime } from "../../../../../shared/types/ot/common.js";
import {
  addCivilMinutes,
  isCivilDateTime,
  signedCivilMinutes,
} from "./civil-time.js";

export interface JourneySigningInput {
  readonly scheduledDepartureAt: CivilDateTime | null;
  readonly recordedArrivalAt: CivilDateTime | null;
  readonly manualSignOnAt: CivilDateTime | null;
  readonly manualSignOffAt: CivilDateTime | null;
}

export type JourneySigningResult =
  | {
      readonly ok: true;
      readonly calculatedSignOnAt: CivilDateTime | null;
      readonly calculatedSignOffAt: CivilDateTime | null;
      readonly manualSignOnAt: CivilDateTime | null;
      readonly manualSignOffAt: CivilDateTime | null;
      readonly effectiveSignOnAt: CivilDateTime | null;
      readonly effectiveSignOffAt: CivilDateTime | null;
    }
  | {
      readonly ok: false;
      readonly code: "INVALID_SIGNING_TIMESTAMP";
      readonly field: keyof JourneySigningInput;
    }
  | {
      readonly ok: false;
      readonly code: "SIGNING_CALENDAR_OVERFLOW";
      readonly field: "scheduledDepartureAt" | "recordedArrivalAt";
    }
  | {
      readonly ok: false;
      readonly code: "BACKWARDS_EFFECTIVE_SIGNING_INTERVAL";
    };

const signingFields = [
  "scheduledDepartureAt",
  "recordedArrivalAt",
  "manualSignOnAt",
  "manualSignOffAt",
] as const;
const signingOffsetMinutes = 60;

export function calculateJourneySigning(
  input: JourneySigningInput,
): JourneySigningResult {
  for (const field of signingFields) {
    const value = input[field];
    if (value !== null && !isCivilDateTime(value))
      return { ok: false, code: "INVALID_SIGNING_TIMESTAMP", field };
  }

  const {
    scheduledDepartureAt,
    recordedArrivalAt,
    manualSignOnAt,
    manualSignOffAt,
  } = input;
  let calculatedSignOnAt: CivilDateTime | null = null;
  let calculatedSignOffAt: CivilDateTime | null = null;
  let recordedField: "scheduledDepartureAt" | "recordedArrivalAt" =
    "scheduledDepartureAt";
  try {
    if (scheduledDepartureAt !== null)
      calculatedSignOnAt = addCivilMinutes(
        scheduledDepartureAt,
        -signingOffsetMinutes,
      );
    recordedField = "recordedArrivalAt";
    if (recordedArrivalAt !== null)
      calculatedSignOffAt = addCivilMinutes(
        recordedArrivalAt,
        signingOffsetMinutes,
      );
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return {
      ok: false,
      code: "SIGNING_CALENDAR_OVERFLOW",
      field: recordedField,
    };
  }

  const effectiveSignOnAt = manualSignOnAt ?? calculatedSignOnAt;
  const effectiveSignOffAt = manualSignOffAt ?? calculatedSignOffAt;
  const interval = signedCivilMinutes(effectiveSignOffAt, effectiveSignOnAt);
  if (interval !== null && interval < 0)
    return { ok: false, code: "BACKWARDS_EFFECTIVE_SIGNING_INTERVAL" };

  return {
    ok: true,
    calculatedSignOnAt,
    calculatedSignOffAt,
    manualSignOnAt,
    manualSignOffAt,
    effectiveSignOnAt,
    effectiveSignOffAt,
  };
}
