import { isCivilDateTime, signedCivilMinutes } from "./civil-time.js";
import type { JourneySigningResult } from "./signing.js";

export type DutyDurationInput = Pick<
  Extract<JourneySigningResult, { ok: true }>,
  "effectiveSignOnAt" | "effectiveSignOffAt"
>;

export type DutyDurationResult =
  | { readonly ok: true; readonly dutyMinutes: number | null }
  | {
      readonly ok: false;
      readonly code: "INVALID_EFFECTIVE_SIGNING_TIMESTAMP";
      readonly field: keyof DutyDurationInput;
    }
  | { readonly ok: false; readonly code: "BACKWARDS_DUTY_INTERVAL" };

export function calculateDutyDuration(
  input: DutyDurationInput,
): DutyDurationResult {
  for (const field of ["effectiveSignOnAt", "effectiveSignOffAt"] as const) {
    const value = input[field];
    if (value !== null && !isCivilDateTime(value))
      return { ok: false, code: "INVALID_EFFECTIVE_SIGNING_TIMESTAMP", field };
  }

  const dutyMinutes = signedCivilMinutes(
    input.effectiveSignOffAt,
    input.effectiveSignOnAt,
  );
  if (dutyMinutes !== null && dutyMinutes < 0)
    return { ok: false, code: "BACKWARDS_DUTY_INTERVAL" };

  return { ok: true, dutyMinutes };
}
