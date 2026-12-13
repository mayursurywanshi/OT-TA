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
import { Fragment, type ReactNode } from "react";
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

// These widths apply only to the scrolling register, never to the printed form.
const screenWidths = [
  144, 175, 111, 111, 106, 106, 94, 94, 116, 116, 123, 101, 101, 158,
];
const screenWidth = screenWidths.reduce((total, width) => total + width, 0);

// Span only the annotation, keeping every physical cell and border intact.
export function unusedSpecialDutySpan(
  cells: readonly ReactNode[],
  widths: readonly number[],
) {
  let best = { start: 1, width: 0 };
  let current = best;
  for (let column = 1; column <= 7; column++) {
    if (
      cells[column] == null ||
      cells[column] === false ||
      cells[column] === ""
    ) {
      current = {
        start: current.width ? current.start : column,
        width: current.width + widths[column]!,
      };
      if (current.width > best.width) best = current;
    } else {
      current = { start: column + 1, width: 0 };
    }
  }
  return best.width >= widths[1]! ? best : undefined;
}

function screenDutyCells(
  entry: Entry,
  row: Entry["rows"][number],
  index: number,
) {
  const label = specialDutyLabel(entry, row);
  const values = rowValues(entry, row, index, false, false);
  if (!label)
    return values.map((value, column) => (
      <TableCell key={headings[column + 1]}>{value}</TableCell>
    ));

  if (displayedDutyType(entry, row) !== "IN_ROUTE") {
    const span = unusedSpecialDutySpan([null, ...values], screenWidths);
    if (span)
      return values.map((value, column) => (
        <TableCell key={headings[column + 1]}>
          {value}
          {column + 1 === span.start && (
            <Box
              component="span"
              sx={{ display: "block", position: "relative" }}
            >
              <Box
                component="span"
                data-special-duty-label
                sx={{
                  position: "absolute",
                  insetInlineStart: "-10px",
                  insetBlockStart: "50%",
                  transform: "translateY(-50%)",
                  width: span.width,
                  px: 1,
                  display: "grid",
                  gridTemplateColumns:
                    "minmax(0, 1fr) max-content minmax(0, 1fr)",
                  gap: 1,
                  alignItems: "center",
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  pointerEvents: "none",
                  "&::before, &::after": {
                    content: '""',
                    borderTop: "1px solid",
                    borderColor: colors.controlBorder,
                  },
                }}
              >
                {label}
              </Box>
            </Box>
          )}
        </TableCell>
      ));
  }

  const applicable = values
    .slice(1, 7)
    .findIndex((value) => value && value !== "—");
  const lineCells = applicable === -1 ? 6 : applicable;
  return values.map((value, column) => (
    <TableCell key={headings[column + 1]}>
      {column <= lineCells ? (
        <Box
          component="span"
          sx={{
            display: "grid",
            gridTemplateColumns:
              column === 0
                ? "minmax(6px, 1fr) max-content minmax(6px, 1fr)"
                : "1fr auto 1fr",
            alignItems: "center",
            mx: "-8px",
            columnGap: value || column === 0 ? 0.5 : 0,
            "&::before, &::after": {
              content: '""',
              borderTop: "1px solid",
              borderColor: colors.controlBorder,
            },
          }}
        >
          <Box
            component="span"
            sx={{ whiteSpace: "nowrap", fontWeight: column === 0 ? 700 : 400 }}
          >
            {column === 0 ? (
              <>
                {label}
                {value && (
                  <Box component="span" sx={{ ml: 0.5 }}>
                    {value}
                  </Box>
                )}
              </>
            ) : (
              value
            )}
          </Box>
        </Box>
      ) : (
        value
      )}
    </TableCell>
  ));
}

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
  return station.code ?? "";
}

function timing(
  value: string | null,
  alternate: string | null,
  primary: string,
  secondary: string,
  rowDate: string,
  journey: boolean,
  paper: boolean,
  showDate = true,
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
      {showDate && date !== rowDate && (
        <Box
          component="span"
          sx={{
            display: "block",
            whiteSpace: "nowrap",
            fontSize: paper ? "inherit" : "0.75rem",
          }}
        >
          {formatCivilDate(date)}
        </Box>
      )}
    </time>
  );
}

function projectedValue<T>(
  cell:
    | { state: "value"; value: T }
    | { state: "not-applicable" | "unknown" | "unresolved"; value: null }
    | undefined,
  format: (value: T) => React.ReactNode,
) {
  if (cell?.state === "value") return format(cell.value);
  return cell?.state === "not-applicable" ? "—" : null;
}

function displayedDutyType(entry: Entry, row: Entry["rows"][number]) {
  return entry.calculation &&
    entry.calculation.status !== "legacy" &&
    row.calculation?.journeyProjection?.representation === "in-route"
    ? "IN_ROUTE"
    : entry.type;
}

export function specialDutyLabel(entry: Entry, row: Entry["rows"][number]) {
  const type = displayedDutyType(entry, row);
  return ["MAINTENANCE", "TR", "LAP", "IN_ROUTE"].includes(type)
    ? dutyLabels[type]
    : undefined;
}

export function orderedDutyRows(entries: Entry[]) {
  return entries
    .flatMap((entry) => entry.rows.map((row, index) => ({ entry, row, index })))
    .sort(
      (a, b) =>
        a.row.dutyDate.localeCompare(b.row.dutyDate) ||
        a.row.order - b.row.order ||
        a.row.id - b.row.id,
    );
}

export function displayedProgressiveMinutes(
  entry: Entry,
  row: Entry["rows"][number],
) {
  return entry.calculation && entry.calculation.status !== "legacy"
    ? (row.calculation?.effectiveProgressiveMinutes ?? null)
    : row.overrides.progressiveMinutes;
}

export function rowValues(
  entry: Entry,
  row: Entry["rows"][number],
  index: number,
  paper: boolean,
  includeSpecialLabel = true,
) {
  const t = entry.timings;
  const first = index === 0;
  const journey = entry.rows.length > 1;
  // Legacy data has no authoritative projection.
  const managed =
    entry.calculation !== undefined && entry.calculation.status !== "legacy";
  const dutyMinutes = managed
    ? row.calculation?.effectiveDutyMinutes
    : (row.overrides.dutyMinutes ?? row.calculatedDutyMinutes);
  const progressiveMinutes = displayedProgressiveMinutes(entry, row);
  const projection = managed ? row.calculation?.journeyProjection : null;
  const useProjection = managed && projection != null;
  const stationCell = (
    cell: NonNullable<typeof projection>["fromStation"] | undefined,
  ) => projectedValue(cell, stationLabel) ?? "—";
  const trainDuty = entry.type === "TRAIN_DUTY";
  const departureDate =
    (
      t.manualDepartureAt ??
      t.actualDepartureAt ??
      t.scheduledDepartureAt
    )?.slice(0, 10) ?? entry.dutyDate;
  const arrivalDate =
    (t.actualArrivalAt ?? t.scheduledArrivalAt)?.slice(0, 10) ?? departureDate;
  const departureOnRow = trainDuty ? row.dutyDate === departureDate : first;
  const arrivalOnRow = trainDuty ? row.dutyDate === arrivalDate : first;
  const rowType = displayedDutyType(entry, row);
  const special = ["MAINTENANCE", "TR", "LAP", "IN_ROUTE"].includes(rowType);
  const trainNumber = useProjection
    ? projectedValue(projection?.trainNumber, (number) => number)
    : entry.train.number;
  const projectedTime = (
    cell: NonNullable<typeof projection>["departure"] | undefined,
    label: string,
  ) =>
    projectedValue(cell, (value) =>
      timing(value, null, label, "", row.dutyDate, journey, paper),
    );
  const specialTime = (value: string | null | undefined) =>
    value?.slice(0, 10) === row.dutyDate
      ? timing(
          value ?? null,
          null,
          "effective",
          "",
          row.dutyDate,
          journey,
          paper,
        )
      : null;
  const memo =
    entry.manualLateMemo === true && row.lateMemoState === "required"
      ? row.calculation?.column8Marker
      : null;
  const column8 = [formatDuration(row.runningMinutes), memo]
    .filter(Boolean)
    .join(" · ");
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
  const trainText = [trainNumber, first ? entry.description : null]
    .filter(Boolean)
    .join(" · ");
  return [
    special && includeSpecialLabel ? (
      <>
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
          {dutyLabels[rowType]}
        </Box>
        {trainText}
      </>
    ) : (
      trainText
    ),
    useProjection
      ? stationCell(projection?.fromStation)
      : departureOnRow
        ? stationLabel(entry.train.from)
        : trainDuty
          ? "—"
          : null,
    useProjection
      ? stationCell(projection?.toStation)
      : arrivalOnRow
        ? stationLabel(entry.train.to)
        : trainDuty
          ? "—"
          : null,
    useProjection
      ? projectedTime(projection?.departure, "recorded")
      : departureOnRow
        ? timing(
            t.manualDepartureAt ??
              t.scheduledDepartureAt ??
              t.recordedDepartureAt,
            t.actualDepartureAt,
            "recorded",
            "entered",
            row.dutyDate,
            journey,
            paper,
          )
        : trainDuty
          ? "—"
          : null,
    useProjection
      ? projectedValue(projection?.arrival, (value) =>
          timing(
            value,
            null,
            "recorded",
            "",
            row.dutyDate,
            journey,
            paper,
            false,
          ),
        )
      : arrivalOnRow
        ? t.actualArrivalAt &&
          timing(
            t.recordedArrivalAt,
            t.actualArrivalAt,
            "recorded",
            "entered",
            row.dutyDate,
            journey,
            paper,
            false,
          )
        : trainDuty
          ? "—"
          : null,
    useProjection
      ? projectedTime(projection?.signOn, "effective")
      : managed
        ? specialTime(entry.calculation?.effectiveSignOnAt)
        : first &&
          timing(
            entry.overrides.signOnAt,
            t.calculatedSignOnAt,
            "manual",
            "calculated",
            row.dutyDate,
            journey,
            paper,
          ),
    useProjection
      ? projectedTime(projection?.signOff, "effective")
      : managed
        ? specialTime(entry.calculation?.effectiveSignOffAt)
        : first &&
          timing(
            entry.overrides.signOffAt,
            t.calculatedSignOffAt,
            "manual",
            "calculated",
            row.dutyDate,
            journey,
            paper,
          ),
    row.lateMemoState === "unknown" ||
    (managed && row.lateMemoState === undefined) ? (
      <span
        title="Late Memo status unknown"
        aria-label={
          column8
            ? `${column8}, Late Memo status unknown`
            : "Late Memo status unknown"
        }
      >
        {column8}
      </span>
    ) : (
      column8
    ),
    dutyMinutes == null ? null : (
      <span title={paper ? undefined : dutyDetail}>
        {formatDuration(dutyMinutes)}
      </span>
    ),
    progressiveMinutes == null ? null : (
      <span
        title={paper || managed ? undefined : "Manual progressive override"}
      >
        {formatDuration(progressiveMinutes)}
      </span>
    ),
    null,
    null,
    null,
  ];
}

export function DutyTable({
  entries,
  selection,
  select,
  draft,
  blankRow,
}: {
  entries: Entry[];
  selection?: DutySelection;
  select?: (target: DutySelection) => void;
  draft?: {
    entryId?: number;
    rowId?: number;
    slot?: number;
    content: React.ReactNode;
  };
  blankRow?: (slot: number) => React.ReactNode;
}) {
  const paper = !select;
  const rows = orderedDutyRows(entries);
  const pageRows = 13;
  const blanks = blankRow ? pageRows - (rows.length % pageRows) : 0;

  function columnHeadings() {
    return (
      <>
        <TableRow>
          {headings.map((heading, index) => (
            <TableCell
              key={heading}
              component="th"
              scope="col"
              aria-label={
                !paper && (index === 2 || index === 3) ? heading : undefined
              }
              sx={
                !paper && (index === 2 || index === 3)
                  ? {
                      position: "relative",
                      pt: 3.5,
                      borderRightColor: index === 2 ? "inherit" : undefined,
                    }
                  : undefined
              }
            >
              {paper && index ? `${index}. ` : ""}
              {!paper && index === 2 && (
                <Box
                  component="span"
                  aria-hidden="true"
                  sx={{
                    display: "block",
                    position: "absolute",
                    inset: "0 auto auto 0",
                    zIndex: 1,
                    width: "calc(200% + 1px)",
                    bgcolor: "primary.light",
                    borderBottom: "1px solid",
                  }}
                >
                  Station
                </Box>
              )}
              {!paper && (index === 2 || index === 3)
                ? index === 2
                  ? "From"
                  : "To"
                : heading}
            </TableCell>
          ))}
        </TableRow>
        {!paper && (
          <TableRow aria-hidden="true">
            {headings.map((heading, index) => (
              <Box component="th" key={heading}>
                {index || ""}
              </Box>
            ))}
          </TableRow>
        )}
      </>
    );
  }

  function pageHeading(index: number) {
    return blankRow && index > 0 && index % pageRows === 0
      ? columnHeadings()
      : null;
  }
  return (
    <>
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
            minWidth: paper ? 0 : screenWidth,
            tableLayout: "fixed",
            borderCollapse: "collapse",
            border: `1px solid ${colors.controlBorder}`,
            "& th, & td": {
              border: `1px solid ${colors.controlBorder}`,
              minWidth: 0,
              textAlign: "center",
              verticalAlign: "middle",
              padding: paper ? "3px 2px" : "8px 10px",
              ...(!paper && {
                fontSize: "1rem",
                borderColor: "text.secondary",
              }),
              ...(paper && { fontSize: "10px", lineHeight: 1.3 }),
              color: "text.primary",
              fontVariantNumeric: "tabular-nums",
              overflowWrap: "anywhere",
            },
            "& thead th, & tbody th[scope=col]": { bgcolor: "primary.light" },
            "& tbody th, & tbody td": { bgcolor: "background.paper" },
            ...(!paper && {
              "& th[scope=col]": {
                overflowWrap: "normal",
                wordBreak: "normal",
                hyphens: "none",
              },
              "& tr:not(.duty-editor-actions) > :nth-child(1), & tr > :nth-child(2)":
                {
                  position: "sticky",
                  zIndex: 2,
                  boxShadow: "1px 0 0",
                  color: "text.primary",
                },
              "& tr:not(.duty-editor-actions) > :nth-child(1)": { left: 0 },
              "& tr > :nth-child(2)": { left: screenWidths[0] },
              "& thead tr > :nth-child(-n+2)": { zIndex: 3 },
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
              : {}),
          }}
        >
          {!paper && (
            <colgroup>
              {screenWidths.map((width, index) => (
                <col key={headings[index]} style={{ width }} />
              ))}
            </colgroup>
          )}
          <TableHead>{columnHeadings()}</TableHead>
          <TableBody>
            {rows.map(({ entry, row, index }, tableIndex) => {
              if (row.id === draft?.rowId)
                return (
                  <Fragment key={row.id}>
                    {pageHeading(tableIndex)}
                    {draft.content}
                  </Fragment>
                );
              if (entry.id === draft?.entryId) return null;
              const provisional = row.id < 0;
              const selected =
                selection?.entryId === entry.id && selection.rowId === row.id;
              return (
                <Fragment key={row.id}>
                  {pageHeading(tableIndex)}
                  <TableRow
                    selected={selected}
                    data-duty-row-id={row.id}
                    aria-label={
                      provisional
                        ? `Provisional continuation for ${formatCivilDate(row.dutyDate)}`
                        : undefined
                    }
                    onClick={
                      select && !provisional
                        ? () => select({ entryId: entry.id, rowId: row.id })
                        : undefined
                    }
                    sx={
                      paper || provisional ? undefined : { cursor: "pointer" }
                    }
                  >
                    <TableCell component="th" scope="row">
                      {select && !provisional ? (
                        <Button
                          aria-pressed={selected}
                          aria-label={`Select ${formatCivilDate(row.dutyDate)}, entry ${entry.id}, row ${row.id}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            select({ entryId: entry.id, rowId: row.id });
                          }}
                          sx={{ whiteSpace: "nowrap", px: 0.5, minHeight: 44 }}
                        >
                          {formatCivilDate(row.dutyDate)}
                        </Button>
                      ) : (
                        formatCivilDate(row.dutyDate)
                      )}
                    </TableCell>
                    {paper
                      ? rowValues(entry, row, index, true).map(
                          (value, cell) => (
                            <TableCell key={headings[cell + 1]}>
                              {value}
                            </TableCell>
                          ),
                        )
                      : screenDutyCells(entry, row, index)}
                  </TableRow>
                </Fragment>
              );
            })}
            {draft &&
              draft.slot === undefined &&
              !rows.some(({ row }) => row.id === draft.rowId) &&
              draft.content}
            {Array.from({ length: blanks }, (_, slot) => (
              <Fragment key={`blank-${slot}`}>
                {pageHeading(rows.length + slot)}
                {draft?.slot === slot ? draft.content : blankRow?.(slot)}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {!rows.length && !draft && !blankRow && (
        <Typography>No duty rows have been recorded.</Typography>
      )}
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
