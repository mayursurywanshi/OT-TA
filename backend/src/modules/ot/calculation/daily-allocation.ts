import type {
  CivilDate,
  CivilDateTime,
} from "../../../../../shared/types/ot/common.js";
import type {
  CalendarDutyRow,
  StationDetails,
} from "../../../../../shared/types/ot/duty-entry.js";
import {
  isCivilDate,
  isCivilDateTime,
  nextMidnight,
  signedCivilMinutes,
  toCivilMinutes,
} from "./civil-time.js";
import {
  calculateDutyDuration,
  type DutyDurationInput,
  type DutyDurationResult,
} from "./duty-duration.js";

import { arrivalToleranceMinutes } from "./journey-timings.js";

type ExistingRow = Readonly<Omit<CalendarDutyRow, "overrides" | "rest">> & {
  readonly overrides: Readonly<CalendarDutyRow["overrides"]>;
  readonly rest: Readonly<CalendarDutyRow["rest"]>;
};

export type OtherDutyContribution =
  | {
      readonly kind: "interval";
      readonly journeyId: number;
      readonly from: CivilDateTime;
      readonly to: CivilDateTime;
    }
  | {
      readonly kind: "in-route-row";
      readonly journeyId: number;
      readonly date: CivilDate;
    };

export interface DailyAllocationInput extends DutyDurationInput {
  readonly coverage?: DutyDurationInput;
  readonly includeDates?: readonly CivilDate[];
  readonly journeyId: number;
  readonly trainNumber: string | null;
  readonly fromStation: Readonly<StationDetails>;
  readonly toStation: Readonly<StationDetails>;
  readonly actualDepartureAt?: CivilDateTime | null;
  readonly scheduledDepartureAt?: CivilDateTime | null;
  readonly recordedDepartureAt: CivilDateTime | null;
  readonly recordedArrivalAt: CivilDateTime | null;
  readonly scheduledArrivalAt?: CivilDateTime | null;
  readonly actualArrivalAt: CivilDateTime | null;
  readonly registerPeriod: Readonly<{
    id: number;
    from: CivilDate;
    to: CivilDate;
  }>;
  readonly existingRows?: readonly ExistingRow[];
  readonly otherContributions?: readonly OtherDutyContribution[];
}

export type ProjectedCell<T> =
  | { readonly state: "value"; readonly value: T }
  | {
      readonly state: "unknown" | "not-applicable" | "unresolved";
      readonly value: null;
    };

export interface DailyDutyFragment {
  readonly journeyId: number;
  readonly date: CivilDate;
  readonly duty:
    | { readonly state: "allocated"; readonly minutes: number }
    | { readonly state: "unknown" | "not-applicable"; readonly minutes: null };
  readonly representation: "train-duty" | "in-route";
  readonly trainNumber: ProjectedCell<string>;
  readonly fromStation: ProjectedCell<Readonly<StationDetails>>;
  readonly toStation: ProjectedCell<Readonly<StationDetails>>;
  readonly departure: ProjectedCell<CivilDateTime>;
  readonly arrival: ProjectedCell<CivilDateTime>;
  readonly signOn: ProjectedCell<CivilDateTime>;
  readonly signOff: ProjectedCell<CivilDateTime>;
  readonly existingRow: ExistingRow | null;
}

export type DailyAllocationIssue =
  | {
      readonly code: "ARRIVAL_DATE_MISMATCH";
      readonly recordedDate: CivilDate;
      readonly actualDate: CivilDate;
    }
  | {
      readonly code: "AMBIGUOUS_EXISTING_ROW";
      readonly date: CivilDate;
      readonly rowIds: readonly number[];
    }
  | {
      readonly code: "UNMATCHED_EXISTING_ROW";
      readonly date: CivilDate;
      readonly rowId: number;
    }
  | {
      readonly code: "OVERLAPPING_DUTY_INTERVAL";
      readonly journeyId: number;
      readonly minutes: number;
    }
  | {
      readonly code: "POSSIBLE_IN_ROUTE_DUPLICATION";
      readonly journeyId: number;
      readonly date: CivilDate;
    };

export type DailyAllocationResult =
  | {
      readonly ok: true;
      readonly totalDutyMinutes: number | null;
      readonly inPeriod: readonly DailyDutyFragment[];
      readonly outOfPeriod: readonly DailyDutyFragment[];
      readonly unmatchedExistingRows: readonly ExistingRow[];
      readonly issues: readonly DailyAllocationIssue[];
    }
  | Extract<DutyDurationResult, { ok: false }>
  | {
      readonly ok: false;
      readonly code:
        | "INVALID_REGISTER_PERIOD"
        | "INVALID_JOURNEY_ID"
        | "INVALID_OTHER_CONTRIBUTION";
    }
  | {
      readonly ok: false;
      readonly code: "INVALID_JOURNEY_TIMESTAMP";
      readonly field:
        | "recordedDepartureAt"
        | "recordedArrivalAt"
        | "actualArrivalAt"
        | "actualDepartureAt"
        | "scheduledDepartureAt";
    };

function isId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

function dateOf(value: CivilDateTime | null): CivilDate | null {
  return value === null ? null : value.slice(0, 10);
}

function cell<T>(value: T | null): ProjectedCell<T> {
  return value === null
    ? { state: "unknown", value: null }
    : { state: "value", value };
}

function eventCell<T>(
  value: T | null,
  date: CivilDate,
  eventDate: CivilDate | null,
): ProjectedCell<T> {
  return eventDate !== null && eventDate !== date
    ? { state: "not-applicable", value: null }
    : cell(value);
}

function allocateMinutes(input: DutyDurationInput, total: number | null) {
  const allocations = new Map<CivilDate, number>();
  const { effectiveSignOnAt: on, effectiveSignOffAt: off } = input;
  if (on === null || off === null || total === null) return allocations;
  if (total === 0) {
    allocations.set(on.slice(0, 10), 0);
    return allocations;
  }

  const end = toCivilMinutes(off);
  const endDate = off.slice(0, 10);
  let timestamp = on;
  let cursor = toCivilMinutes(on);
  while (cursor < end) {
    const date = timestamp.slice(0, 10);
    if (date === endDate) {
      allocations.set(date, end - cursor);
      break;
    }
    timestamp = nextMidnight(timestamp);
    const midnight = toCivilMinutes(timestamp);
    allocations.set(date, midnight - cursor);
    cursor = midnight;
  }
  return allocations;
}

function copyRow(row: ExistingRow): ExistingRow {
  return { ...row, overrides: { ...row.overrides }, rest: { ...row.rest } };
}

function associateRows(
  input: DailyAllocationInput,
  dates: ReadonlySet<CivilDate>,
  issues: DailyAllocationIssue[],
) {
  const byDate = new Map<CivilDate, ExistingRow[]>();
  const idCounts = new Map<number, number>();
  const matched = new Map<CivilDate, ExistingRow>();
  const unmatched: ExistingRow[] = [];
  for (const row of input.existingRows ?? []) {
    const group = byDate.get(row.dutyDate);
    if (group) group.push(row);
    else byDate.set(row.dutyDate, [row]);
    idCounts.set(row.id, (idCounts.get(row.id) ?? 0) + 1);
  }
  for (const [date, group] of byDate) {
    const row = group[0]!;
    const ambiguous =
      group.length !== 1 ||
      idCounts.get(row.id) !== 1 ||
      row.dutyEntryId !== input.journeyId ||
      row.registerId !== input.registerPeriod.id ||
      !isId(row.id) ||
      !isCivilDate(date);
    if (ambiguous) {
      issues.push({
        code: "AMBIGUOUS_EXISTING_ROW",
        date,
        rowIds: group.map(({ id }) => id),
      });
      unmatched.push(...group.map(copyRow));
    } else if (
      !dates.has(date) ||
      date < input.registerPeriod.from ||
      date > input.registerPeriod.to
    ) {
      issues.push({ code: "UNMATCHED_EXISTING_ROW", date, rowId: row.id });
      unmatched.push(copyRow(row));
    } else {
      matched.set(date, copyRow(row));
    }
  }
  return { matched, unmatched };
}

export function allocateDailyDuty(
  input: DailyAllocationInput,
): DailyAllocationResult {
  const coverage = input.coverage ?? input;
  const total = calculateDutyDuration(coverage);
  if (!total.ok) return total;
  if (!isId(input.journeyId)) return { ok: false, code: "INVALID_JOURNEY_ID" };
  const { id, from, to } = input.registerPeriod;
  if (!isId(id) || !isCivilDate(from) || !isCivilDate(to) || from > to)
    return { ok: false, code: "INVALID_REGISTER_PERIOD" };
  for (const field of [
    "actualDepartureAt",
    "scheduledDepartureAt",
    "recordedDepartureAt",
    "recordedArrivalAt",
    "actualArrivalAt",
  ] as const) {
    if (input[field] != null && !isCivilDateTime(input[field]))
      return { ok: false, code: "INVALID_JOURNEY_TIMESTAMP", field };
  }

  const issues: DailyAllocationIssue[] = [];
  const allocations = allocateMinutes(coverage, total.dutyMinutes);
  const dateSet = new Set([
    ...allocations.keys(),
    ...(input.includeDates ?? []),
  ]);
  const departureDate = dateOf(
    input.actualDepartureAt ?? input.recordedDepartureAt,
  );
  const originDate =
    departureDate ?? dateOf(input.scheduledDepartureAt ?? null);
  const arrivalDate = dateOf(input.recordedArrivalAt);
  const actualArrivalDate = dateOf(input.actualArrivalAt);
  const signOnDate = dateOf(input.effectiveSignOnAt);
  const signOffDate = dateOf(input.effectiveSignOffAt);
  const arrivalsOnDifferentDates =
    arrivalDate !== null &&
    actualArrivalDate !== null &&
    arrivalDate !== actualArrivalDate;
  // Only a validated scheduled arrival retained by the tolerance rule can
  // project its recorded timestamp on a different, actual event date.
  const arrivalDelay = signedCivilMinutes(
    input.actualArrivalAt,
    input.recordedArrivalAt,
  );
  const actualInterval = signedCivilMinutes(
    input.actualArrivalAt,
    input.recordedDepartureAt,
  );
  const recordedInterval = signedCivilMinutes(
    input.recordedArrivalAt,
    input.recordedDepartureAt,
  );
  const retainedSchedule =
    arrivalsOnDifferentDates &&
    input.scheduledArrivalAt === input.recordedArrivalAt &&
    arrivalDelay !== null &&
    arrivalDelay <= arrivalToleranceMinutes &&
    (actualInterval === null || actualInterval >= 0) &&
    (recordedInterval === null || recordedInterval >= 0);
  const arrivalMismatch = arrivalsOnDifferentDates && !retainedSchedule;
  const arrivalEventDate = retainedSchedule ? actualArrivalDate : arrivalDate;
  for (const date of [originDate, arrivalEventDate, signOnDate, signOffDate]) {
    if (date !== null) dateSet.add(date);
  }
  if (retainedSchedule && (arrivalDate < from || arrivalDate > to))
    dateSet.add(arrivalDate);
  if (arrivalMismatch) {
    dateSet.add(actualArrivalDate);
    issues.push({
      code: "ARRIVAL_DATE_MISMATCH",
      recordedDate: arrivalDate,
      actualDate: actualArrivalDate,
    });
  }

  for (const contribution of input.otherContributions ?? []) {
    if (
      !isId(contribution.journeyId) ||
      contribution.journeyId === input.journeyId
    )
      return { ok: false, code: "INVALID_OTHER_CONTRIBUTION" };
    if (contribution.kind === "in-route-row") {
      if (!isCivilDate(contribution.date))
        return { ok: false, code: "INVALID_OTHER_CONTRIBUTION" };
      if ((allocations.get(contribution.date) ?? 0) > 0)
        issues.push({
          code: "POSSIBLE_IN_ROUTE_DUPLICATION",
          journeyId: contribution.journeyId,
          date: contribution.date,
        });
      continue;
    }
    if (
      !isCivilDateTime(contribution.from) ||
      !isCivilDateTime(contribution.to) ||
      contribution.from > contribution.to
    )
      return { ok: false, code: "INVALID_OTHER_CONTRIBUTION" };
    if (
      coverage.effectiveSignOnAt !== null &&
      coverage.effectiveSignOffAt !== null
    ) {
      const overlap =
        Math.min(
          toCivilMinutes(coverage.effectiveSignOffAt),
          toCivilMinutes(contribution.to),
        ) -
        Math.max(
          toCivilMinutes(coverage.effectiveSignOnAt),
          toCivilMinutes(contribution.from),
        );
      if (overlap > 0)
        issues.push({
          code: "OVERLAPPING_DUTY_INTERVAL",
          journeyId: contribution.journeyId,
          minutes: overlap,
        });
    }
  }

  const { matched, unmatched } = associateRows(input, dateSet, issues);
  const inPeriod: DailyDutyFragment[] = [];
  const outOfPeriod: DailyDutyFragment[] = [];
  for (const date of [...dateSet].sort()) {
    const minutes = allocations.get(date);
    const arrivalCellUnresolved =
      arrivalMismatch && (date === arrivalDate || date === actualArrivalDate);
    const fromStation =
      input.fromStation.code === null && input.fromStation.name === null
        ? null
        : { ...input.fromStation };
    const toStation =
      input.toStation.code === null && input.toStation.name === null
        ? null
        : { ...input.toStation };
    const fragment: DailyDutyFragment = {
      journeyId: input.journeyId,
      date,
      duty:
        minutes === undefined
          ? {
              state: total.dutyMinutes === null ? "unknown" : "not-applicable",
              minutes: null,
            }
          : { state: "allocated", minutes },
      representation:
        minutes === 1440 &&
        departureDate !== null &&
        arrivalEventDate !== null &&
        departureDate < date &&
        date < arrivalEventDate
          ? "in-route"
          : "train-duty",
      trainNumber: cell(input.trainNumber),
      fromStation: eventCell(
        fromStation,
        date,
        originDate ?? signOnDate ?? input.includeDates?.[0] ?? null,
      ),
      toStation: arrivalCellUnresolved
        ? { state: "unresolved", value: null }
        : eventCell(
            toStation,
            date,
            arrivalEventDate ??
              originDate ??
              signOnDate ??
              signOffDate ??
              input.includeDates?.[0] ??
              null,
          ),
      departure: eventCell(
        input.recordedDepartureAt,
        date,
        originDate ?? signOnDate,
      ),
      arrival: arrivalCellUnresolved
        ? { state: "unresolved", value: null }
        : eventCell(
            input.recordedArrivalAt,
            date,
            arrivalEventDate ?? signOffDate,
          ),
      signOn: eventCell(
        input.effectiveSignOnAt,
        date,
        signOnDate ?? departureDate,
      ),
      signOff: eventCell(
        input.effectiveSignOffAt,
        date,
        signOffDate ?? arrivalEventDate,
      ),
      existingRow: matched.get(date) ?? null,
    };
    (date < from || date > to ? outOfPeriod : inPeriod).push(fragment);
  }

  return {
    ok: true,
    totalDutyMinutes: total.dutyMinutes,
    inPeriod,
    outOfPeriod,
    unmatchedExistingRows: unmatched,
    issues,
  };
}
