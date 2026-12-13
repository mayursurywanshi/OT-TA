import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { formatCivilDate } from "../../../utils/civil-format.js";
import "./print-register-page.css";

export const paperWidth = 297;
export const paperHeight = 210;
export const printHeaderBands = [5, 6, 6, 8] as const;
export const employeeFieldWidths = [67, 54, 56, 48, 52] as const;

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function headerBandOverflows(
  width: number,
  height: number,
  approvedHeight: number,
) {
  // The width supplies the actual rendered scale, including preview zoom.
  return height > (width * approvedHeight) / 277 + 0.1;
}

export type PrintLayoutStatus = "pending" | "valid" | "overflow";

export function PrintRegisterPage({
  record,
  zoom,
  children,
  bodyErrors,
  pageNumber = 1,
  onValidation,
}: {
  record: OtRegister;
  zoom: number;
  children: ReactNode;
  bodyErrors?: readonly string[];
  pageNumber?: number;
  onValidation?: (status: PrintLayoutStatus) => void;
}) {
  const header = useRef<HTMLElement>(null);
  const sheetFrame = useRef<HTMLDivElement>(null);
  const [validation, setValidation] = useState<{
    record: OtRegister;
    status: "valid" | "overflow";
  }>();
  const headerStatus =
    validation?.record === record ? validation.status : "pending";
  const status =
    headerStatus === "overflow" || bodyErrors?.length
      ? "overflow"
      : headerStatus === "valid" && bodyErrors !== undefined
        ? "valid"
        : "pending";

  useEffect(() => {
    onValidation?.(status);
  }, [onValidation, status]);

  useLayoutEffect(() => {
    const frame = sheetFrame.current;
    const sheet = frame?.firstElementChild;
    if (!frame || !sheet) return;
    const observer = new ResizeObserver(([size]) => {
      const height = size?.borderBoxSize[0]?.blockSize;
      if (height) frame.style.setProperty("--otta-sheet-height", `${height}px`);
    });
    observer.observe(sheet, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const bands = Array.from(element.children);
    const fields = bands.at(-1);
    if (!fields) return;
    function measure() {
      if (!element || !fields || !element.getBoundingClientRect().width) return;
      const overflows = (band: Element, index: number) => {
        const { width, height } = band.getBoundingClientRect();
        return headerBandOverflows(width, height, printHeaderBands[index]!);
      };
      fields.classList.remove("otta-print-fields-compact");
      if (overflows(fields, 3))
        fields.classList.add("otta-print-fields-compact");
      const status = bands.some(overflows) ? "overflow" : "valid";
      setValidation((previous) =>
        previous?.record === record && previous.status === status
          ? previous
          : { record, status },
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    bands.forEach((band) => observer.observe(band));
    const fonts = element.ownerDocument.fonts;
    fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      fonts.removeEventListener("loadingdone", measure);
    };
  }, [record]);

  const { employee, period } = record;
  const fields = [
    ["Name", employee.name],
    ["Designation", employee.designation],
    ["A/c or Ticket No.", employee.accountOrTicketNumber],
    ["Headquarters", employee.headquarters],
    ["Shed/Yard", employee.shedOrYard],
  ] as const;
  const monthYear = [
    period.month === null ? "" : months[period.month - 1],
    period.year,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className="otta-print-preview-sheet"
      style={{ "--otta-preview-zoom": zoom / 100 } as CSSProperties}
    >
      {headerStatus === "overflow" && (
        <p role="alert" className="otta-print-layout-error">
          Page {pageNumber}: the register header cannot fit the approved print
          layout. Printing and PDF export require a header that fits.
        </p>
      )}
      {!!bodyErrors?.length && (
        <div role="alert" className="otta-print-layout-error">
          <p>
            Page {pageNumber}: duty values exceed the approved print cells.
            Printing and PDF export require a layout that fits.
          </p>
          <ul>
            {bodyErrors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="otta-print-sheet-frame" ref={sheetFrame}>
        <article
          className="otta-print-sheet"
          aria-label="Overtime duty register paper"
          data-print-layout={status}
          data-print-page={pageNumber}
          style={{ width: `${paperWidth}mm`, minHeight: `${paperHeight}mm` }}
        >
          <div className="otta-print-content">
            <header className="otta-print-header" ref={header}>
              <p
                className="otta-print-period"
                style={{ minHeight: `${printHeaderBands[0]}mm` }}
              >
                Period {formatCivilDate(period.from)} To{" "}
                {formatCivilDate(period.to)}
              </p>
              <div
                className="otta-print-reference-band"
                style={{ minHeight: `${printHeaderBands[1]}mm` }}
              >
                <strong>S. C. Rly.</strong>
                <p className="otta-print-pf">P.F. No. {employee.pfNumber}</p>
                <span>G.R. 9 / C and T. 432-B</span>
              </div>
              <h2 style={{ minHeight: `${printHeaderBands[2]}mm` }}>
                RUNNING STAFF HOURS OF DUTY REGISTER FOR THE MONTH OF
                {monthYear && ` ${monthYear}`}
              </h2>
              <dl
                className="otta-print-fields"
                style={{
                  minHeight: `${printHeaderBands[3]}mm`,
                  gridTemplateColumns: employeeFieldWidths
                    .map((width) => `${width}mm`)
                    .join(" "),
                }}
              >
                {fields.map(([label, value]) => (
                  <div key={label} className="otta-print-field">
                    <dt>{label}</dt>
                    <dd
                      className={
                        ["Name", "Designation", "Headquarters"].includes(label)
                          ? "otta-print-field-value-bold"
                          : undefined
                      }
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </header>
            {children}
          </div>
        </article>
      </div>
    </div>
  );
}
