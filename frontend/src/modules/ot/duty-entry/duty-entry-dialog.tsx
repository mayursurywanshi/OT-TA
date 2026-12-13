import { isWebPrintOrigin } from "../print-preview/web-print-output.js";
import {
  provisionalJourneyDays,
  provisionalNotice,
} from "./web-provisional-journey.js";
import {
  Box,
  Button,
  MenuItem,
  TableCell,
  TableRow,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import {
  ClockField,
  DateField,
} from "../../../components/common/civil-fields.js";
import { ErrorState, SaveStatus } from "../../../components/common/feedback.js";
import { stationApi } from "../../train/station/station-api.js";
import { trainApi } from "../../train/train/train-api.js";
import {
  formatCivilDate,
  formatClock,
  formatDuration,
} from "../../../utils/civil-format.js";
import type { ProjectedCell } from "../../../../../backend/src/modules/ot/calculation/daily-allocation.js";
import {
  continuousDutyCandidate,
  savedContinuousDutyCandidate,
} from "../../../../../backend/src/modules/ot/calculation/calculate-register.js";
import type { CreateDuty } from "../../../../../shared/validations/ot/duty-entry.js";
import { previewDutyDraft } from "./duty-draft-preview.js";
import { useRegisterMutation } from "../register/register-mutation.js";
import type {
  OnlineTrainField,
  OnlineTrainValues,
} from "./online-train-lookup.js";
import { InlineTrainSuggestions } from "./inline-train-suggestions.js";
import { dutyApi } from "./duty-api.js";
import {
  CivilDateTime,
  DutyDateSelect,
  LookupField,
  InRouteClassificationField,
} from "./duty-fields.js";
import {
  dutyLabels,
  dutyPayload,
  omitUnsetCreateFields,
  durations,
  hasTrain,
  makeDraft,
  makeRow,
  signingTimes,
  trainFields,
  trainTimes,
  zeroDuty,
} from "./duty-form-data.js";
import type { DutyDraft, DutyType, Entry, RowDraft } from "./duty-form-data.js";

const dutyChoices = Object.entries(dutyLabels).map(([type, label]) => ({
  key: type === "TRAIN_DUTY" ? "Train Duty" : label,
  title: "",
  type: type as DutyType,
}));

async function trains(search: string) {
  const result = await trainApi.list({ search, limit: "10" });
  return result.ok
    ? result.data.items.map((item) => ({
        key: item.trainNumber,
        title: item.trainName ?? "",
        from: item.fromStationCode,
        to: item.toStationCode,
      }))
    : null;
}

async function stations(search: string) {
  const result = await stationApi.list({ search, limit: "10" });
  return result.ok
    ? result.data.items.map((item) => ({
        key: item.stationCode,
        title: item.stationName,
      }))
    : null;
}

export type BlankDutySeed = {
  date?: string;
  trainNumber?: string;
  trainName?: string;
  dutyType?: DutyType;
  fromStationCode?: string;
  toStationCode?: string;
};

export function BlankDutyRow({
  dates,
  index,
  disabled,
  start,
}: {
  dates: string[];
  index: number;
  disabled: boolean;
  start: (seed: BlankDutySeed) => void;
}) {
  return (
    <TableRow aria-label={`Blank duty row ${index + 1}`}>
      <TableCell>
        <DutyDateSelect
          label="Date"
          placeholder="Select date"
          dates={dates}
          value=""
          disabled={disabled}
          change={(date) => start({ date })}
        />
      </TableCell>
      <TableCell>
        <LookupField
          compact
          label="Train No. / Duty Type"
          placeholder="Train / Duty"
          value=""
          disabled={disabled}
          fixed={dutyChoices}
          search={trains}
          change={(trainNumber) => start({ trainNumber })}
          choose={(option) => {
            const type = dutyChoices.find((choice) => choice === option)?.type;
            start(
              type
                ? { dutyType: type }
                : {
                    trainNumber: option.key,
                    trainName: option.title,
                    fromStationCode: option.from ?? "",
                    toStationCode: option.to ?? "",
                  },
            );
          }}
        />
      </TableCell>
      {Array.from({ length: 12 }, (_, cell) => (
        <TableCell key={cell} />
      ))}
    </TableRow>
  );
}

export function DutyEntryEditor({
  registerId,
  entries,
  dates,
  entry,
  initialDate,
  seed,
  close,
  saved,
  reconcile,
  leaveFromHeader,
}: {
  registerId: number;
  entries?: Entry[];
  dates: string[];
  entry?: Entry;
  initialDate?: string;
  seed?: BlankDutySeed;
  close: () => void;
  saved: (entry: Entry) => void;
  reconcile: () => void;
  leaveFromHeader?: React.RefObject<((destination: () => void) => void) | null>;
}) {
  const initial = makeDraft(
    seed ? (seed.date ?? "") : (initialDate ?? dates[0] ?? ""),
    entry,
  );
  if (seed?.dutyType) initial.dutyType = seed.dutyType;
  for (const field of [
    "trainNumber",
    "trainName",
    "fromStationCode",
    "toStationCode",
  ] as const) {
    if (seed?.[field]) initial[field] = seed[field];
  }
  const {
    control,
    setValue,
    getValues,
    handleSubmit,
    formState: { isDirty },
  } = useForm<{ draft: DutyDraft }>({ defaultValues: { draft: initial } });
  const draft = useWatch({ control, name: "draft" });
  const [issue, setIssue] = useState("");
  const [pendingDuty, setPendingDuty] = useState<{
    data: CreateDuty;
    previousJourneys: readonly Pick<
      Entry,
      "id" | "train" | "dutyDate" | "type"
    >[];
  }>();
  const [reviewSaved, setReviewSaved] = useState(false);
  const [nextType, setNextType] = useState<DutyType>();
  const mutation = useRegisterMutation(true);
  const [discard, setDiscard] = useState<{ run: () => void } | null>(null);
  const start = useRef<HTMLTableRowElement>(null);
  const focusTrain = Boolean(seed?.date || seed?.trainNumber || seed?.dutyType);
  const [detailDate, setDetailDate] = useState("");
  useEffect(() => {
    const control =
      start.current?.querySelectorAll<HTMLElement>('[role="combobox"]')[
        focusTrain ? 1 : 0
      ];
    control?.focus();
    if (control instanceof HTMLInputElement)
      control.setSelectionRange(control.value.length, control.value.length);
  }, [focusTrain]);

  useEffect(() => {
    if (!leaveFromHeader) return;
    leaveFromHeader.current = (destination) => {
      if (mutation.busy) return;
      if (mutation.blocked) reconcile();
      else if (isDirty || seed) setDiscard({ run: destination });
      else destination();
    };
    return () => {
      leaveFromHeader.current = null;
    };
  }, [
    leaveFromHeader,
    mutation.busy,
    mutation.blocked,
    reconcile,
    isDirty,
    seed,
  ]);

  function cancel() {
    if (mutation.busy) return;
    if (mutation.blocked) reconcile();
    else if (isDirty || seed) setDiscard({ run: close });
    else close();
  }

  const lookupTrigger = useRef<(() => void) | null>(null);
  const automatic = useRef<OnlineTrainValues>({});
  const touched = useRef<Set<string>>(new Set());

  function change(patch: Partial<DutyDraft>, suggested = false) {
    const current = getValues("draft");
    const next = { ...current, ...patch };
    if (next.trainNumber !== current.trainNumber) {
      // A cleared name belongs to the previous train, not a manual edit.
      if (!("trainName" in patch)) next.trainName = "";
      touched.current.delete("trainName");
    }
    if (
      next.trainNumber !== current.trainNumber ||
      (next.journeyDate || next.dutyDate) !==
        (current.journeyDate || current.dutyDate) ||
      next.dutyType !== current.dutyType
    ) {
      for (const key of Object.keys(automatic.current) as OnlineTrainField[]) {
        if (!(key in patch) && current[key] === automatic.current[key])
          next[key] = "";
      }
      automatic.current = {};
    }
    if (!suggested) {
      for (const key of Object.keys(patch)) touched.current.add(key);
      for (const key of Object.keys(automatic.current) as OnlineTrainField[]) {
        if (key in patch) delete automatic.current[key];
      }
    }
    setValue("draft", next, { shouldDirty: true });
  }

  function autoFill(patch: OnlineTrainValues) {
    const current = getValues("draft");
    const accepted = Object.fromEntries(
      (Object.entries(patch) as [OnlineTrainField, string][]).filter(
        ([key]) => !current[key].trim() && !touched.current.has(key),
      ),
    );
    if (!Object.keys(accepted).length) return;
    automatic.current = { ...automatic.current, ...accepted };
    change(accepted, true);
  }

  function changeType(type: DutyType) {
    const current = getValues("draft");
    const cleared: Partial<DutyDraft> = {};
    if (!hasTrain(type)) {
      for (const key of Object.keys({ ...trainFields, ...trainTimes }) as (
        keyof typeof trainFields | keyof typeof trainTimes
      )[])
        cleared[key] = "";
      cleared.journeyDate = "";
    }
    if (zeroDuty(type)) {
      cleared.manualSignOnAt = "";
      cleared.manualSignOffAt = "";
      cleared.rows = current.rows.map((row) => ({
        ...row,
        manualDutyMinutes: row.manualDutyMinutes === "00:00" ? "00:00" : "",
      }));
    }
    change({
      ...cleared,
      dutyType: type,
      ...(type !== current.dutyType && { inRouteClassification: "unknown" }),
    });
  }

  function changeRow(index: number, patch: Partial<RowDraft>) {
    change({
      rows: getValues("draft").rows.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    });
  }

  function submit({ draft }: { draft: DutyDraft }) {
    setIssue("");
    if (
      !entry &&
      draft.dutyType === "TRAIN_DUTY" &&
      !draft.trainNumber.trim() &&
      !Object.keys(trainTimes).some(
        (key) => draft[key as keyof typeof trainTimes],
      )
    ) {
      setIssue("Enter a train number or timing, or choose a duty type.");
      return;
    }
    const payload = dutyPayload(draft, entry);
    if (!payload.parsed.success) {
      const first = payload.parsed.error.issues[0];
      const labels: Record<string, string> = {
        ...trainFields,
        ...trainTimes,
        ...signingTimes,
        ...durations,
        dutyDate: "Duty date",
        journeyDate: "Journey date",
        periodicRestNote: "Periodic rest note",
        description: "Duty description",
        rows: "Duty rows",
        add: "New rows",
        update: "Edited rows",
      };
      const field = first?.path
        .map((part) =>
          typeof part === "number"
            ? String(part + 1)
            : (labels[String(part)] ?? String(part)),
        )
        .join(" / ");
      setIssue(
        field
          ? `Check ${field}. Enter valid dates, 24-hour clock times, and durations in hours:minutes.`
          : "No valid changes to save. Check the entry and rows.",
      );
      return;
    }
    if (payload.kind === "create") {
      const data = omitUnsetCreateFields(payload.parsed.data);
      const candidate =
        data.dutyType === "TRAIN_DUTY" &&
        !data.continuousDutyId &&
        data.actualDepartureAt
          ? continuousDutyCandidate(
              entries ?? [],
              data.actualDepartureAt,
              data.manualSignOnAt,
            )
          : undefined;
      if (candidate?.kind === "confirm") {
        setPendingDuty({ data, previousJourneys: candidate.previousJourneys });
        return;
      }
      saveNewDuty(data);
    } else if (entry?.registerId === registerId) {
      const data = payload.parsed.data;
      void mutation.submit(() => dutyApi.update(entry.id, data), saved);
    }
  }

  function saveNewDuty(data: CreateDuty) {
    void mutation.submit(() => dutyApi.create(registerId, data), saved);
  }

  const reviewCandidates =
    entry && !isDirty ? savedContinuousDutyCandidate(entries ?? [], entry) : [];

  const candidateInDraft =
    !entry &&
    draft.dutyType === "TRAIN_DUTY" &&
    !draft.continuousDutyId &&
    draft.actualDepartureAt
      ? continuousDutyCandidate(
          entries ?? [],
          draft.actualDepartureAt,
          draft.manualSignOnAt,
        )
      : undefined;
  const openGroup =
    candidateInDraft?.kind === "open"
      ? candidateInDraft.previous.continuousDutyId
      : null;
  const preview = previewDutyDraft(
    openGroup
      ? {
          ...draft,
          continuousDutyId: openGroup,
          continuousComplete: draft.manualSignOffAt
            ? true
            : draft.actualArrivalAt
              ? null
              : false,
        }
      : draft,
    { id: registerId, from: dates[0] ?? "", to: dates.at(-1) ?? "" },
    entries ?? (entry ? [entry] : []),
    entry,
  );
  const mainDate = detailDate || draft.dutyDate;
  const detailIndex = draft.rows.findIndex((row) => row.dutyDate === mainDate);
  const row = draft.rows[detailIndex] ?? makeRow(mainDate);
  const calculated = preview?.rows.find((r) => r.date === mainDate);
  const primary = preview?.rows.find((r) => r.date === draft.dutyDate);
  const continuations =
    preview?.rows.filter((r) => r.date !== draft.dutyDate) ?? [];
  const provisional =
    isWebPrintOrigin() && draft.dutyType === "TRAIN_DUTY"
      ? provisionalJourneyDays(
          draft.actualDepartureAt || null,
          draft.scheduledArrivalAt || null,
          draft.actualArrivalAt || null,
          { from: dates[0] ?? "", to: dates.at(-1) ?? "" },
        ).filter(({ date }) => !continuations.some((row) => row.date === date))
      : [];
  const arrivalRow = continuations.find(
    ({ journeyProjection }) => journeyProjection?.arrival.state === "value",
  );
  const linked = !!draft.continuousDutyId;
  const savedMember =
    entry && entry.continuousDutyId === draft.continuousDutyId;
  const previousMember =
    !!draft.continuousDutyId &&
    (draft.continuousDutyId === "previous" ||
      (entries ?? []).some(
        (other) =>
          other.id !== entry?.id &&
          other.continuousDutyId === draft.continuousDutyId &&
          (other.timings.actualDepartureAt ?? other.dutyDate) <
            (draft.actualDepartureAt || draft.dutyDate),
      ));
  const showSignOn =
    !openGroup &&
    (!linked ||
      (savedMember
        ? !!entry?.calculation?.effectiveSignOnAt ||
          (!previousMember && !draft.actualDepartureAt)
        : !previousMember));
  const showSignOff =
    draft.dutyType === "MAINTENANCE" ||
    !linked ||
    draft.continuousComplete !== false;
  const train = hasTrain(draft.dutyType);
  const busy = mutation.busy || mutation.blocked;
  const formId = "duty-editor-heading";

  function editDetails(patch: Partial<RowDraft>) {
    if (detailIndex === -1) {
      change({ rows: [...draft.rows, { ...row, ...patch }] });
    } else changeRow(detailIndex, patch);
  }

  function selectType(type: DutyType) {
    if (entry && type !== draft.dutyType && (!hasTrain(type) || zeroDuty(type)))
      setNextType(type);
    else changeType(type);
  }

  function journeyClock(
    field: keyof typeof trainTimes,
    label: string,
    pairedField?: keyof typeof trainTimes,
  ) {
    const [date = "", time = ""] = draft[field].split("T");
    return (
      <Stack spacing={0.5}>
        <ClockField
          label={label}
          value={time}
          helperText=""
          onChange={(event) =>
            change({
              [field]: event.target.value
                ? `${date || draft.dutyDate}T${event.target.value}`
                : "",
            })
          }
        />
        {field !== "actualArrivalAt" && pairedField && draft[pairedField] && (
          <Typography variant="caption">
            Scheduled: {formatClock(draft[pairedField])}
          </Typography>
        )}
        <Box component="details">
          <Box component="summary">
            {field === "actualArrivalAt"
              ? "Arrival details"
              : `${date ? formatCivilDate(date) || "Date" : "Date"}${pairedField ? " / Schedule" : ""}`}
          </Box>
          <DateField
            label={`${label} date`}
            value={date || draft.dutyDate}
            onChange={(value) =>
              change({ [field]: value || time ? `${value}T${time}` : "" })
            }
          />
          {pairedField && (
            <CivilDateTime
              label={trainTimes[pairedField]}
              defaultDate={draft.dutyDate}
              value={draft[pairedField]}
              change={(value) => change({ [pairedField]: value })}
            />
          )}
        </Box>
      </Stack>
    );
  }

  function recordedClock(
    field: "actualDepartureAt" | "actualArrivalAt",
    label: "Departure" | "Arrival",
    pairedField: "scheduledDepartureAt" | "scheduledArrivalAt",
    projection: ProjectedCell<string> | undefined,
  ) {
    const editor = journeyClock(field, label, pairedField);
    const recorded =
      projection?.state === "value" ? formatClock(projection.value) : "";
    if (!recorded || recorded === formatClock(draft[field])) return editor;
    return (
      <Box component="details">
        <Box
          component="summary"
          aria-label={`Edit ${label.toLowerCase()} details`}
        >
          {recorded}
        </Box>
        {editor}
      </Box>
    );
  }

  function signing(
    field: keyof typeof signingTimes,
    label: string,
    value: string | null | undefined,
  ) {
    if (draft.dutyType === "MAINTENANCE") {
      const [date, clock] = (draft[field] || value || "").split("T");
      return (
        <Stack spacing={0.5}>
          <ClockField
            label={`${label} time`}
            value={clock ?? ""}
            helperText=""
            onChange={(event) =>
              change({
                [field]: event.target.value
                  ? `${date || draft.dutyDate}T${event.target.value}`
                  : "",
              })
            }
          />
          {date && date !== draft.dutyDate && (
            <Typography variant="caption">{formatCivilDate(date)}</Typography>
          )}
          <Box component="details">
            <Box component="summary">Date</Box>
            <DateField
              label={`${label} date`}
              value={date || draft.dutyDate}
              onChange={(nextDate) =>
                change({
                  [field]:
                    nextDate || clock ? `${nextDate}T${clock ?? ""}` : "",
                })
              }
            />
          </Box>
        </Stack>
      );
    }
    return zeroDuty(draft.dutyType) ? (
      "—"
    ) : (
      <Stack spacing={0.5}>
        <Typography>{formatClock(value) || "—"}</Typography>
        <Box component="details">
          <Box component="summary">Set {label}</Box>
          <CivilDateTime
            label={label}
            value={draft[field]}
            defaultDate={draft.dutyDate}
            change={(value) => change({ [field]: value })}
          />
        </Box>
      </Stack>
    );
  }

  function station(side: "from" | "to") {
    const code = `${side}StationCode` as const;
    const name = `${side}StationName` as const;
    return (
      <LookupField
        compact
        showOptionTitle={false}
        label={side === "from" ? "From Station" : "To Station"}
        value={draft[code]}
        search={stations}
        change={(value) => change({ [code]: value.toUpperCase(), [name]: "" })}
        choose={(option) =>
          change({ [code]: option.key, [name]: option.title })
        }
      />
    );
  }

  function minutes(field: keyof typeof durations) {
    return (
      <TextField
        label={durations[field]}
        value={row[field]}
        placeholder="HH:MM"
        onChange={(event) => editDetails({ [field]: event.target.value })}
      />
    );
  }

  return (
    <>
      <TableRow
        ref={start}
        aria-label={entry ? "Editing duty entry" : "New duty row"}
        inert={busy}
        sx={{
          "& td": { verticalAlign: "top", bgcolor: "background.default" },
          "& .MuiInputBase-root": {
            minHeight: 46,
            bgcolor: "background.paper",
          },
          "& summary": { cursor: "pointer", py: 1, fontWeight: 600 },
          "& details > :not(summary)": { mt: 1 },
          "& input": { fontSize: "1rem", px: 1 },
        }}
      >
        <TableCell>
          <form
            id={formId}
            noValidate
            onSubmit={(event) => void handleSubmit(submit)(event)}
          >
            <DutyDateSelect
              label="Date"
              placeholder="Select date"
              dates={dates}
              value={draft.dutyDate}
              change={(dutyDate) => {
                setDetailDate("");
                change({
                  dutyDate,
                  ...(!entry &&
                  draft.rows.length === 1 &&
                  draft.rows[0]?.dutyDate === draft.dutyDate
                    ? { rows: draft.rows.map((row) => ({ ...row, dutyDate })) }
                    : {}),
                });
              }}
            />
          </form>
        </TableCell>
        <TableCell>
          <LookupField
            compact
            label="Train No. / Duty Type"
            placeholder="Train / Duty"
            value={draft.trainNumber}
            submitLookup={() => lookupTrigger.current?.()}
            display={
              draft.dutyType === "TRAIN_DUTY"
                ? draft.trainNumber
                : (dutyChoices.find(({ type }) => type === draft.dutyType)
                    ?.key ?? "")
            }
            search={trains}
            fixed={dutyChoices}
            change={(trainNumber) => {
              if (draft.dutyType !== "TRAIN_DUTY") changeType("TRAIN_DUTY");
              change({ trainNumber });
            }}
            choose={(option) => {
              const special = dutyChoices.find((choice) => choice === option);
              if (special) return selectType(special.type);
              if (draft.dutyType !== "TRAIN_DUTY") changeType("TRAIN_DUTY");
              change({
                trainNumber: option.key,
                trainName: option.title,
                fromStationCode: draft.fromStationCode || option.from || "",
                toStationCode: draft.toStationCode || option.to || "",
              });
            }}
          />
          {draft.dutyType === "MAINTENANCE" && (
            <Typography
              variant="body2"
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.5,
                whiteSpace: "nowrap",
                "&::before, &::after": {
                  content: '""',
                  flex: 1,
                  borderTop: "1px solid",
                },
              }}
            >
              Maintenance Duty
            </Typography>
          )}
          {draft.trainName && (
            <Typography variant="body2">{draft.trainName}</Typography>
          )}
          {draft.dutyType === "TRAIN_DUTY" && (
            <Box component="details">
              <Box component="summary">Duty corrections</Box>
              {entry?.continuousDutyId ? (
                <TextField
                  select
                  fullWidth
                  label="Continuous duty"
                  value={
                    draft.continuousComplete === null
                      ? "automatic"
                      : draft.continuousComplete
                        ? "complete"
                        : "ongoing"
                  }
                  onChange={(event) =>
                    change({
                      continuousComplete: event.target.value === "complete",
                    })
                  }
                >
                  <MenuItem value="automatic" disabled>
                    Automatic Sign Off
                  </MenuItem>
                  <MenuItem value="ongoing">Without Sign Off</MenuItem>
                  <MenuItem value="complete">Complete duty</MenuItem>
                </TextField>
              ) : (
                <TextField
                  select
                  fullWidth
                  label="Duty"
                  value={
                    !linked
                      ? "single"
                      : draft.continuousDutyId !== "previous"
                        ? "start"
                        : draft.continuousComplete
                          ? "complete"
                          : "continue"
                  }
                  onChange={(event) => {
                    const mode = event.target.value;
                    change({
                      continuousDutyId:
                        mode === "single"
                          ? ""
                          : mode === "start"
                            ? crypto.randomUUID()
                            : "previous",
                      continuousComplete: mode === "complete",
                    });
                  }}
                >
                  <MenuItem value="single">Single journey</MenuItem>
                  <MenuItem value="start">Start without Sign Off</MenuItem>
                  <MenuItem value="continue">Continue previous duty</MenuItem>
                  <MenuItem value="complete">Complete previous duty</MenuItem>
                </TextField>
              )}
            </Box>
          )}
          {draft.dutyType === "TRAIN_DUTY" && (
            <InlineTrainSuggestions
              number={draft.trainNumber}
              date={draft.journeyDate || draft.dutyDate}
              editing={!!entry}
              current={draft}
              apply={change}
              autoFill={autoFill}
              lookupTrigger={lookupTrigger}
            />
          )}
          {openGroup && (
            <Typography variant="caption">Continuing the open duty.</Typography>
          )}
          {draft.dutyType === "IN_ROUTE" && (
            <InRouteClassificationField
              value={draft.inRouteClassification}
              change={(inRouteClassification) =>
                change({ inRouteClassification })
              }
            />
          )}
          <Box component="details">
            <Box component="summary">
              {train ? "Journey details" : "Duty note"}
            </Box>
            <TextField
              fullWidth
              label="Duty description"
              value={draft.description}
              onChange={(event) => change({ description: event.target.value })}
            />
            {train && (
              <DateField
                label="Origin service date"
                value={draft.journeyDate || draft.dutyDate}
                onChange={(journeyDate) => change({ journeyDate })}
              />
            )}
          </Box>
        </TableCell>
        <TableCell>{train ? station("from") : "—"}</TableCell>
        <TableCell>{train && !arrivalRow ? station("to") : "—"}</TableCell>
        <TableCell>
          {train
            ? recordedClock(
                "actualDepartureAt",
                "Departure",
                "scheduledDepartureAt",
                primary?.journeyProjection?.departure,
              )
            : "—"}
        </TableCell>
        <TableCell>
          {train && !arrivalRow
            ? recordedClock(
                "actualArrivalAt",
                "Arrival",
                "scheduledArrivalAt",
                primary?.journeyProjection?.arrival,
              )
            : "—"}
        </TableCell>
        <TableCell>
          {showSignOn &&
            signing(
              "manualSignOnAt",
              "Sign On",
              preview?.signing?.effectiveSignOnAt,
            )}
        </TableCell>
        <TableCell>
          {showSignOff &&
            (arrivalRow && primary?.journeyProjection?.signOff.state !== "value"
              ? "—"
              : signing(
                  "manualSignOffAt",
                  "Sign Off",
                  preview?.signing?.effectiveSignOffAt,
                ))}
        </TableCell>
        <TableCell>
          {[formatDuration(primary?.runningMinutes), primary?.column8Marker]
            .filter(Boolean)
            .join(" · ")}
        </TableCell>
        <TableCell>
          <Typography>
            {formatDuration(calculated?.effectiveDutyMinutes) || "—"}
          </Typography>
          {!zeroDuty(draft.dutyType) && (
            <Box component="details">
              <Box component="summary">Override</Box>
              {minutes("manualDutyMinutes")}
            </Box>
          )}
        </TableCell>
        <TableCell>
          <Typography>
            {formatDuration(calculated?.effectiveProgressiveMinutes) || "—"}
          </Typography>
          <Box component="details">
            <Box component="summary">Checkpoint</Box>
            {minutes("progressiveOverrideMinutes")}
            {continuations.length > 0 && (
              <DutyDateSelect
                label="Day for overrides"
                dates={dates}
                value={mainDate}
                change={setDetailDate}
              />
            )}
          </Box>
        </TableCell>
        <TableCell />
        <TableCell />
        <TableCell />
      </TableRow>
      {continuations.map((next) => {
        const project = <T,>(
          cell: ProjectedCell<T> | undefined,
          format: (v: T) => string,
        ) =>
          cell?.state === "value"
            ? format(cell.value)
            : cell?.state === "not-applicable"
              ? "—"
              : "";
        const journey = next.journeyProjection;
        const stationText = (station: { code: string | null }) =>
          station.code ?? "";
        const values = [
          formatCivilDate(next.date),
          [
            project(journey?.trainNumber, (v) => v),
            journey?.representation === "in-route" ? "In Route" : "",
          ]
            .filter(Boolean)
            .join(" · "),
          project(journey?.fromStation, stationText),
          next === arrivalRow
            ? station("to")
            : project(journey?.toStation, stationText),
          project(journey?.departure, formatClock),
          next === arrivalRow
            ? recordedClock(
                "actualArrivalAt",
                "Arrival",
                "scheduledArrivalAt",
                journey?.arrival,
              )
            : project(journey?.arrival, formatClock),
          project(journey?.signOn, formatClock),
          journey?.signOff.state === "value"
            ? signing("manualSignOffAt", "Sign Off", journey.signOff.value)
            : project(journey?.signOff, formatClock),
          next.column8Marker,
          formatDuration(next.effectiveDutyMinutes),
          formatDuration(next.effectiveProgressiveMinutes),
          null,
          null,
          null,
        ];
        return (
          <TableRow
            key={next.date}
            aria-label={`Calculated continuation for ${formatCivilDate(next.date)}`}
          >
            {values.map((value, index) => (
              <TableCell key={index}>{value}</TableCell>
            ))}
          </TableRow>
        );
      })}
      {provisional.map(({ date, destination }) => {
        const values = [
          formatCivilDate(date),
          [draft.trainNumber, destination ? "" : "In Route"]
            .filter(Boolean)
            .join(" · "),
          "",
          destination ? draft.toStationCode : "",
        ];
        return (
          <TableRow
            key={date}
            aria-label={`Provisional continuation for ${formatCivilDate(date)}`}
          >
            {Array.from({ length: 14 }, (_, index) => (
              <TableCell key={index}>{values[index]}</TableCell>
            ))}
          </TableRow>
        );
      })}
      <TableRow className="duty-editor-actions">
        <TableCell colSpan={14} sx={{ position: "relative" }}>
          <Stack
            spacing={1}
            sx={{
              position: "sticky",
              left: 8,
              width: "min(100%, 540px)",
              "& .MuiButton-root": { minHeight: 44 },
            }}
          >
            {provisional.length > 0 && (
              <Typography role="status">{provisionalNotice}</Typography>
            )}
            {reviewCandidates.length > 1 && (
              <Button disabled={busy} onClick={() => setReviewSaved(true)}>
                Review continuous duty
              </Button>
            )}
            {issue && <ErrorState message={issue} />}
            {mutation.message && <ErrorState message={mutation.message} />}
            {mutation.issues.map((message) => (
              <Typography key={message}>{message}</Typography>
            ))}
            {mutation.busy && <SaveStatus state="saving" />}
            <Stack direction="row" spacing={1}>
              <Button
                form={formId}
                type="submit"
                variant="contained"
                disabled={busy || (!!entry && !isDirty)}
              >
                Save Entry
              </Button>
              <Button
                variant="outlined"
                onClick={cancel}
                disabled={mutation.busy}
              >
                {mutation.blocked ? "Refresh register" : "Cancel"}
              </Button>
            </Stack>
          </Stack>
          <ConfirmationDialog
            open={!!pendingDuty}
            title="Continue the previous duty?"
            message={`${
              pendingDuty?.previousJourneys.some(
                ({ type }) => type === "MAINTENANCE",
              )
                ? "Did you continue straight from Maintenance Duty into this train duty without signing off?"
                : "Did you work these trains and the new journey without signing off between them?"
            } ${
              pendingDuty?.previousJourneys
                .map(
                  ({ train, dutyDate, type }) =>
                    `${type === "MAINTENANCE" ? "Maintenance Duty" : (train.number ?? "Train")} (${formatCivilDate(dutyDate)})`,
                )
                .join(", ") ?? ""
            }`}
            confirmLabel="Yes"
            cancelLabel="No"
            onDismiss={() => setPendingDuty(undefined)}
            onCancel={() => {
              if (pendingDuty) saveNewDuty(pendingDuty.data);
              setPendingDuty(undefined);
            }}
            onConfirm={() => {
              if (pendingDuty)
                saveNewDuty({
                  ...pendingDuty.data,
                  continuousDutyId: "previous",
                  continuousComplete: null,
                  confirmContinuousEntryIds: pendingDuty.previousJourneys.map(
                    ({ id }) => id,
                  ),
                });
              setPendingDuty(undefined);
            }}
          />
          <ConfirmationDialog
            open={reviewSaved && reviewCandidates.length > 1}
            title="One continuous duty?"
            message={`Did you work these trains without signing off between them? ${reviewCandidates
              .map(
                (journey) =>
                  `${journey.train.number ?? "Train"} (${formatCivilDate(journey.dutyDate)})`,
              )
              .join(", ")}`}
            confirmLabel="Yes"
            cancelLabel="No"
            onCancel={() => setReviewSaved(false)}
            onConfirm={() => {
              setReviewSaved(false);
              if (!entry || reviewCandidates.length < 2) return;
              void mutation.submit(
                () =>
                  dutyApi.update(entry.id, {
                    linkContinuousEntryIds: reviewCandidates
                      .filter(({ id }) => id !== entry.id)
                      .map(({ id }) => id),
                  }),
                saved,
              );
            }}
          />
          <ConfirmationDialog
            open={Boolean(discard)}
            title="Discard unsaved changes?"
            message="Your changes to this duty have not been saved."
            cancelLabel="Continue Editing"
            confirmLabel="Discard Changes"
            destructive
            onCancel={() => setDiscard(null)}
            onConfirm={() => discard?.run()}
          />
          <ConfirmationDialog
            open={Boolean(nextType)}
            title="Change duty type?"
            message="The new type will clear incompatible details. Other duty details will be kept."
            cancelLabel="Keep current type"
            confirmLabel="Change type"
            onCancel={() => setNextType(undefined)}
            onConfirm={() => {
              if (nextType) changeType(nextType);
              setNextType(undefined);
            }}
          />
        </TableCell>
      </TableRow>
    </>
  );
}
