import type {
  CivilDate,
  CivilDateTime,
} from "../../../../../shared/types/ot/common.js";
import { addCivilMinutes, isCivilDate } from "./civil-time.js";
import {
  allocateDailyDuty,
  type DailyAllocationInput,
  type DailyAllocationIssue,
  type DailyAllocationResult,
  type DailyDutyFragment,
} from "./daily-allocation.js";
import {
  calculateDutyDuration,
  type DutyDurationInput,
} from "./duty-duration.js";

type AllocationContext = Pick<
  DailyAllocationInput,
  "journeyId" | "registerPeriod" | "existingRows" | "otherContributions"
>;

type CommonInput = AllocationContext & {
  readonly dutyDate: CivilDate;
  readonly trainNumber: string | null;
  readonly manualDutyMinutes: number | null;
};

type ManualSigning = {
  readonly manualSignOnAt: CivilDateTime | null;
  readonly manualSignOffAt: CivilDateTime | null;
};

export type SpecialDutyInput = CommonInput &
  (
    | (ManualSigning & {
        readonly type: "MAINTENANCE" | "TR" | "LAP" | "OTHER";
        readonly description?: string | null;
      })
    | (DutyDurationInput & {
        readonly type: "IN_ROUTE";
        readonly classification: "full-transit-day" | "partial-day" | "unknown";
      })
  );

type SpecialDutyIssue =
  | DailyAllocationIssue
  | {
      readonly code: "MAINTENANCE_SIGNING_DISCREPANCY";
      readonly effectiveSigningMinutes: number;
    }
  | { readonly code: "MAINTENANCE_BASE_INTERVAL_UNAVAILABLE" }
  | { readonly code: "MANUAL_DURATION_UNALLOCATED" }
  | { readonly code: "AMBIGUOUS_IN_ROUTE_CLASSIFICATION" };

type SpecialDutyFragment = Pick<
  DailyDutyFragment,
  "journeyId" | "date" | "duty" | "existingRow"
>;

export type SpecialDutyResult =
  | {
      readonly ok: true;
      readonly type: SpecialDutyInput["type"];
      readonly dutyDate: CivilDate;
      readonly trainNumber: string | null;
      readonly description: string | null;
      readonly signing: DutyDurationInput &
        ManualSigning & { readonly calculatedSignOffAt: CivilDateTime | null };
      readonly calculatedDutyMinutes: number | null;
      readonly manualDutyMinutes: number | null;
      readonly effectiveDutyMinutes: number | null;
      readonly allocationStatus: "resolved" | "requires-review";
      readonly inPeriod: readonly SpecialDutyFragment[];
      readonly outOfPeriod: readonly SpecialDutyFragment[];
      readonly unmatchedExistingRows: Extract<
        DailyAllocationResult,
        { ok: true }
      >["unmatchedExistingRows"];
      readonly issues: readonly SpecialDutyIssue[];
    }
  | Extract<DailyAllocationResult, { ok: false }>
  | {
      readonly ok: false;
      readonly code:
        | "INVALID_DUTY_DATE"
        | "INVALID_MANUAL_DUTY_MINUTES"
        | "INCOMPATIBLE_ZERO_DUTY_FIELDS"
        | "SPECIAL_DUTY_CALENDAR_OVERFLOW";
    };

const maintenanceMinutes = 480;
const fullDayMinutes = 1440;
const unknownStation = { code: null, name: null };

function fragment({
  journeyId,
  date,
  duty,
  existingRow,
}: DailyDutyFragment): SpecialDutyFragment {
  return { journeyId, date, duty, existingRow };
}

export function calculateSpecialDuty(
  input: SpecialDutyInput,
): SpecialDutyResult {
  const { type, dutyDate, manualDutyMinutes, trainNumber } = input;
  if (!isCivilDate(dutyDate)) return { ok: false, code: "INVALID_DUTY_DATE" };
  if (
    manualDutyMinutes !== null &&
    (!Number.isSafeInteger(manualDutyMinutes) || manualDutyMinutes < 0)
  )
    return { ok: false, code: "INVALID_MANUAL_DUTY_MINUTES" };

  const isZeroDuty = type === "TR" || type === "LAP";
  const manualSignOnAt = type === "IN_ROUTE" ? null : input.manualSignOnAt;
  const manualSignOffAt = type === "IN_ROUTE" ? null : input.manualSignOffAt;
  if (
    isZeroDuty &&
    (trainNumber !== null ||
      manualSignOnAt !== null ||
      manualSignOffAt !== null ||
      (manualDutyMinutes !== null && manualDutyMinutes !== 0))
  )
    return { ok: false, code: "INCOMPATIBLE_ZERO_DUTY_FIELDS" };

  const inputOn =
    type === "IN_ROUTE" ? input.effectiveSignOnAt : manualSignOnAt;
  const inputOff =
    type === "IN_ROUTE" ? input.effectiveSignOffAt : manualSignOffAt;
  const entered = calculateDutyDuration({
    effectiveSignOnAt: inputOn,
    effectiveSignOffAt: inputOff,
  });
  if (!entered.ok) return entered;

  const midnight = `${dutyDate}T00:00`;
  const completeTransit =
    type === "IN_ROUTE" && input.classification === "full-transit-day";
  const issues: SpecialDutyIssue[] = [];
  let calculatedSignOffAt: CivilDateTime | null = null;
  let allocationOn = inputOn;
  let allocationOff = inputOff;
  try {
    if (type === "MAINTENANCE" && inputOn !== null)
      calculatedSignOffAt = addCivilMinutes(inputOn, maintenanceMinutes);
    if (type === "MAINTENANCE") allocationOff = calculatedSignOffAt;
    if (completeTransit || isZeroDuty) {
      allocationOn = midnight;
      allocationOff = completeTransit
        ? addCivilMinutes(midnight, fullDayMinutes)
        : midnight;
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { ok: false, code: "SPECIAL_DUTY_CALENDAR_OVERFLOW" };
  }

  // Explicit full-day confirmation must agree with any supplied signing endpoints.
  const ambiguous =
    type === "IN_ROUTE" &&
    (input.classification === "unknown" ||
      (completeTransit &&
        ((inputOn !== null && inputOn !== allocationOn) ||
          (inputOff !== null && inputOff !== allocationOff))));
  if (ambiguous) {
    issues.push({ code: "AMBIGUOUS_IN_ROUTE_CLASSIFICATION" });
    allocationOn = null;
    allocationOff = null;
  }

  if (type === "MAINTENANCE") {
    if (inputOn === null)
      issues.push({ code: "MAINTENANCE_BASE_INTERVAL_UNAVAILABLE" });
    if (
      entered.dutyMinutes !== null &&
      entered.dutyMinutes !== maintenanceMinutes
    )
      issues.push({
        code: "MAINTENANCE_SIGNING_DISCREPANCY",
        effectiveSigningMinutes: entered.dutyMinutes,
      });
  }
  const allocation = allocateDailyDuty({
    ...input,
    effectiveSignOnAt: allocationOn,
    effectiveSignOffAt: allocationOff,
    fromStation: unknownStation,
    toStation: unknownStation,
    recordedDepartureAt: null,
    recordedArrivalAt: null,
    actualArrivalAt: null,
  });
  if (!allocation.ok) return allocation;
  issues.push(...allocation.issues);

  const calculatedDutyMinutes =
    type === "MAINTENANCE" ? maintenanceMinutes : allocation.totalDutyMinutes;
  // Manual totals do not specify how their difference should be assigned to dates.
  if (
    manualDutyMinutes !== null &&
    (manualDutyMinutes !== calculatedDutyMinutes ||
      allocation.totalDutyMinutes === null)
  )
    issues.push({ code: "MANUAL_DURATION_UNALLOCATED" });

  const blockedTransit =
    type === "IN_ROUTE" &&
    (ambiguous ||
      allocation.issues.some(
        ({ code }) =>
          code === "OVERLAPPING_DUTY_INTERVAL" ||
          code === "POSSIBLE_IN_ROUTE_DUPLICATION",
      ));
  const unmatchedExistingRows = [...allocation.unmatchedExistingRows];
  function project(fragmentRow: DailyDutyFragment): SpecialDutyFragment[] {
    // A confirmed transit day is a date-based contribution, so its synthetic
    // next-midnight boundary must not create an event row in the projection.
    if (!completeTransit || fragmentRow.date === dutyDate)
      return [fragment(fragmentRow)];
    if (fragmentRow.existingRow) {
      unmatchedExistingRows.push(fragmentRow.existingRow);
      issues.push({
        code: "UNMATCHED_EXISTING_ROW",
        date: fragmentRow.date,
        rowId: fragmentRow.existingRow.id,
      });
    }
    return [];
  }
  const inPeriod = allocation.inPeriod.flatMap(project);
  const outOfPeriod = allocation.outOfPeriod.flatMap(project);

  return {
    ok: true,
    type,
    dutyDate,
    trainNumber,
    description: type === "OTHER" ? (input.description ?? null) : null,
    signing: {
      manualSignOnAt,
      manualSignOffAt,
      calculatedSignOffAt,
      effectiveSignOnAt: inputOn,
      effectiveSignOffAt: inputOff ?? calculatedSignOffAt,
    },
    calculatedDutyMinutes,
    manualDutyMinutes,
    effectiveDutyMinutes: blockedTransit
      ? null
      : (manualDutyMinutes ?? calculatedDutyMinutes),
    allocationStatus:
      issues.length || outOfPeriod.length ? "requires-review" : "resolved",
    inPeriod,
    outOfPeriod,
    unmatchedExistingRows,
    issues,
  };
}
