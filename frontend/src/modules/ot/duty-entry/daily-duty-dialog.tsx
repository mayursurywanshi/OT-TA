import {
  Autocomplete,
  Box,
  Button,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  ClockField,
  DateField,
} from "../../../components/common/civil-fields.js";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { ErrorState } from "../../../components/common/feedback.js";
import { trainApi } from "../../train/train/train-api.js";
import { RegisterEditDialog } from "../register/register-edit-dialog.js";
import { useRegisterMutation } from "../register/register-mutation.js";
import {
  changeDailyCreate,
  applyDailyTrainDetails,
  dailyChangeNotice,
  needsArrivalDate,
  dailyDefaults,
  dailyDraft,
  dailyTimes,
  omitUnsetCreateFields,
  visibleTimes,
} from "./daily-duty-data.js";
import type {
  CachedTrain,
  DailyDuty,
  DailyTrainDetails,
  TimeField,
} from "./daily-duty-data.js";
import { dutyApi } from "./duty-api.js";
import {
  CivilDateTime,
  DutyDateSelect,
  fieldGrid,
  InRouteClassificationField,
} from "./duty-fields.js";
import { dutyLabels, dutyPayload } from "./duty-form-data.js";
import type { Entry } from "./duty-form-data.js";
import {
  OnlineTrainLookup,
  onlineTrainLabels,
  type OnlineTrainValues,
} from "./online-train-lookup.js";

const detailKeys = [
  "trainName",
  "fromStationCode",
  "fromStationName",
  "toStationCode",
  "toStationName",
  "scheduledDepartureAt",
  "scheduledArrivalAt",
] as const;

type SpecialType = "MAINTENANCE" | "TR" | "LAP" | "IN_ROUTE";
type Choice =
  | { type: SpecialType; label: string }
  | { type: "TRAIN_DUTY"; label: string; train: CachedTrain };
const specialTypes: SpecialType[] = ["MAINTENANCE", "TR", "LAP", "IN_ROUTE"];
const dailyGrid = {
  ...fieldGrid,
  gridTemplateColumns:
    "repeat(auto-fit, minmax(min(100%, max(215px, 48%)), 1fr))",
};
const specialChoices: Choice[] = specialTypes.map((type) => ({
  type,
  label: dutyLabels[type],
}));

function DailyDutyChoice({
  input,
  change,
}: {
  input: DailyDuty;
  change: (patch: Partial<DailyDuty>) => void;
}) {
  const [term, setTerm] = useState("");
  const [result, setResult] = useState<{ term: string; choices: Choice[] }>();
  const query = term.trim();
  useEffect(() => {
    if (!query) return;
    let current = true;
    const timer = setTimeout(() => {
      void trainApi.list({ search: query, limit: "10" }).then((response) => {
        if (!current) return;
        const choices: Choice[] = response.ok
          ? response.data.items.map((train) => ({
              type: "TRAIN_DUTY",
              label: train.trainNumber,
              train: {
                number: train.trainNumber,
                name: train.trainName,
                fromCode: train.fromStationCode,
                toCode: train.toStationCode,
              },
            }))
          : [];
        setResult({ term: query, choices });
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <Autocomplete<Choice, false, false, true>
      freeSolo
      openOnFocus
      options={[
        ...specialChoices,
        ...(result?.term === query ? result.choices : []),
      ]}
      getOptionKey={(option) =>
        typeof option === "string" ? option : `${option.type}:${option.label}`
      }
      getOptionLabel={(option) =>
        typeof option === "string" ? option : option.label
      }
      filterOptions={(options) => options}
      inputValue={
        input.type === "TRAIN_DUTY" ? input.number : dutyLabels[input.type]
      }
      onInputChange={(_, text, reason) => {
        if (reason === "input" || reason === "clear") {
          setTerm(text);
          change({ type: "TRAIN_DUTY", number: text, cached: undefined });
        }
      }}
      onChange={(_, option) => {
        if (!option || typeof option === "string") return;
        setTerm("");
        change(
          option.type === "TRAIN_DUTY"
            ? {
                type: option.type,
                number: option.train.number,
                cached: option.train,
              }
            : { type: option.type, cached: undefined },
        );
      }}
      renderOption={(props, option) => {
        const { key, ...attributes } = props;
        return (
          <li key={key} {...attributes}>
            {option.label}
            {option.type === "TRAIN_DUTY" && option.train.name
              ? ` · ${option.train.name}`
              : ""}
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Train No. / Duty"
          helperText="Type a train number or select a duty from the list."
        />
      )}
    />
  );
}

export function DailyDutyFields({
  input,
  dates,
  change,
  explicitArrivalDate = false,
}: {
  input: DailyDuty;
  dates: string[];
  change: (patch: Partial<DailyDuty>) => void;
  explicitArrivalDate?: boolean;
}) {
  const [showDates, setShowDates] = useState(false);
  const [showInRouteSigning, setShowInRouteSigning] = useState(false);
  const signingVisible =
    input.inRouteClassification === "partial-day" ||
    showInRouteSigning ||
    Boolean(input.clocks.manualSignOnAt || input.clocks.manualSignOffAt);
  const fields = visibleTimes(input.type, signingVisible);
  const differentDate = fields.some(
    (key) =>
      input.clocks[key] && input.dates[key] && input.dates[key] !== input.date,
  );
  function clockChange(key: TimeField, value: string) {
    change({ clocks: { ...input.clocks, [key]: value } });
  }

  return (
    <Stack spacing={2}>
      <Box sx={dailyGrid}>
        <DutyDateSelect
          label="Date"
          dates={dates}
          value={input.date}
          change={(date) => change({ date })}
        />
        <DailyDutyChoice input={input} change={change} />
      </Box>
      {input.type === "IN_ROUTE" && (
        <InRouteClassificationField
          value={input.inRouteClassification}
          change={(inRouteClassification) => change({ inRouteClassification })}
        />
      )}
      {input.type === "IN_ROUTE" && !signingVisible && (
        <Button
          sx={{ alignSelf: "start" }}
          onClick={() => setShowInRouteSigning(true)}
        >
          Add signing times
        </Button>
      )}
      {fields.length > 0 && (
        <>
          <Box sx={dailyGrid}>
            {fields.map((key) => (
              <Stack key={key} spacing={1}>
                <ClockField
                  label={dailyTimes[key]}
                  value={input.clocks[key]}
                  onChange={(event) => clockChange(key, event.target.value)}
                />
                {(showDates ||
                  differentDate ||
                  (explicitArrivalDate &&
                    key === "actualArrivalAt" &&
                    input.clocks.actualArrivalAt.trim())) && (
                  <DateField
                    label={`${dailyTimes[key]} date`}
                    value={
                      input.dates[key] ||
                      (explicitArrivalDate && key === "actualArrivalAt"
                        ? ""
                        : input.date)
                    }
                    onChange={(date) =>
                      change({
                        dates: {
                          ...input.dates,
                          [key]: date || undefined,
                        },
                      })
                    }
                  />
                )}
              </Stack>
            ))}
          </Box>
          {!showDates && !differentDate && (
            <Button
              sx={{ alignSelf: "start" }}
              onClick={() => setShowDates(true)}
            >
              Set dates for overnight times
            </Button>
          )}
          {(showDates || differentDate) && (
            <Typography variant="body2">
              Choose the actual date for each entered time.
            </Typography>
          )}
        </>
      )}
    </Stack>
  );
}

export function DailyDutyDialog({
  registerId,
  dates,
  entry,
  close,
  saved,
  reconcile,
}: {
  registerId: number;
  dates: string[];
  entry?: Entry;
  close: () => void;
  saved: (entry: Entry) => void;
  reconcile: () => void;
}) {
  const {
    control,
    getValues,
    setValue,
    handleSubmit,
    formState: { isDirty },
  } = useForm<{ daily: DailyDuty }>({
    defaultValues: { daily: dailyDefaults(dates[0] ?? "", entry) },
  });
  const input = useWatch({ control, name: "daily" });
  const mutation = useRegisterMutation(true);
  const [issue, setIssue] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const current = dailyDraft(input, entry);

  function applyTrainDetails(details: OnlineTrainValues) {
    setValue("daily", applyDailyTrainDetails(getValues("daily"), details), {
      shouldDirty: true,
    });
  }

  function save(daily: DailyDuty, confirmed = false) {
    setIssue("");
    if (
      daily.type === "TRAIN_DUTY" &&
      !daily.number.trim() &&
      !(entry?.type === "TRAIN_DUTY" && entry.train.number === null)
    ) {
      setIssue("Enter a train number or select a special duty.");
      return;
    }
    if (
      daily.type === "TRAIN_DUTY" &&
      !daily.cached &&
      daily.number.trim() !== entry?.train.number &&
      specialChoices.some(
        (choice) =>
          choice.label.toLowerCase() === daily.number.trim().toLowerCase(),
      )
    ) {
      setIssue("Select the special duty from the list.");
      return;
    }
    if (needsArrivalDate(daily)) {
      setIssue("Choose the arrival date for the entered arrival time.");
      return;
    }
    const payload = dutyPayload(dailyDraft(daily, entry), entry);
    if (!payload.parsed.success) {
      const key = payload.parsed.error.issues[0]?.path[0];
      if (key && key in dailyTimes)
        setIssue(`Enter a valid ${dailyTimes[key as TimeField]} in HH:MM.`);
      else
        setIssue(
          key === "trainNumber"
            ? "Enter a train number of at most 64 characters."
            : "Check the date and duty fields. Save requires a valid change.",
        );
      return;
    }
    const notice = dailyChangeNotice(daily, entry);
    if (notice && !confirmed) {
      setConfirmation(notice);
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
      title={entry ? "Edit Duty Entry" : "Add Duty Entry"}
      dirty={isDirty}
      allowUnchanged={!entry}
      mutation={mutation}
      onSubmit={(event) => void handleSubmit(({ daily }) => save(daily))(event)}
      close={close}
      reconcile={reconcile}
      saveLabel={entry ? "Save changes" : "Save Duty Entry"}
    >
      <DailyDutyFields
        input={input}
        dates={dates}
        explicitArrivalDate
        change={(patch) => {
          const daily = getValues("daily");
          const next = entry
            ? {
                ...daily,
                ...patch,
                ...(patch.type &&
                  patch.type !== daily.type && {
                    inRouteClassification: "unknown" as const,
                  }),
              }
            : changeDailyCreate(daily, patch);
          if (next.number !== daily.number || next.type !== daily.type)
            delete next.onlineDetails;
          setValue("daily", next, { shouldDirty: true });
        }}
      />
      {input.type === "TRAIN_DUTY" && (
        <>
          <OnlineTrainLookup
            key={entry?.id ?? "new-entry"}
            number={input.number}
            date={input.date}
            editing={!!entry}
            current={current}
            apply={applyTrainDetails}
          />
          {input.onlineDetails && (
            <Box sx={dailyGrid}>
              {detailKeys.map((key) => {
                const change = (value: string) => {
                  const details: DailyTrainDetails = {
                    ...getValues("daily").onlineDetails,
                    [key]: value,
                  };
                  setValue("daily.onlineDetails", details, {
                    shouldDirty: true,
                  });
                };
                return key === "scheduledDepartureAt" ||
                  key === "scheduledArrivalAt" ? (
                  <CivilDateTime
                    key={key}
                    label={onlineTrainLabels[key]}
                    value={current[key]}
                    change={change}
                  />
                ) : (
                  <TextField
                    key={key}
                    label={onlineTrainLabels[key]}
                    value={current[key]}
                    onChange={(event) => change(event.target.value)}
                  />
                );
              })}
            </Box>
          )}
        </>
      )}
      {issue && <ErrorState message={issue} />}
      <ConfirmationDialog
        open={Boolean(confirmation)}
        title="Confirm duty change?"
        message={confirmation}
        cancelLabel="Continue Editing"
        confirmLabel="Save change"
        onCancel={() => setConfirmation("")}
        onConfirm={() => {
          setConfirmation("");
          save(getValues("daily"), true);
        }}
      />
    </RegisterEditDialog>
  );
}
