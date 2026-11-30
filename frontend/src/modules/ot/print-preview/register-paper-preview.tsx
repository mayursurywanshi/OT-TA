import { Box, Typography } from "@mui/material";
import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import {
  formatCivilDate,
  formatCivilDateTime,
} from "../../../utils/civil-format.js";
import { DutyTable } from "../duty-entry/duty-table.js";
import { dutyLabels } from "../duty-entry/duty-form-data.js";
import type { Entry } from "../duty-entry/duty-form-data.js";

export const paperWidth = 297;
export const paperHeight = 210;
const pxPerMm = 96 / 25.4;

export function fitPaper(width: number, height: number) {
  return Math.min(
    100,
    Math.max(
      1,
      Math.floor(
        Math.min(
          width / (paperWidth * pxPerMm),
          height / (paperHeight * pxPerMm),
        ) * 100,
      ),
    ),
  );
}

export function stepZoom(scale: number, step: -1 | 1) {
  return Math.min(200, Math.max(50, scale + step * 25));
}

export function RegisterPaperPreview({
  record,
  entries,
  zoom,
}: {
  record: OtRegister;
  entries: Entry[];
  zoom: number;
}) {
  const fields = [
    ["Employee Name", record.employee.name],
    ["Designation", record.employee.designation],
    ["P.F. Number", record.employee.pfNumber],
    ["Account / Ticket Number", record.employee.accountOrTicketNumber],
    ["Headquarters", record.employee.headquarters],
    ["Shed / Yard", record.employee.shedOrYard],
    ["Period From", formatCivilDate(record.period.from)],
    ["Period To", formatCivilDate(record.period.to)],
    ["Month", record.period.month],
    ["Year", record.period.year],
  ] as const;
  const withoutRows = entries.filter((entry) => !entry.rows.length);
  return (
    <Box
      component="article"
      aria-label="Overtime duty register paper"
      sx={{
        width: `${paperWidth}mm`,
        minHeight: `${paperHeight}mm`,
        boxSizing: "border-box",
        zoom: zoom / 100,
        p: "8mm",
        mx: "auto",
        bgcolor: "background.paper",
        color: "text.primary",
        boxShadow: 1,
        overflowWrap: "anywhere",
        "& dl, & dd": { m: 0 },
      }}
    >
      <Typography
        component="h2"
        variant="h3"
        sx={{ textAlign: "center", mb: 2 }}
      >
        OVERTIME DUTY REGISTER
      </Typography>
      <Box
        component="dl"
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
          gap: 1,
          pb: 2,
        }}
      >
        {fields.map(([label, value]) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography component="dt" variant="body2" sx={{ fontWeight: 700 }}>
              {label}
            </Typography>
            <Typography component="dd" variant="body2">
              {value}
            </Typography>
          </Box>
        ))}
      </Box>
      <DutyTable entries={entries} />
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
    </Box>
  );
}
