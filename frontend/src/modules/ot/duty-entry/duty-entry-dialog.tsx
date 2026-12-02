import {
  Box,
  Button,
  Divider,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { DateField } from "../../../components/common/civil-fields.js";
import { ErrorState } from "../../../components/common/feedback.js";
import { stationApi } from "../../train/station/station-api.js";
import { trainApi } from "../../train/train/train-api.js";
import { RegisterEditDialog } from "../register/register-edit-dialog.js";
import { useRegisterMutation } from "../register/register-mutation.js";
import { dutyApi } from "./duty-api.js";
import {
  CivilDateTime,
  DutyDateSelect,
  fieldGrid,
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

const lookupFields = [
  ["trainNumber", "trainName"],
  ["fromStationCode", "fromStationName"],
  ["toStationCode", "toStationName"],
] as const;

async function trains(search: string) {
  const result = await trainApi.list({ search, limit: "10" });
  return result.ok
    ? result.data.items.map((item) => ({
        key: item.trainNumber,
        title: item.trainName ?? "",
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

export function DutyEntryDialog({
  registerId,
  dates,
  entry,
  rowId,
  close,
  saved,
  reconcile,
}: {
  registerId: number;
  dates: string[];
  entry?: Entry;
  rowId?: number;
  close: () => void;
  saved: (entry: Entry) => void;
  reconcile: () => void;
}) {
  const initial = makeDraft(dates[0] ?? "", entry);
  const {
    control,
    setValue,
    getValues,
    handleSubmit,
    formState: { isDirty },
  } = useForm<{ draft: DutyDraft }>({ defaultValues: { draft: initial } });
  const draft = useWatch({ control, name: "draft" });
  const [issue, setIssue] = useState("");
  const [nextType, setNextType] = useState<DutyType>();
  const mutation = useRegisterMutation(true);
  const focusedRow =
    rowId === undefined
      ? undefined
      : draft.rows.findIndex((row) => row.rowId === rowId);

  function change(patch: Partial<DutyDraft>) {
    setValue(
      "draft",
      { ...getValues("draft"), ...patch },
      { shouldDirty: true },
    );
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
      void mutation.submit(() => dutyApi.create(registerId, data), saved);
    } else if (entry?.registerId === registerId) {
      const data = payload.parsed.data;
      void mutation.submit(() => dutyApi.update(entry.id, data), saved);
    }
  }

  return (
    <RegisterEditDialog
      title={
        focusedRow !== undefined
          ? "Edit selected duty row"
          : entry
            ? "Advanced Edit Duty Entry"
            : "Advanced Add Duty Entry"
      }
      dirty={isDirty}
      allowUnchanged={!entry}
      mutation={mutation}
      onSubmit={(event) => void handleSubmit(submit)(event)}
      close={close}
      reconcile={reconcile}
      saveLabel={entry ? "Save changes" : "Save Duty Entry"}
    >
      <Stack spacing={2}>
        {focusedRow === undefined && (
          <>
            <Box sx={fieldGrid}>
              <DutyDateSelect
                label="Duty Date"
                dates={dates}
                value={draft.dutyDate}
                change={(dutyDate) =>
                  change({
                    dutyDate,
                    ...(!entry &&
                    draft.rows.length === 1 &&
                    draft.rows[0]?.dutyDate === draft.dutyDate
                      ? {
                          rows: draft.rows.map((row) => ({ ...row, dutyDate })),
                        }
                      : {}),
                  })
                }
              />
              <TextField
                select
                label="Duty Type"
                value={draft.dutyType}
                onChange={(event) => {
                  const type = event.target.value as DutyType;
                  if (
                    entry &&
                    type !== draft.dutyType &&
                    (!hasTrain(type) || zeroDuty(type))
                  )
                    setNextType(type);
                  else changeType(type);
                }}
              >
                {Object.entries(dutyLabels).map(([type, label]) => (
                  <MenuItem key={type} value={type}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Duty description"
                value={draft.description}
                onChange={(e) => change({ description: e.target.value })}
              />
            </Box>
            {draft.dutyType === "IN_ROUTE" && (
              <InRouteClassificationField
                value={draft.inRouteClassification}
                change={(inRouteClassification) =>
                  change({ inRouteClassification })
                }
              />
            )}
            {hasTrain(draft.dutyType) && (
              <>
                <DateField
                  label="Journey Date"
                  value={draft.journeyDate}
                  onChange={(journeyDate) => change({ journeyDate })}
                />
                {lookupFields.map(([code, name]) => (
                  <Box key={code} sx={fieldGrid}>
                    <LookupField
                      label={trainFields[code]}
                      value={draft[code]}
                      search={code === "trainNumber" ? trains : stations}
                      change={(value) => change({ [code]: value })}
                      choose={(option) =>
                        change({ [code]: option.key, [name]: option.title })
                      }
                    />
                    <TextField
                      label={trainFields[name]}
                      value={draft[name]}
                      onChange={(e) => change({ [name]: e.target.value })}
                    />
                  </Box>
                ))}
                <TextField
                  label={trainFields.trainSource}
                  value={draft.trainSource}
                  onChange={(event) =>
                    change({ trainSource: event.target.value })
                  }
                />
                <CivilDateTime
                  label={trainFields.trainRetrievedAt}
                  value={
                    draft.trainRetrievedAt.endsWith("Z")
                      ? draft.trainRetrievedAt.slice(0, 16)
                      : draft.trainRetrievedAt
                  }
                  change={(value) =>
                    change({
                      trainRetrievedAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(
                        value,
                      )
                        ? value + ":00Z"
                        : value,
                    })
                  }
                />
                {(Object.keys(trainTimes) as (keyof typeof trainTimes)[]).map(
                  (field) => (
                    <CivilDateTime
                      key={field}
                      label={trainTimes[field]}
                      value={draft[field]}
                      change={(value) => change({ [field]: value })}
                    />
                  ),
                )}
              </>
            )}
            {!zeroDuty(draft.dutyType) &&
              (Object.keys(signingTimes) as (keyof typeof signingTimes)[]).map(
                (field) => (
                  <CivilDateTime
                    key={field}
                    label={signingTimes[field]}
                    value={draft[field]}
                    change={(value) => change({ [field]: value })}
                  />
                ),
              )}
          </>
        )}
        <Divider />
        <Typography component="h3" variant="h4">
          Duty rows
        </Typography>
        {draft.rows.map(
          (row, index) =>
            (focusedRow === undefined || index === focusedRow) && (
              <Stack key={row.rowId ?? `new-${index}`} spacing={1.5}>
                <Typography>
                  {row.rowId === undefined
                    ? `New row ${index + 1}`
                    : `Row ID ${row.rowId}`}
                </Typography>
                <Box sx={fieldGrid}>
                  <DutyDateSelect
                    label={`Row ${index + 1} date`}
                    dates={dates}
                    value={row.dutyDate}
                    change={(dutyDate) => changeRow(index, { dutyDate })}
                  />
                  {(Object.keys(durations) as (keyof typeof durations)[])
                    .filter(
                      (field) =>
                        field !== "manualDutyMinutes" ||
                        !zeroDuty(draft.dutyType),
                    )
                    .map((field) => (
                      <TextField
                        key={field}
                        label={durations[field]}
                        value={row[field]}
                        helperText="Hours:minutes. Blank means unset."
                        onChange={(e) =>
                          changeRow(index, { [field]: e.target.value })
                        }
                      />
                    ))}
                  <TextField
                    select
                    label="Night in Bed"
                    value={row.nightInBed}
                    slotProps={{ inputLabel: { shrink: true } }}
                    onChange={(e) =>
                      changeRow(index, {
                        nightInBed: e.target.value as RowDraft["nightInBed"],
                      })
                    }
                  >
                    <MenuItem value="">Not specified</MenuItem>
                    <MenuItem value="yes">Yes</MenuItem>
                    <MenuItem value="no">No</MenuItem>
                  </TextField>
                  <TextField
                    label="Periodic rest note"
                    value={row.periodicRestNote}
                    onChange={(e) =>
                      changeRow(index, { periodicRestNote: e.target.value })
                    }
                  />
                </Box>
                {focusedRow === undefined && (
                  <Button
                    sx={{ alignSelf: "start" }}
                    onClick={() =>
                      change({
                        rows: getValues("draft").rows.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    Remove row {index + 1}
                  </Button>
                )}
                <Divider />
              </Stack>
            ),
        )}
        {focusedRow === undefined && (
          <Button
            sx={{ alignSelf: "start" }}
            disabled={
              !dates.some(
                (date) => !draft.rows.some((row) => row.dutyDate === date),
              )
            }
            onClick={() => {
              const current = getValues("draft");
              const date = dates.find(
                (candidate) =>
                  !current.rows.some((row) => row.dutyDate === candidate),
              );
              if (date) change({ rows: [...current.rows, makeRow(date)] });
            }}
          >
            Add associated row
          </Button>
        )}
        {issue && <ErrorState message={issue} />}
      </Stack>
      <ConfirmationDialog
        open={Boolean(nextType)}
        title="Change duty type?"
        message="Saving the new type will clear any incompatible train, signing or manual-duty values. Other row details will be kept."
        cancelLabel="Keep current type"
        confirmLabel="Change type"
        onCancel={() => setNextType(undefined)}
        onConfirm={() => {
          if (nextType) changeType(nextType);
          setNextType(undefined);
        }}
      />
    </RegisterEditDialog>
  );
}
