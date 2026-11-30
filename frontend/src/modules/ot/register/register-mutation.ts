import { useRef, useState } from "react";
import type { IpcResult } from "../../../../../shared/types/ipc/result.js";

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

export function useRegisterMutation() {
  const locked = useRef(false);
  const [status, setStatus] = useState<
    "idle" | "saving" | "failed" | "uncertain" | "saved"
  >("idle");
  const [message, setMessage] = useState("");

  async function submit<T>(
    operation: () => Promise<IpcResult<T>>,
    success: (result: T) => void,
  ) {
    if (locked.current) return;
    locked.current = true;
    setStatus("saving");
    setMessage("");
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
    const known =
      result && Object.hasOwn(knownErrors, result.error.code)
        ? knownErrors[result.error.code]
        : undefined;
    if (known) {
      setStatus("failed");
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
    submit,
    busy: status === "saving",
    blocked: status === "uncertain",
  };
}

export type RegisterMutation = ReturnType<typeof useRegisterMutation>;
