import type { CivilDate } from "../../../../../shared/types/ot/common.js";
import type { CalendarDutyRow } from "../../../../../shared/types/ot/duty-entry.js";
import { isCivilDate } from "./civil-time.js";
import {
  arrivalToleranceMinutes,
  calculateJourneyTimings,
  type JourneyTimingInput,
  type JourneyTimingResult,
  type LateMemo,
} from "./journey-timings.js";

export type LateMemoRowInput = Readonly<
  Pick<
    CalendarDutyRow,
    | "id"
    | "registerId"
    | "dutyEntryId"
    | "dutyDate"
    | "runningMinutes"
    | "lateMemo"
  >
>;

export interface LateMemoAllocationInput {
  readonly journeyId: number;
  readonly registerPeriod: Readonly<{
    id: number;
    from: CivilDate;
    to: CivilDate;
  }>;
  readonly timings: JourneyTimingInput;
  readonly rows: readonly LateMemoRowInput[];
}

export type LateMemoProjection = Omit<LateMemoRowInput, "lateMemo"> & {
  readonly lateMemoState: LateMemo["state"];
  readonly column8Marker: "Late Memo" | null;
};

export type LateMemoIssue =
  | { readonly code: "AMBIGUOUS_MEMO_ROW"; readonly rowId: number }
  | {
      readonly code:
        | "MISSING_ARRIVAL_ROW"
        | "OUT_OF_PERIOD_ARRIVAL"
        | "MISSING_DEPARTURE_ROW"
        | "OUT_OF_PERIOD_DEPARTURE";
      readonly date: CivilDate;
    };

export type LateMemoAllocationResult =
  | {
      readonly ok: true;
      readonly lateMemo: LateMemo;
      readonly rows: readonly LateMemoProjection[];
      readonly issues: readonly LateMemoIssue[];
    }
  | Extract<JourneyTimingResult, { ok: false }>
  | {
      readonly ok: false;
      readonly code: "INVALID_JOURNEY_ID" | "INVALID_REGISTER_PERIOD";
    };

function positiveId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

export function allocateLateMemo(
  input: LateMemoAllocationInput,
): LateMemoAllocationResult {
  const {
    journeyId,
    registerPeriod: { id: registerId, from, to },
  } = input;
  if (!positiveId(journeyId)) return { ok: false, code: "INVALID_JOURNEY_ID" };
  if (
    !positiveId(registerId) ||
    !isCivilDate(from) ||
    !isCivilDate(to) ||
    from > to
  )
    return { ok: false, code: "INVALID_REGISTER_PERIOD" };
  const timing = calculateJourneyTimings(input.timings);
  if (!timing.ok) return timing;
  const { lateMemo } = timing;

  const idCounts = new Map<number, number>();
  const dateCounts = new Map<CivilDate, number>();
  const journeyRows = input.rows.filter((row) => row.dutyEntryId === journeyId);
  for (const row of input.rows)
    idCounts.set(row.id, (idCounts.get(row.id) ?? 0) + 1);
  for (const row of journeyRows)
    dateCounts.set(row.dutyDate, (dateCounts.get(row.dutyDate) ?? 0) + 1);

  const memoDate = lateMemo.date;
  const memoInPeriod = memoDate !== null && memoDate >= from && memoDate <= to;
  const issues: LateMemoIssue[] = [];
  const rows: LateMemoProjection[] = [];
  for (const row of journeyRows) {
    if (
      row.registerId !== registerId ||
      !positiveId(row.id) ||
      !isCivilDate(row.dutyDate) ||
      row.dutyDate < from ||
      row.dutyDate > to ||
      idCounts.get(row.id) !== 1 ||
      dateCounts.get(row.dutyDate) !== 1
    ) {
      issues.push({ code: "AMBIGUOUS_MEMO_ROW", rowId: row.id });
      continue;
    }
    const required = memoInPeriod && row.dutyDate === memoDate;
    rows.push({
      id: row.id,
      registerId: row.registerId,
      dutyEntryId: row.dutyEntryId,
      dutyDate: row.dutyDate,
      runningMinutes: row.runningMinutes,
      lateMemoState: required
        ? "required"
        : lateMemo.state === "unknown"
          ? "unknown"
          : "not-required",
      column8Marker: required ? "Late Memo" : null,
    });
  }
  if (memoDate !== null) {
    const arrival =
      timing.arrivalDelayMinutes !== null &&
      timing.arrivalDelayMinutes > arrivalToleranceMinutes;
    if (!memoInPeriod)
      issues.push({
        code: arrival ? "OUT_OF_PERIOD_ARRIVAL" : "OUT_OF_PERIOD_DEPARTURE",
        date: memoDate,
      });
    else if (!journeyRows.some((row) => row.dutyDate === memoDate))
      issues.push({
        code: arrival ? "MISSING_ARRIVAL_ROW" : "MISSING_DEPARTURE_ROW",
        date: memoDate,
      });
  }
  return { ok: true, lateMemo, rows, issues };
}
