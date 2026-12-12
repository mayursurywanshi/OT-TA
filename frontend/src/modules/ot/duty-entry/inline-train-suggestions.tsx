import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Box, Button, Typography } from "@mui/material";
import { ConfirmationDialog } from "../../../components/common/confirmation-dialog.js";
import { formatCivilDateTime } from "../../../utils/civil-format.js";
import {
  onlineTrainLabels,
  lookupDiagnosticText,
  trainSuggestions,
  lookupDisrupted,
  type OnlineTrainField,
  type OnlineTrainProps,
  type OnlineTrainValues,
} from "./online-train-lookup.js";
import { useOnlineTrainLookup } from "./use-online-train-lookup.js";

const paired: Partial<Record<OnlineTrainField, OnlineTrainField>> = {
  fromStationCode: "fromStationName",
  fromStationName: "fromStationCode",
  toStationCode: "toStationName",
  toStationName: "toStationCode",
};

const failureMessages = {
  disabled: "Live lookup is disabled in this build.",
  "invalid-request": "Check the train number and service date.",
  offline:
    "Train lookup is unreachable. Check the connection to the private gateway.",
  authentication:
    "Lookup authentication failed. Check the session token or gateway configuration.",
  permission: "This lookup is unavailable under the provider account.",
  quota: "RailCore quota reached. Enter timings manually.",
  "rate-limited": "RailCore request limit reached. Try again later.",
  timeout: "Train lookup timed out. Enter timings manually.",
  "provider-unavailable":
    "Automatic train lookup is temporarily unavailable. Enter timings manually.",
  "invalid-response": "RailCore returned incomplete or invalid details.",
  cancelled: "Train lookup was cancelled.",
  busy: "Train lookup is busy. Try again shortly.",
  "credential-unavailable": "Load a lookup access token.",
};
const unavailableMessages = {
  "train-not-found": "Train not found. Check its number.",
  "no-historical-data":
    "No recorded timings for this date. Enter them manually.",
  "no-run": "No journey found for this date. Enter timings manually.",
};

export function InlineTrainSuggestions({
  number,
  date,
  current,
  apply,
  autoFill,
  lookupTrigger: lookupTriggerRef,
}: OnlineTrainProps & {
  autoFill: (patch: OnlineTrainValues) => void;
  lookupTrigger: RefObject<(() => void) | null>;
}) {
  const {
    result,
    available,
    identity,
    hasDesktopBridge,
    checkingCapability,
    valid,
    configured,
    startLookup,
  } = useOnlineTrainLookup(number, date, true);
  useLayoutEffect(() => {
    lookupTriggerRef.current = startLookup;
    return () => {
      lookupTriggerRef.current = null;
    };
  }, [lookupTriggerRef, startLookup]);
  const found = result?.kind === "found" ? result : undefined;
  const [review, setReview] = useState("");
  const applied = useRef<typeof found>(undefined);

  useEffect(() => {
    if (!found || applied.current === found) return;
    applied.current = found;
    const suggestions = trainSuggestions(found);
    if (found.arrivalDateReviewRequired) delete suggestions.actualArrivalAt;
    const fields = Object.entries(suggestions) as [OnlineTrainField, string][];
    const empty = fields.filter(([key, value]) => {
      if (!value || current[key]?.trim()) return false;
      const partner = paired[key];
      return (
        !partner ||
        !current[partner]?.trim() ||
        current[partner] === suggestions[partner]
      );
    });
    if (empty.length) autoFill(Object.fromEntries(empty));
  }, [autoFill, current, found]);

  const choices: OnlineTrainValues = found ? trainSuggestions(found) : {};
  const changes = (
    Object.entries(choices) as [OnlineTrainField, string][]
  ).filter(([key, value]) => value && current[key] !== value);
  const reference =
    found?.scheduledDeparture?.basis === "reference-timetable" ||
    found?.scheduledArrival?.basis === "reference-timetable";
  const missingWebArrival =
    !hasDesktopBridge &&
    found?.status === "completed" &&
    !found.actualArrival &&
    !current.actualArrivalAt;
  return (
    <Box>
      <Typography variant="body2" role="status">
        {checkingCapability
          ? "Checking train lookup…"
          : !hasDesktopBridge && !configured
            ? "Web train lookup is unavailable. Enter timings manually."
            : !available
              ? failureMessages.disabled
              : !configured
                ? "Lookup unavailable. Contact the owner."
                : result?.kind === "loading"
                  ? "Fetching train details…"
                  : result?.kind === "error"
                    ? (lookupDiagnosticText(result) ??
                      failureMessages[result.code])
                    : result?.kind === "unavailable"
                      ? unavailableMessages[result.reason]
                      : found
                        ? found.status === "cancelled"
                          ? "Reported cancelled. Verify actuals."
                          : lookupDisrupted(found)
                            ? "Journey disrupted. Verify actuals."
                            : found.sourceStale && found.status !== "completed"
                              ? "Stale live report. Verify actuals."
                              : missingWebArrival
                                ? "Reported arrival unavailable. Enter the verified arrival date and time manually."
                                : reference
                                  ? "Reference timetable only."
                                  : "Train details found."
                        : valid
                          ? ""
                          : "Choose the service date and enter a valid train number."}
      </Typography>
      {found?.arrivalBoundaryReviewRequired && (
        <Typography variant="body2">
          Check the exact arrival time before saving.
        </Typography>
      )}
      {found?.arrivalDateReviewRequired && (
        <Typography variant="body2">Check the arrival date.</Typography>
      )}
      {found &&
        (found.arrivalDateReviewRequired ||
          found.arrivalBoundaryReviewRequired) && (
          <Box component="details">
            <summary>Compare arrival times</summary>
            <Typography variant="body2">
              Scheduled:{" "}
              {formatCivilDateTime(found.scheduledArrival?.at ?? "") ||
                "Unavailable"}
            </Typography>
            <Typography variant="body2">
              Reported:{" "}
              {formatCivilDateTime(found.actualArrival?.at ?? "") ||
                "Unavailable"}
            </Typography>
            {found.arrivalDelay && (
              <Typography variant="body2">
                Reported delay: {found.arrivalDelay.rawMilliseconds / 1000}{" "}
                seconds. Rounded: {found.arrivalDelay.normalizedMinutes}{" "}
                minutes.
              </Typography>
            )}
          </Box>
        )}
      {changes.length > 0 && (
        <Button size="small" onClick={() => setReview(identity)}>
          Review suggestions
        </Button>
      )}
      <ConfirmationDialog
        open={Boolean(found && review === identity && changes.length)}
        title="Use these train details?"
        message={changes
          .map(
            ([key, value]) =>
              `${onlineTrainLabels[key]}: ${formatCivilDateTime(value) || value}${current[key] ? ` (was ${formatCivilDateTime(current[key]) || current[key]})` : ""}`,
          )
          .join(" · ")}
        confirmLabel="Use listed details"
        cancelLabel="Keep my values"
        onCancel={() => setReview("")}
        onConfirm={() => {
          apply(Object.fromEntries(changes));
          setReview("");
        }}
      />
    </Box>
  );
}
