import {
  Box,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { colors } from "../../../styles/colors.js";
import {
  formatCivilDate,
  formatCivilDateTime,
  formatClock,
  formatDuration,
} from "../../../utils/civil-format.js";
import { dutyLabels } from "./duty-form-data.js";
import type { Entry } from "./duty-form-data.js";

export const headings = [
  "Date",
  "Train No.",
  "Station From",
  "Station To",
  "Actual time of departure",
  "Actual time of Arrival",
  "Time of signing on",
  "Time of signing off",
  "Duty Hours from departure to arrival",
  "Duty Hours from signing on to signing off",
  "Progressive hours of duty",
  "Out station rest",
  "Home station rest",
  "Periodic rests (Actual hours and night in Bed to be indicated)",
] as const;

export type DutySelection = { entryId: number; rowId?: number };

export function validDutySelection(
  entries: Entry[],
  selection: DutySelection | undefined,
) {
  if (!selection) return undefined;
  const entry = entries.find((candidate) => candidate.id === selection.entryId);
  return entry &&
    (selection.rowId === undefined
      ? entry.rows.length === 0
      : entry.rows.some((row) => row.id === selection.rowId))
    ? selection
    : undefined;
}

function stationLabel(station: Entry["train"]["from"]) {
  return [station.code, station.name].filter(Boolean).join(" · ");
}

function timing(
  value: string | null,
  alternate: string | null,
  primary: string,
  secondary: string,
  rowDate: string,
  journey: boolean,
  paper: boolean,
) {
  const dateTime = value ?? alternate;
  const clock = formatClock(dateTime);
  if (!dateTime || !clock) return null;
  const date = dateTime.slice(0, 10);
  const detail = `${formatCivilDateTime(dateTime)} (${value ? primary : secondary}${journey ? ", journey" : ""})`;
  return (
    <time
      dateTime={dateTime}
      title={paper ? formatCivilDateTime(dateTime) : detail}
      aria-label={paper ? formatCivilDateTime(dateTime) : detail}
    >
      {clock}
      {date !== rowDate && (
        <Box
          component="span"
          sx={{
            display: "block",
            whiteSpace: "nowrap",
            fontSize: paper ? "0.9em" : "0.75rem",
          }}
        >
          {formatCivilDate(date)}
        </Box>
      )}
    </time>
  );
}

function rowValues(
  entry: Entry,
  row: Entry["rows"][number],
  index: number,
  paper: boolean,
) {
  const special = ["MAINTENANCE", "TR", "LAP", "IN_ROUTE"].includes(entry.type);
  const t = entry.timings;
  const first = index === 0;
  const journey = entry.rows.length > 1;
  const dutyMinutes = row.overrides.dutyMinutes ?? row.calculatedDutyMinutes;
  const dutyDetail = [
    row.overrides.dutyMinutes == null
      ? ""
      : `Manual duty: ${formatDuration(row.overrides.dutyMinutes)}`,
    row.calculatedDutyMinutes == null
      ? ""
      : `Calculated duty: ${formatDuration(row.calculatedDutyMinutes)}`,
  ]
    .filter(Boolean)
    .join(". ");
  return [
    <>
      {special && (
        <Box
          component="span"
          sx={{
            display: "grid",
            gridTemplateColumns: paper
              ? "minmax(4px, 1fr) max-content minmax(4px, 1fr)"
              : "minmax(12px, 1fr) max-content minmax(12px, 1fr)",
            alignItems: "center",
            gap: paper ? 0.35 : 0.75,
            fontWeight: 700,
            whiteSpace: "nowrap",
            "&::before, &::after": {
              content: '""',
              borderTop: "1px solid",
              borderColor: colors.controlBorder,
            },
          }}
        >
          {dutyLabels[entry.type]}
        </Box>
      )}
      {[entry.train.number, first ? entry.description : null]
        .filter(Boolean)
        .join(" · ")}
    </>,
    first && stationLabel(entry.train.from),
    first && stationLabel(entry.train.to),
    first &&
      timing(
        t.recordedDepartureAt,
        t.actualDepartureAt,
        "recorded",
        "entered",
        row.dutyDate,
        journey,
        paper,
      ),
    first &&
      timing(
        t.recordedArrivalAt,
        t.actualArrivalAt,
        "recorded",
        "entered",
        row.dutyDate,
        journey,
        paper,
      ),
    first &&
      timing(
        entry.overrides.signOnAt,
        t.calculatedSignOnAt,
        "manual",
        "calculated",
        row.dutyDate,
        journey,
        paper,
      ),
    first &&
      timing(
        entry.overrides.signOffAt,
        t.calculatedSignOffAt,
        "manual",
        "calculated",
        row.dutyDate,
        journey,
        paper,
      ),
    [formatDuration(row.runningMinutes), row.lateMemo ? "Late Memo" : ""]
      .filter(Boolean)
      .join(" · "),
    dutyMinutes == null ? null : (
      <span title={paper ? undefined : dutyDetail}>
        {formatDuration(dutyMinutes)}
      </span>
    ),
    row.overrides.progressiveMinutes == null ? null : (
      <span title={paper ? undefined : "Manual progressive override"}>
        {formatDuration(row.overrides.progressiveMinutes)}
      </span>
    ),
    formatDuration(row.rest.outStationMinutes),
    formatDuration(row.rest.homeStationMinutes),
    [
      formatDuration(row.rest.periodicMinutes),
      row.rest.nightInBed == null
        ? ""
        : `Night in Bed: ${row.rest.nightInBed ? "Yes" : "No"}`,
      row.rest.periodicNote,
    ]
      .filter(Boolean)
      .join(" · "),
  ];
}

export function DutyTable({
  entries,
  selection,
  select,
}: {
  entries: Entry[];
  selection?: DutySelection;
  select?: (target: DutySelection) => void;
}) {
  const paper = !select;
  const rows = entries.flatMap((entry) =>
    entry.rows.map((row, index) => ({ entry, row, index })),
  );
  return (
    <>
      {!rows.length && (
        <Typography>No duty rows have been recorded.</Typography>
      )}
      <TableContainer
        tabIndex={paper ? undefined : 0}
        role={paper ? undefined : "region"}
        aria-label={paper ? undefined : "Scrollable duty register"}
        sx={{ maxWidth: "100%", ...(paper && { overflowX: "visible" }) }}
      >
        <Table
          size="small"
          aria-label="OT duty register"
          sx={{
            minWidth: paper ? 0 : 1900,
            ...(paper && { tableLayout: "fixed" }),
            borderCollapse: "collapse",
            border: `1px solid ${colors.controlBorder}`,
            "& th, & td": {
              border: `1px solid ${colors.controlBorder}`,
              minWidth: paper ? 0 : 100,
              textAlign: "center",
              verticalAlign: "middle",
              padding: paper ? "3px 2px" : "6px 8px",
              ...(paper && { fontSize: "10px", lineHeight: 1.3 }),
              color: "text.primary",
              fontVariantNumeric: "tabular-nums",
              overflowWrap: "anywhere",
            },
            "& thead th": { bgcolor: "primary.light" },
            "& tbody th, & tbody td": { bgcolor: "background.paper" },
            ...(!paper && {
              "& tbody tr:hover > *": { bgcolor: "background.default" },
            }),
            "& tbody tr.Mui-selected > *, & tbody tr.Mui-selected:hover > *": {
              bgcolor: "primary.light",
            },
            ...(paper
              ? {
                  "& thead th:first-of-type": { width: "7%" },
                  "& thead th:nth-of-type(2)": { width: "12%" },
                  "& thead th:last-of-type": { width: "10%" },
                }
              : { "& tr > :nth-of-type(2)": { minWidth: 192 } }),
          }}
        >
          <TableHead>
            <TableRow>
              {headings.map((heading, index) => (
                <TableCell key={heading} scope="col">
                  {index ? `${index}. ` : ""}
                  {heading}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(({ entry, row, index }) => {
              const selected =
                selection?.entryId === entry.id && selection.rowId === row.id;
              return (
                <TableRow
                  key={row.id}
                  selected={selected}
                  onClick={
                    select
                      ? () => select({ entryId: entry.id, rowId: row.id })
                      : undefined
                  }
                  sx={paper ? undefined : { cursor: "pointer" }}
                >
                  <TableCell component="th" scope="row">
                    {select ? (
                      <Button
                        aria-pressed={selected}
                        aria-label={`Select ${formatCivilDate(row.dutyDate)}, entry ${entry.id}, row ${row.id}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          select({ entryId: entry.id, rowId: row.id });
                        }}
                        sx={{ whiteSpace: "nowrap", px: 0.5, minHeight: 36 }}
                      >
                        {formatCivilDate(row.dutyDate)}
                      </Button>
                    ) : (
                      formatCivilDate(row.dutyDate)
                    )}
                  </TableCell>
                  {rowValues(entry, row, index, paper).map((value, cell) => (
                    <TableCell key={headings[cell + 1]}>{value}</TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {select &&
        entries
          .filter((entry) => !entry.rows.length)
          .map((entry) => (
            <Button
              key={entry.id}
              aria-pressed={selection?.entryId === entry.id}
              onClick={() => select({ entryId: entry.id })}
            >
              Select {dutyLabels[entry.type]} on{" "}
              {formatCivilDate(entry.dutyDate)}, entry {entry.id} (no rows)
            </Button>
          ))}
    </>
  );
}
