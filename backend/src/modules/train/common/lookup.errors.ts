const errors = {
  TRAIN_NOT_FOUND: [404, "Train not found."],
  STATION_NOT_FOUND: [404, "Station not found."],
  TRAIN_ALREADY_EXISTS: [409, "Train number already exists."],
  STATION_ALREADY_EXISTS: [409, "Station code already exists."],
  TRAIN_STATION_NOT_FOUND: [409, "A referenced station does not exist."],
  LOOKUP_CONSTRAINT: [
    409,
    "The lookup operation conflicts with existing database constraints.",
  ],
  DATABASE_BUSY: [503, "The database is temporarily busy. Retry the request."],
} as const;

export class LookupError extends Error {
  readonly statusCode: number;

  constructor(readonly code: keyof typeof errors) {
    super(errors[code][1]);
    this.statusCode = errors[code][0];
  }
}

export function lookupOperation<T>(work: () => T) {
  try {
    return work();
  } catch (error) {
    if (
      error instanceof Error &&
      "errcode" in error &&
      typeof error.errcode === "number"
    ) {
      const code = error.errcode & 255;
      if (code === 5 || code === 6) throw new LookupError("DATABASE_BUSY");
      if (code === 19) throw new LookupError("LOOKUP_CONSTRAINT");
    }
    throw error;
  }
}
