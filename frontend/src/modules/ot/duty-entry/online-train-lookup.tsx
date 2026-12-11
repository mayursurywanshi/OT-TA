import { Button, Stack, Typography } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import type { TrainLookupResult } from "../../../../../shared/types/train/online-lookup.js";
import { formatCivilDateTime } from "../../../utils/civil-format.js";
import { trainFields, trainTimes } from "./duty-form-data.js";
import { useOnlineTrainLookup } from "./use-online-train-lookup.js";

export const onlineTrainLabels = {
  trainName: trainFields.trainName,
  fromStationCode: trainFields.fromStationCode,
  fromStationName: trainFields.fromStationName,
  toStationCode: trainFields.toStationCode,
  toStationName: trainFields.toStationName,
  ...trainTimes,
};
export type OnlineTrainField = keyof typeof onlineTrainLabels;
export type OnlineTrainValues = Partial<Record<OnlineTrainField, string>>;
type Found = Extract<TrainLookupResult, { kind: "found" }>;
export type OnlineTrainProps = {
  number: string;
  date: string;
  editing: boolean;
  current: OnlineTrainValues;
  apply: (patch: OnlineTrainValues) => void;
};

export function trainLookupReceipt(result: Found) {
  const indiaTime = new Date(Date.parse(result.retrievedAt) + 19_800_000)
    .toISOString()
    .slice(0, 16);
  return `Retrieved ${formatCivilDateTime(indiaTime)} IST. ${
    result.status === "completed"
      ? "Completed journey. These are historical timings."
      : result.sourceStale
        ? "Live report is stale. Verify actual times."
        : "Timings are for the selected service date."
  }`;
}

export function lookupDisrupted(result: Found) {
  return ["cancelled", "diverted", "rescheduled", "short-terminated"].includes(
    result.status,
  );
}

export function trainSuggestions(result: Found): OnlineTrainValues {
  const arrivalAllowed = !result.arrivalBoundaryReviewRequired;
  const actualsAllowed =
    !lookupDisrupted(result) &&
    (!result.sourceStale || result.status === "completed");
  return {
    trainName: result.trainName,
    fromStationCode: result.origin.code,
    fromStationName: result.origin.name,
    toStationCode: result.destination.code,
    toStationName: result.destination.name,
    ...(result.scheduledDeparture && {
      scheduledDepartureAt: result.scheduledDeparture.at,
    }),
    ...(result.actualDeparture &&
      actualsAllowed && { actualDepartureAt: result.actualDeparture.at }),
    ...(arrivalAllowed &&
      result.scheduledArrival && {
        scheduledArrivalAt: result.scheduledArrival.at,
      }),
    ...(arrivalAllowed &&
      actualsAllowed &&
      result.actualArrival &&
      result.arrivalAutoApplyAllowed && {
        actualArrivalAt: result.actualArrival.at,
      }),
  };
}

const statuses = {
  disabled: "Online lookup unavailable.",
  "invalid-request": "Check the train number and duty date.",
  offline: "Internet unavailable. You can enter details manually.",
  authentication:
    "The API key was rejected. Load a replacement key or enter details manually.",
  permission:
    "The API key lacks train lookup permission. Enter details manually or use a key with the required access.",
  quota: "Monthly API quota exhausted. Enter details manually.",
  "rate-limited": "API request limit reached. Try again later.",
  timeout: "Train lookup timed out.",
  "provider-unavailable":
    "Automatic train lookup is temporarily unavailable. Enter timings manually.",
  "invalid-response": "The provider returned invalid train information.",
  cancelled: "Lookup cancelled. Manual entry is available.",
  busy: "Train lookup is busy.",
  "credential-unavailable": "API credential not configured.",
} satisfies Record<
  Extract<TrainLookupResult, { kind: "error" }>["code"],
  string
>;

export function lookupDiagnosticText(
  result: Extract<TrainLookupResult, { kind: "error" }>,
) {
  const detail = result.diagnostic;
  if (!detail) return;
  const system =
    detail.hop === "gateway" ? "Private lookup gateway" : "RailCore";
  const descriptions = {
    connection: "Connection failed. Check the network and gateway.",
    refused:
      "Connection refused. Check that the gateway is running and reachable.",
    dns: "Address could not be resolved. Check the network or proxy.",
    proxy: "Proxy connection or authentication failed.",
    tls: "The secure connection failed. Check certificate trust, address and expiry.",
    timeout: "The request timed out.",
    authentication:
      detail.hop === "gateway"
        ? "The session token was rejected."
        : "The provider credential was rejected.",
    permission: "This account does not have permission for the lookup.",
    http: detail.httpStatus
      ? `HTTP ${detail.httpStatus}.`
      : "Service unavailable.",
    response: "The service returned an invalid or incomplete response.",
  };
  return `${system}: ${descriptions[detail.reason]} Enter timings manually if needed.`;
}

const unavailableMessages = {
  "train-not-found":
    "Train not found. Check the number or enter details manually.",
  "no-historical-data":
    "Historical journey information is unavailable. Enter details manually.",
  "no-run":
    "No train run was returned for this date. Check the date or enter details manually.",
} satisfies Record<
  Extract<TrainLookupResult, { kind: "unavailable" }>["reason"],
  string
>;

function display(value: string) {
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)
    ? formatCivilDateTime(value)
    : value;
}

function OnlineTrainLookupPanel({
  number,
  date,
  editing,
  current,
  apply,
}: OnlineTrainProps) {
  const lookup = useOnlineTrainLookup(number, date);
  const [review, setReview] = useState("");
  const reviewHeading = useRef<HTMLParagraphElement>(null);
  const statusText = useRef<HTMLParagraphElement>(null);
  const result = lookup.result;
  const found = result?.kind === "found" ? result : undefined;
  const rows = found
    ? (Object.entries(trainSuggestions(found)) as [OnlineTrainField, string][])
    : [];
  const reviewOpen = !!found && review === lookup.identity;
  useEffect(() => {
    if (reviewOpen) reviewHeading.current?.focus();
  }, [reviewOpen]);
  const replacing = rows.some(
    ([key, value]) => current[key] && current[key] !== value,
  );
  const disrupted =
    !!found &&
    ["cancelled", "diverted", "rescheduled", "short-terminated"].includes(
      found.status,
    );
  const reference =
    found?.scheduledDeparture?.basis === "reference-timetable" ||
    found?.scheduledArrival?.basis === "reference-timetable";
  const message = !lookup.available
    ? "Online lookup unavailable."
    : lookup.credentialBusy
      ? "Updating API credential session."
      : !lookup.configured
        ? "API credential not configured."
        : result?.kind === "loading"
          ? "Fetching train details."
          : result?.kind === "error"
            ? (lookupDiagnosticText(result) ?? statuses[result.code])
            : result?.kind === "unavailable"
              ? unavailableMessages[result.reason]
              : found
                ? found.actualCompleteness === "complete" &&
                  found.arrivalAutoApplyAllowed &&
                  found.scheduledDeparture &&
                  found.scheduledArrival &&
                  !reference
                  ? "Complete train details available."
                  : "Partial train details available."
                : lookup.manualRefreshRequired
                  ? "API credential configured. Refresh to look up train details."
                  : "API credential configured.";

  return (
    <Stack spacing={0.75}>
      <Stack role="status" aria-live="polite" aria-atomic="true" spacing={0.5}>
        <Typography ref={statusText} tabIndex={-1} variant="body2">
          {message}
        </Typography>
        {found && (
          <Typography variant="body2">{trainLookupReceipt(found)}</Typography>
        )}
        {lookup.available &&
          !lookup.credentialBusy &&
          lookup.configured &&
          result && (
            <Typography variant="body2">
              API credential configured for this session.
            </Typography>
          )}
        {lookup.retryAfter !== undefined && (
          <Typography variant="body2">
            Wait for the retry period to end before refreshing. You can continue
            entering details manually.
          </Typography>
        )}
        {found && !found.scheduledDeparture && (
          <Typography variant="body2">
            Scheduled departure unavailable.
          </Typography>
        )}
        {found && !found.scheduledArrival && (
          <Typography variant="body2">
            Scheduled arrival unavailable.
          </Typography>
        )}
        {found && !found.actualDeparture && (
          <Typography variant="body2">Actual departure unavailable.</Typography>
        )}
        {found && !found.actualArrival && (
          <Typography variant="body2">
            Actual arrival unavailable — enter manually.
          </Typography>
        )}
        {reference && (
          <Typography variant="body2">
            Includes reference timetable suggestions. Verify them against the
            dated journey.
          </Typography>
        )}
        {found?.arrivalBoundaryReviewRequired && (
          <Typography variant="body2">
            Manual review required. The reported arrival delay is{" "}
            {found.arrivalDelay
              ? `${found.arrivalDelay.rawMilliseconds / 1000} seconds and the normalized delay is ${found.arrivalDelay.normalizedMinutes} minutes.`
              : "inconsistent with the normalized timing."}{" "}
            Confirm the arrival pair manually.
          </Typography>
        )}
        {found?.arrivalDateReviewRequired && (
          <Typography variant="body2">
            Cross-midnight arrival. The arrival row follows the reported arrival
            date. Duty calculations retain the scheduled arrival timestamp
            within tolerance. Review both dates before applying.
          </Typography>
        )}
        {found &&
          (found.arrivalBoundaryReviewRequired ||
            found.arrivalDateReviewRequired) && (
            <Typography variant="body2">
              Scheduled arrival:{" "}
              {found.scheduledArrival
                ? display(found.scheduledArrival.at)
                : "Unavailable"}
              . Reported arrival:{" "}
              {found.actualArrival
                ? display(found.actualArrival.at)
                : "Unavailable"}
              .
            </Typography>
          )}
        {disrupted && (
          <Typography variant="body2">
            Manual review required for this {found?.status} journey. Verify
            actual timings before entering them.
          </Typography>
        )}
      </Stack>
      {lookup.available && (
        <Stack
          direction="row"
          useFlexGap
          sx={{ flexWrap: "wrap" }}
          spacing={0.5}
        >
          <Button
            type="button"
            size="small"
            disabled={lookup.credentialBusy}
            onClick={lookup.load}
          >
            {lookup.configured ? "Replace API Key" : "Load lookup access token"}
          </Button>
          {lookup.configured && (
            <>
              <Button
                type="button"
                size="small"
                disabled={lookup.credentialBusy}
                onClick={lookup.clear}
              >
                Clear API Key
              </Button>
              <Button
                type="button"
                size="small"
                disabled={lookup.refreshBlocked}
                onClick={lookup.refresh}
              >
                Refresh Train Details
              </Button>
            </>
          )}
          {found && !reviewOpen && (
            <Button
              type="button"
              size="small"
              onClick={() => setReview(lookup.identity)}
            >
              Review and Apply Train Details
            </Button>
          )}
          {found && (
            <Button
              type="button"
              size="small"
              onClick={() => {
                setReview("");
                lookup.dismiss();
                statusText.current?.focus();
              }}
            >
              Dismiss Train Details
            </Button>
          )}
        </Stack>
      )}
      {reviewOpen && (
        <Stack spacing={0.5}>
          <Typography ref={reviewHeading} tabIndex={-1} variant="body2">
            {editing
              ? "Review suggestions against the current saved entry and your edits."
              : "Review suggestions against your current entries."}
          </Typography>
          {rows.map(([field, value]) => (
            <Typography variant="body2" key={field}>
              {onlineTrainLabels[field]}: {display(value)}
              {current[field] && current[field] !== value
                ? ` (replaces ${display(current[field])})`
                : ""}
            </Typography>
          ))}
          <Button
            type="button"
            size="small"
            sx={{ alignSelf: "start" }}
            onClick={() => {
              apply(Object.fromEntries(rows));
              setReview("");
              lookup.dismiss();
              statusText.current?.focus();
            }}
          >
            {replacing
              ? "Confirm and Replace Listed Values"
              : "Apply Train Details"}
          </Button>
        </Stack>
      )}
    </Stack>
  );
}

export function OnlineTrainLookup(props: OnlineTrainProps) {
  return (
    <OnlineTrainLookupPanel
      key={JSON.stringify([props.number, props.date])}
      {...props}
    />
  );
}
