import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import {
  headings,
  rowValues,
  specialDutyLabel,
} from "../duty-entry/duty-table.js";
import type { PrintBodyRow } from "./print-pagination.js";
import {
  formatCivilDate,
  formatDuration,
} from "../../../utils/civil-format.js";
import "./print-duty-table.css";

export const printDutyWidths = [
  18, 24, 18, 18, 17, 16, 18, 19, 24, 26, 23, 14, 15, 27,
] as const;
const rowHeight = 7.2;

export function unusedDutySpan(cells: readonly ReactNode[]) {
  let best = { start: 1, width: 0 };
  let current = best;
  for (let i = 1; i <= 7; i++) {
    const width = printDutyWidths[i]!;
    if (cells[i] == null || cells[i] === false || cells[i] === "") {
      current = {
        start: current.width ? current.start : i,
        width: current.width + width,
      };
      if (current.width > best.width) best = current;
    } else {
      current = { start: i + 1, width: 0 };
    }
  }
  return best.width >= printDutyWidths[1] ? best : undefined;
}

export function dutyCellOverflows(
  width: number,
  contentWidth: number,
  height: number,
  mm: number,
) {
  return contentWidth > width + 1 || height > rowHeight * mm + 0.15;
}

export function PrintDutyTable({
  rows,
  onValidation,
}: {
  rows: PrintBodyRow[];
  onValidation: (rows: PrintBodyRow[], errors: string[]) => void;
}) {
  const table = useRef<HTMLTableElement>(null);

  useLayoutEffect(() => {
    const element = table.current;
    if (!element) return;
    const measured = [
      ...element.querySelectorAll<HTMLTableRowElement>(
        "tbody tr[data-duty-row-id]",
      ),
    ];
    function measure() {
      const width = element?.getBoundingClientRect().width;
      if (!width) return;
      const mm = width / 277;
      const errors: string[] = [];
      for (const row of measured) {
        const overflows = (content: HTMLElement) =>
          dutyCellOverflows(
            content.clientWidth,
            content.scrollWidth,
            content.getBoundingClientRect().height,
            mm,
          );
        const cells = [
          ...row.querySelectorAll<HTMLElement>(".otta-print-duty-content"),
        ];
        const label = row.querySelector<HTMLElement>(".otta-print-duty-label");
        const labelOverflows = () => {
          const text = label?.querySelector("span");
          return !!text && overflows(text);
        };
        row.classList.remove("otta-print-duty-compact");
        if (cells.some(overflows) || labelOverflows())
          row.classList.add("otta-print-duty-compact");
        const columns = cells.flatMap((content, column) =>
          overflows(content) ? [headings[column]] : [],
        );
        if (labelOverflows()) columns.push("Train No.");
        if (columns.length)
          errors.push(
            `Duty row ${row.rowIndex - element.tHead!.rows.length + 1} (${row.cells[0]?.textContent}, ID ${row.dataset.dutyRowId}): ${[...new Set(columns)].join(", ")}`,
          );
      }
      onValidation(rows, errors);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const fonts = element.ownerDocument.fonts;
    fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      fonts.removeEventListener("loadingdone", measure);
    };
  }, [rows, onValidation]);

  return (
    <div className="otta-print-duty-frame">
      <table
        ref={table}
        className="otta-print-duty-table"
        aria-label="OT duty register"
      >
        <colgroup>
          {printDutyWidths.map((width, index) => (
            <col key={headings[index]} style={{ width: `${width}mm` }} />
          ))}
        </colgroup>
        <thead>
          <tr className="otta-print-duty-heading">
            {headings.map((heading, index) =>
              index === 2 ? (
                <th key={heading} colSpan={2} scope="colgroup">
                  Station
                </th>
              ) : index !== 3 ? (
                <th key={heading} rowSpan={2} scope="col">
                  {heading}
                </th>
              ) : null,
            )}
          </tr>
          <tr className="otta-print-duty-station">
            <th scope="col" aria-label="Station From">
              From
            </th>
            <th scope="col" aria-label="Station To">
              To
            </th>
          </tr>
          <tr className="otta-print-duty-numbers">
            {headings.map((heading, index) => (
              <td key={heading}>{index || ""}</td>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((item, position) => {
            if (item.kind !== "duty") {
              return (
                <tr key={`${item.kind}-${position}`} data-print-row={item.kind}>
                  {headings.map((heading, column) => (
                    <td key={heading}>
                      {item.kind === "continuation" &&
                        (column === 1
                          ? "Continue"
                          : column === 10
                            ? formatDuration(item.minutes)
                            : null)}
                    </td>
                  ))}
                </tr>
              );
            }
            const { entry, row, index } = item;
            const cells = [
              formatCivilDate(row.dutyDate),
              ...rowValues(entry, row, index, true, false),
            ];
            const label = specialDutyLabel(entry, row);
            const span = label ? unusedDutySpan(cells) : undefined;
            const annotation = label && (
              <span className="otta-print-duty-label">
                <span>{label}</span>
              </span>
            );
            return (
              <tr key={row.id} data-duty-row-id={row.id}>
                {cells.map((cell, column) => {
                  const Cell = column === 0 ? "th" : "td";
                  return (
                    <Cell
                      key={headings[column]}
                      scope={column === 0 ? "row" : undefined}
                    >
                      <div className="otta-print-duty-content">
                        {column === 1 && !span && annotation}
                        {cell}
                      </div>
                      {span && span.start === column && (
                        <div
                          className="otta-print-duty-annotation"
                          style={{ width: `${span.width}mm` }}
                        >
                          {annotation}
                        </div>
                      )}
                    </Cell>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
