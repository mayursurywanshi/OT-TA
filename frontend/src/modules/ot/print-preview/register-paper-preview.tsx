import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, Typography } from "@mui/material";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import {
  formatCivilDate,
  formatCivilDateTime,
} from "../../../utils/civil-format.js";
import { PrintDutyTable } from "./print-duty-table.js";
import { paginateDuties, type PrintBodyRow } from "./print-pagination.js";
import type { PrintLayoutStatus } from "./print-register-page.js";
import { dutyLabels } from "../duty-entry/duty-form-data.js";
import type { Entry } from "../duty-entry/duty-form-data.js";

import { paperWidth, PrintRegisterPage } from "./print-register-page.js";
const pxPerMm = 96 / 25.4;

export function fitPaperWidth(width: number) {
  return Math.max(
    1,
    Math.min(200, Math.floor((width / (paperWidth * pxPerMm)) * 100)),
  );
}

export function stepZoom(scale: number, step: -1 | 1) {
  return Math.min(200, Math.max(50, scale + step * 25));
}

export function RegisterPaperPreview({
  record,
  entries,
  zoom,
  onValidation,
}: {
  record: OtRegister;
  entries: Entry[];
  zoom: number;
  onValidation?: (status: PrintLayoutStatus, pages: number) => void;
}) {
  const document = useMemo(
    () => ({ record, pages: paginateDuties(entries) }),
    [record, entries],
  );
  const [validation, setValidation] = useState<{
    document: typeof document;
    pages: Partial<Record<number, PrintLayoutStatus>>;
  }>();
  const statuses = validation?.document === document ? validation.pages : {};
  const status = document.pages.some(
    (_, index) => statuses[index] === "overflow",
  )
    ? "overflow"
    : document.pages.every((_, index) => statuses[index] === "valid")
      ? "valid"
      : "pending";
  useEffect(() => {
    onValidation?.(status, document.pages.length);
  }, [document, onValidation, status]);
  const withoutRows = entries.filter((entry) => !entry.rows.length);
  return (
    <div className="otta-print-document" data-print-document-layout={status}>
      {document.pages.map((rows, index) => (
        <PaperPage
          key={index}
          record={record}
          rows={rows}
          zoom={zoom}
          pageNumber={index + 1}
          onValidation={(status) =>
            setValidation((previous) => {
              const pages =
                previous?.document === document ? previous.pages : {};
              return pages[index] === status
                ? previous
                : { document, pages: { ...pages, [index]: status } };
            })
          }
        />
      ))}
      {document.pages[0]?.[0]?.kind === "blank" && (
        <Typography>No duty rows have been recorded.</Typography>
      )}
      {withoutRows.length > 0 && (
        <Box component="section" sx={{ mt: 2 }}>
          <Typography component="h3" variant="body2" sx={{ fontWeight: 700 }}>
            Entries without saved duty rows
          </Typography>
          <Box component="ul">
            {withoutRows.map((entry) => {
              const { train, timings, overrides } = entry;
              return (
                <li key={entry.id}>
                  {[
                    formatCivilDate(entry.dutyDate),
                    dutyLabels[entry.type],
                    entry.description,
                    train.number,
                    train.name,
                    [train.from.code, train.from.name]
                      .filter(Boolean)
                      .join(" "),
                    [train.to.code, train.to.name].filter(Boolean).join(" "),
                    ...(
                      [
                        [
                          "Departure",
                          timings.recordedDepartureAt ??
                            timings.actualDepartureAt,
                        ],
                        [
                          "Arrival",
                          timings.recordedArrivalAt ?? timings.actualArrivalAt,
                        ],
                        [
                          "Signing on",
                          overrides.signOnAt ?? timings.calculatedSignOnAt,
                        ],
                        [
                          "Signing off",
                          overrides.signOffAt ?? timings.calculatedSignOffAt,
                        ],
                      ] as const
                    ).flatMap(([label, value]) =>
                      value ? [`${label} ${formatCivilDateTime(value)}`] : [],
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </li>
              );
            })}
          </Box>
        </Box>
      )}
    </div>
  );
}

function PaperPage({
  record,
  rows,
  zoom,
  pageNumber,
  onValidation,
}: {
  record: OtRegister;
  rows: PrintBodyRow[];
  zoom: number;
  pageNumber: number;
  onValidation: (status: PrintLayoutStatus) => void;
}) {
  const [body, setBody] = useState<{
    rows: PrintBodyRow[];
    errors: string[];
  }>();
  const validate = useCallback((rows: PrintBodyRow[], errors: string[]) => {
    setBody((previous) =>
      previous?.rows === rows &&
      previous.errors.join("\n") === errors.join("\n")
        ? previous
        : { rows, errors },
    );
  }, []);
  return (
    <PrintRegisterPage
      record={record}
      zoom={zoom}
      pageNumber={pageNumber}
      bodyErrors={body?.rows === rows ? body.errors : undefined}
      onValidation={onValidation}
    >
      <PrintDutyTable rows={rows} onValidation={validate} />
    </PrintRegisterPage>
  );
}
