import type {
  CalendarDutyRow,
  RestInformation,
} from "../../../../../shared/types/ot/duty-entry.js";
import { isCivilDate } from "./civil-time.js";

export type RestRowIdentity = Readonly<
  Pick<CalendarDutyRow, "id" | "registerId" | "dutyEntryId" | "dutyDate">
>;
export type ManualRestFields = Readonly<RestInformation>;
export type SavedRestRow = RestRowIdentity & {
  readonly rest: ManualRestFields;
};

export type RestValidationResult =
  | { readonly ok: true; readonly rest: ManualRestFields }
  | {
      readonly ok: false;
      readonly code: "INVALID_REST_FIELD";
      readonly field: keyof RestInformation;
    };

export function validateRestFields(
  rest: ManualRestFields,
): RestValidationResult {
  for (const field of [
    "outStationMinutes",
    "homeStationMinutes",
    "periodicMinutes",
  ] as const) {
    const minutes = rest[field];
    if (minutes !== null && (!Number.isSafeInteger(minutes) || minutes < 0))
      return { ok: false, code: "INVALID_REST_FIELD", field };
  }
  if (rest.nightInBed !== null && typeof rest.nightInBed !== "boolean")
    return { ok: false, code: "INVALID_REST_FIELD", field: "nightInBed" };
  if (
    rest.periodicNote !== null &&
    (typeof rest.periodicNote !== "string" || rest.periodicNote.length > 240)
  )
    return { ok: false, code: "INVALID_REST_FIELD", field: "periodicNote" };
  return { ok: true, rest: { ...rest } };
}

export interface RestPreservationInput {
  readonly registerId: number;
  readonly existingRows: readonly SavedRestRow[];
  readonly recalculatedRows: readonly RestRowIdentity[];
}

export type RestAssociationIssue = {
  readonly code: "AMBIGUOUS_ROW_ASSOCIATION" | "UNMATCHED_REST_ROW";
  readonly rowId: number;
};

export type RestPreservationResult =
  | {
      readonly ok: true;
      readonly rows: readonly (RestRowIdentity & {
        readonly rest: ManualRestFields | null;
      })[];
      readonly unmatched: readonly SavedRestRow[];
      readonly issues: readonly RestAssociationIssue[];
    }
  | (Extract<RestValidationResult, { ok: false }> & { readonly rowId: number })
  | { readonly ok: false; readonly code: "INVALID_REGISTER_ID" };

function positiveId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

function rowDateKey(row: RestRowIdentity) {
  return `${row.dutyEntryId}:${row.dutyDate}`;
}

function repeatedKeys(
  rows: readonly RestRowIdentity[],
  key: (row: RestRowIdentity) => string | number,
) {
  const seen = new Set<string | number>();
  const repeated = new Set<string | number>();
  for (const row of rows) {
    const value = key(row);
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return repeated;
}

export function preserveRestFields(
  input: RestPreservationInput,
): RestPreservationResult {
  const { registerId, existingRows, recalculatedRows } = input;
  if (!positiveId(registerId))
    return { ok: false, code: "INVALID_REGISTER_ID" };

  for (const row of existingRows) {
    const result = validateRestFields(row.rest);
    if (!result.ok) return { ...result, rowId: row.id };
  }
  const before = new Map(existingRows.map((row) => [row.id, row]));
  const duplicateOldIds = repeatedKeys(existingRows, (row) => row.id);
  const duplicateNewIds = repeatedKeys(recalculatedRows, (row) => row.id);
  const duplicateOldDates = repeatedKeys(existingRows, rowDateKey);
  const duplicateNewDates = repeatedKeys(recalculatedRows, rowDateKey);
  const valid = (row: RestRowIdentity) =>
    row.registerId === registerId &&
    positiveId(row.id) &&
    positiveId(row.dutyEntryId) &&
    isCivilDate(row.dutyDate);
  const matched = new Set<number>();
  const ambiguous = new Set<number>();
  const rows = recalculatedRows.map((row) => {
    const original = before.get(row.id);
    if (
      !valid(row) ||
      duplicateNewIds.has(row.id) ||
      duplicateNewDates.has(rowDateKey(row)) ||
      (original &&
        (!valid(original) ||
          duplicateOldIds.has(row.id) ||
          duplicateOldDates.has(rowDateKey(original)) ||
          rowDateKey(original) !== rowDateKey(row)))
    ) {
      ambiguous.add(row.id);
      return { ...row, rest: null };
    }
    if (!original) return { ...row, rest: null };
    matched.add(row.id);
    return { ...row, rest: { ...original.rest } };
  });

  const unmatched = existingRows
    .filter((row) => !matched.has(row.id))
    .map((row) => {
      if (
        !valid(row) ||
        duplicateOldIds.has(row.id) ||
        duplicateOldDates.has(rowDateKey(row))
      )
        ambiguous.add(row.id);
      return { ...row, rest: { ...row.rest } };
    });
  const issues: RestAssociationIssue[] = [...ambiguous].map((rowId) => ({
    code: "AMBIGUOUS_ROW_ASSOCIATION",
    rowId,
  }));
  for (const { id } of unmatched)
    if (!ambiguous.has(id))
      issues.push({ code: "UNMATCHED_REST_ROW", rowId: id });
  return { ok: true, rows, unmatched, issues };
}
