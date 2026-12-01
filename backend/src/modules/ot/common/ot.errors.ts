import type { CalculationIssue } from "../../../../../shared/types/ot/duty-entry.js";

const failures = {
  INVALID_REGISTER_PERIOD: [400, "The register start date is invalid."],
  REGISTER_NOT_FOUND: [404, "OT register not found."],
  REGISTER_PERIOD_CONFLICT: [
    409,
    "The new period excludes existing duty records.",
  ],
  REGISTER_DELETE_CONFIRMATION_REQUIRED: [
    409,
    "Confirm deletion of the register and its duty records.",
  ],
  REGISTER_CONSTRAINT: [
    409,
    "The operation conflicts with existing database constraints.",
  ],
  DUTY_ENTRY_NOT_FOUND: [404, "Duty entry not found."],
  DUTY_DATE_OUTSIDE_PERIOD: [
    400,
    "The duty date is outside the register period.",
  ],
  DUTY_TIME_SEQUENCE: [400, "A duty time sequence is invalid."],
  DUTY_TYPE_FIELDS: [
    400,
    "The supplied fields are incompatible with the duty type.",
  ],
  DUTY_ROW_ASSOCIATION: [
    400,
    "A row must belong to this duty and may be assigned only one operation.",
  ],
  DUTY_ROW_DATE_CONFLICT: [
    409,
    "A duty can have only one row on a calendar date.",
  ],
  DUTY_CALCULATION_CONFLICT: [
    409,
    "Resolve the duty calculation conflicts before saving.",
  ],
  DUTY_CALCULATION_INVALID: [400, "The duty calculation inputs are invalid."],
  DUTY_CONSTRAINT: [
    409,
    "The operation conflicts with existing database constraints.",
  ],
  DATABASE_BUSY: [503, "The database is temporarily busy. Retry the request."],
} as const;

export class RegisterError extends Error {
  readonly statusCode: number;

  constructor(
    readonly code: keyof typeof failures,
    readonly issues?: CalculationIssue[],
  ) {
    const [status, message] = failures[code];
    super(message);
    this.statusCode = status;
  }
}

export function registerOperation<T>(
  work: () => T,
  constraint: "REGISTER_CONSTRAINT" | "DUTY_CONSTRAINT" = "REGISTER_CONSTRAINT",
): T {
  try {
    return work();
  } catch (error) {
    if (
      error instanceof Error &&
      "errcode" in error &&
      typeof error.errcode === "number"
    ) {
      const code = error.errcode & 255;
      if (code === 5 || code === 6) throw new RegisterError("DATABASE_BUSY");
      if (code === 19) throw new RegisterError(constraint);
    }
    throw error;
  }
}
