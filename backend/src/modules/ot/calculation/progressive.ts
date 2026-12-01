import type {
  CalendarDutyRow,
  DutyType,
} from "../../../../../shared/types/ot/duty-entry.js";
import { dutyTypes } from "../../../../../shared/validations/ot/duty-entry.js";
import { isCivilDate } from "./civil-time.js";

export type ProgressiveDutyRow = Readonly<
  Pick<
    CalendarDutyRow,
    | "id"
    | "registerId"
    | "dutyEntryId"
    | "dutyDate"
    | "order"
    | "calculatedDutyMinutes"
  >
> & {
  readonly type: DutyType;
  readonly overrides: Readonly<CalendarDutyRow["overrides"]>;
  readonly contribution: "resolved" | "unresolved" | "overlapping";
};

export interface ProgressiveHoursInput {
  readonly registerId: number;
  readonly openingBalanceMinutes?: number;
  readonly rows: readonly ProgressiveDutyRow[];
}

export interface ProgressiveHoursRow {
  readonly row: ProgressiveDutyRow;
  readonly effectiveDutyMinutes: number | null;
  readonly calculatedProgressiveMinutes: number | null;
  readonly effectiveProgressiveMinutes: number | null;
}

export type ProgressiveHoursResult =
  | {
      readonly ok: true;
      readonly rows: readonly ProgressiveHoursRow[];
      readonly closingBalanceMinutes: number | null;
    }
  | {
      readonly ok: false;
      readonly code: "INVALID_REGISTER_ID" | "INVALID_OPENING_BALANCE";
    }
  | {
      readonly ok: false;
      readonly code:
        | "INVALID_ROW_IDENTITY"
        | "DUPLICATE_ROW_ID"
        | "DUPLICATE_DUTY_DATE"
        | "REGISTER_MISMATCH"
        | "INVALID_ROW_MINUTES"
        | "INCOMPATIBLE_ZERO_DUTY_MINUTES"
        | "UNRESOLVED_CONTRIBUTION"
        | "OVERLAPPING_CONTRIBUTION"
        | "INVALID_CONTRIBUTION_STATE"
        | "PROGRESSIVE_OVERFLOW";
      readonly rowId: number;
    };

function isNonnegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isZeroDuty(row: ProgressiveDutyRow): boolean {
  return row.type === "TR" || row.type === "LAP";
}

export function calculateProgressiveHours(
  input: ProgressiveHoursInput,
): ProgressiveHoursResult {
  if (!isId(input.registerId))
    return { ok: false, code: "INVALID_REGISTER_ID" };
  const opening =
    input.openingBalanceMinutes === undefined ? 0 : input.openingBalanceMinutes;
  if (!isNonnegativeInteger(opening))
    return { ok: false, code: "INVALID_OPENING_BALANCE" };

  const seen = new Set<number>();
  const dutyDates = new Set<string>();
  for (const row of input.rows) {
    const rowId = row.id;
    if (
      !isId(rowId) ||
      !isId(row.registerId) ||
      !isId(row.dutyEntryId) ||
      !isCivilDate(row.dutyDate) ||
      !isNonnegativeInteger(row.order) ||
      !dutyTypes.safeParse(row.type).success
    )
      return { ok: false, code: "INVALID_ROW_IDENTITY", rowId };
    if (row.registerId !== input.registerId)
      return { ok: false, code: "REGISTER_MISMATCH", rowId };
    if (seen.has(rowId)) return { ok: false, code: "DUPLICATE_ROW_ID", rowId };
    seen.add(rowId);
    const dutyDateKey = `${row.dutyEntryId}:${row.dutyDate}`;
    if (dutyDates.has(dutyDateKey))
      return { ok: false, code: "DUPLICATE_DUTY_DATE", rowId };
    dutyDates.add(dutyDateKey);

    if (row.contribution === "unresolved")
      return { ok: false, code: "UNRESOLVED_CONTRIBUTION", rowId };
    if (row.contribution === "overlapping")
      return { ok: false, code: "OVERLAPPING_CONTRIBUTION", rowId };
    if (row.contribution !== "resolved")
      return { ok: false, code: "INVALID_CONTRIBUTION_STATE", rowId };

    const { dutyMinutes, progressiveMinutes } = row.overrides;
    const values = [row.calculatedDutyMinutes, dutyMinutes, progressiveMinutes];
    if (values.some((value) => value !== null && !isNonnegativeInteger(value)))
      return { ok: false, code: "INVALID_ROW_MINUTES", rowId };
    if (
      isZeroDuty(row) &&
      ((row.calculatedDutyMinutes ?? 0) !== 0 || (dutyMinutes ?? 0) !== 0)
    )
      return { ok: false, code: "INCOMPATIBLE_ZERO_DUTY_MINUTES", rowId };
  }

  const ordered = [...input.rows].sort((left, right) => {
    if (left.dutyDate !== right.dutyDate)
      return left.dutyDate < right.dutyDate ? -1 : 1;
    return left.order - right.order || left.id - right.id;
  });
  const rows: ProgressiveHoursRow[] = [];
  let balance: number | null = opening;
  for (const row of ordered) {
    const effectiveDutyMinutes = isZeroDuty(row)
      ? 0
      : (row.overrides.dutyMinutes ?? row.calculatedDutyMinutes);
    const calculated: number | null =
      balance !== null && effectiveDutyMinutes !== null
        ? balance + effectiveDutyMinutes
        : null;
    if (calculated !== null && !Number.isSafeInteger(calculated))
      return { ok: false, code: "PROGRESSIVE_OVERFLOW", rowId: row.id };

    balance = row.overrides.progressiveMinutes ?? calculated;
    rows.push({
      row: { ...row, overrides: { ...row.overrides } },
      effectiveDutyMinutes,
      calculatedProgressiveMinutes: calculated,
      effectiveProgressiveMinutes: balance,
    });
  }
  return { ok: true, rows, closingBalanceMinutes: balance };
}
