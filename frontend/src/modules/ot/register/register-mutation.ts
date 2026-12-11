import { useRef, useState } from "react";
import type { IpcResult } from "../../../../../shared/types/ipc/result.js";

import { formatCivilDate } from "../../../utils/civil-format.js";
import type { CalculationIssue } from "../../../../../shared/types/ot/duty-entry.js";

const overlap =
  "The duty overlaps another duty. Check the dates and effective signing times of both duties.";
const outsidePeriod =
  "Part of this duty falls outside the register period. Review the source dates and register selection.";
const manualData =
  "A physical row would be removed or lose its association. Review its manual duty, progressive checkpoint and rest fields. Correct or explicitly clear the relevant values before retrying.";
const signing =
  "Check the signing dates and times. Effective sign-off must be at or after sign-on.";
const unknownConflict =
  "Review the entered duty dates, times and overrides before retrying.";
const conflictMessages: Record<string, string> = {
  DUPLICATE_JOURNEY_CONTRIBUTION:
    "This journey already contributes duty. Review the existing entry before retrying.",
  OVERLAPPING_DUTY_INTERVAL: overlap,
  OVERLAPPING_CONTRIBUTION: overlap,
  POSSIBLE_IN_ROUTE_DUPLICATION:
    "This In Route contribution may duplicate a journey already in the register. Review both entries.",
  OUT_OF_PERIOD_DUTY: outsidePeriod,
  INVALID_SAVED_JOURNEY_LINK:
    "Select independent saved train journeys from this register with verified actual times.",
  NO_ONGOING_DUTY:
    "Start a duty without Sign Off before choosing Continue or Complete.",
  INVALID_CONTINUOUS_DUTY:
    "Check the order and actual timings of the linked trains. Complete the duty on its last train.",
  CONTINUOUS_REGISTER_PERIOD_GAP:
    "Use adjoining register periods for a continuous duty.",
  OUT_OF_PERIOD_ARRIVAL: outsidePeriod,
  AMBIGUOUS_IN_ROUTE_CLASSIFICATION:
    "Review the In Route classification and signing times. Use Partial Day for a partial interval or clear timings that conflict with a full transit day.",
  BACKWARDS_EFFECTIVE_SIGNING_INTERVAL: signing,
  BACKWARDS_DUTY_INTERVAL: signing,
  INVALID_EFFECTIVE_SIGNING_TIMESTAMP: signing,
  INVALID_SIGNING_TIMESTAMP: signing,
  BACKWARDS_SOURCE_INTERVAL:
    "Review the source departure and arrival dates and times. Arrival must be at or after departure.",
  BACKWARDS_RECORDED_INTERVAL:
    "Review the source timings that determine the recorded departure and arrival.",
  GENERATED_ROW_HAS_MANUAL_VALUES: manualData,
  UNMATCHED_EXISTING_ROW: manualData,
  UNMATCHED_REST_ROW: manualData,
  GENERATED_ROW_STILL_REQUIRED:
    "The calculation still needs this generated row. Review the duty dates and timings before removing it.",
  MAINTENANCE_SIGNING_DISCREPANCY:
    "The signing overrides disagree with the eight-hour Maintenance Duty rule. Review or explicitly clear the relevant override.",
  MANUAL_DURATION_UNALLOCATED:
    "The manual duration could not be allocated to a physical row. Review the duty and its overrides.",
  INVALID_MANUAL_DUTY_MINUTES:
    "Check the manual duty duration. Enter a valid duration or clear the override.",
  INVALID_ROW_MINUTES:
    "Check the duty and progressive minute values for this row.",
  INCOMPATIBLE_ZERO_DUTY_FIELDS:
    "TR and LAP require zero duty. Review incompatible signing or duration values.",
  INCOMPATIBLE_ZERO_DUTY_MINUTES:
    "TR and LAP require zero duty. Clear the conflicting duration override.",
  ARRIVAL_DATE_MISMATCH:
    "The recorded and actual arrival dates differ. Check both source dates and times.",
  AMBIGUOUS_EXISTING_ROW:
    "More than one physical row matches this duty date. Review the affected rows.",
  AMBIGUOUS_ROW_ASSOCIATION:
    "The calculation could not safely associate this physical row. Check the row selection and duty date.",
  AMBIGUOUS_MEMO_ROW:
    "Late Memo could not be assigned to a unique arrival row. Check the affected rows.",
  MISSING_ARRIVAL_ROW:
    "The Late Memo arrival row is missing. Review the arrival date and duty rows.",
};

export function calculationConflictMessages(
  issues: readonly CalculationIssue[] | undefined,
) {
  if (!Array.isArray(issues)) return [];
  return [
    ...new Set(
      issues.map((issue) => {
        const detail = issue?.detail;
        const code = detail?.code;
        const explanation =
          typeof code === "string" && Object.hasOwn(conflictMessages, code)
            ? (conflictMessages[code] ?? unknownConflict)
            : unknownConflict;
        const validId = (id: unknown): id is number =>
          typeof id === "number" && Number.isSafeInteger(id) && id > 0;
        const rows = Array.isArray(detail?.rowIds)
          ? detail.rowIds.filter(validId)
          : [];
        if (validId(detail?.rowId)) rows.push(detail.rowId);
        const dates = [
          detail?.date,
          detail?.recordedDate,
          detail?.actualDate,
        ].flatMap((date) => {
          const formatted =
            typeof date === "string" ? formatCivilDate(date) : "";
          return formatted ? [formatted] : [];
        });
        const context = [
          validId(issue?.entryId) ? `Entry ${issue.entryId}` : "",
          validId(detail?.journeyId) ? `Related entry ${detail.journeyId}` : "",
          rows.length ? `Row IDs ${[...new Set(rows)].join(", ")}` : "",
          ...new Set(dates),
        ].filter(Boolean);
        return context.length
          ? `${explanation} (${context.join(" · ")})`
          : explanation;
      }),
    ),
  ];
}

const knownErrors: Record<string, string> = {
  REQUEST_ERROR: "The request was rejected. Check the field values.",
  INVALID_REGISTER_PERIOD: "Enter a valid register start date.",
  REGISTER_NOT_FOUND: "The selected register no longer exists.",
  REGISTER_PERIOD_CONFLICT:
    "The new period excludes existing duties or rows. Choose a period that includes them.",
  REGISTER_CONSTRAINT: "The register conflicts with a database rule.",
  DUTY_ENTRY_NOT_FOUND: "The selected duty no longer exists.",
  DUTY_DATE_OUTSIDE_PERIOD:
    "Choose duty and row dates within the register period.",
  DUTY_TIME_SEQUENCE:
    "An arrival or signing-off time is earlier than its paired start. Check the dates and times.",
  DUTY_TYPE_FIELDS: "Some fields are incompatible with the selected duty type.",
  DUTY_ROW_ASSOCIATION:
    "The row no longer belongs to this duty or is included more than once. Refresh and check the selected entry.",
  DUTY_ROW_DATE_CONFLICT: "A duty can have only one row on each calendar date.",
  DUTY_CONSTRAINT:
    "The duty conflicts with a database rule. Check the row dates and values.",
  DATABASE_BUSY: "The database is busy. Wait a moment and try again.",
};

export function useRegisterMutation(dutyWrite = false) {
  const locked = useRef(false);
  const [status, setStatus] = useState<
    "idle" | "saving" | "failed" | "uncertain" | "saved"
  >("idle");
  const [message, setMessage] = useState("");
  const [issues, setIssues] = useState<string[]>([]);

  async function submit<T>(
    operation: () => Promise<IpcResult<T>>,
    success: (result: T) => void,
  ) {
    if (locked.current) return;
    locked.current = true;
    setStatus("saving");
    setMessage("");
    setIssues([]);
    let result: IpcResult<T> | undefined;
    try {
      result = await operation();
    } catch {
      // The adapter may lose a response to an already committed write.
    }
    if (result?.ok) {
      setStatus("saved");
      success(result.data);
      return;
    }
    const code = result?.error.code;
    const known =
      code && Object.hasOwn(knownErrors, code)
        ? knownErrors[code]
        : dutyWrite &&
            (code === "DUTY_CALCULATION_CONFLICT" ||
              code === "DUTY_CALCULATION_INVALID")
          ? "The duty was not saved. Check the entered dates, times and duty fields."
          : undefined;
    if (known) {
      setStatus("failed");
      setIssues(calculationConflictMessages(result?.error.issues));
      setMessage(known);
      locked.current = false;
      return;
    }
    setStatus("uncertain");
    setMessage(
      "The operation could not be confirmed. Refresh and compare the saved register before making another change. This operation will not be sent again from this dialog.",
    );
  }

  return {
    status,
    message,
    issues,
    submit,
    busy: status === "saving",
    blocked: status === "uncertain",
  };
}

// Starting a newer read invalidates all older completions, including on unmount.
export function createRegisterReadGate() {
  let version = 0;
  return {
    start() {
      const request = ++version;
      return () => request === version;
    },
    invalidate() {
      version++;
    },
  };
}

export type RegisterMutation = ReturnType<typeof useRegisterMutation>;
