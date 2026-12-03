import {
  displayedProgressiveMinutes,
  orderedDutyRows,
} from "../duty-entry/duty-table.js";
import type { Entry } from "../duty-entry/duty-form-data.js";

export const printBodyCapacity = 13;
type DutyRow = ReturnType<typeof orderedDutyRows>[number];
export type PrintBodyRow =
  | ({ kind: "duty" } & DutyRow)
  | { kind: "continuation"; minutes: number | null }
  | { kind: "blank" };

export function paginateDuties(entries: Entry[]): PrintBodyRow[][] {
  const rows = orderedDutyRows(entries);
  const pages: PrintBodyRow[][] = [];
  let start = 0;
  do {
    const page: PrintBodyRow[] = [];
    const preceding = rows[start - 1];
    if (preceding) {
      page.push({
        kind: "continuation",
        minutes: displayedProgressiveMinutes(preceding.entry, preceding.row),
      });
    }
    const duties = rows.slice(start, start + printBodyCapacity - page.length);
    page.push(
      ...duties.map((duty): PrintBodyRow => ({ kind: "duty", ...duty })),
    );
    while (page.length < printBodyCapacity) page.push({ kind: "blank" });
    pages.push(page);
    start += duties.length;
  } while (start < rows.length);
  return pages;
}
