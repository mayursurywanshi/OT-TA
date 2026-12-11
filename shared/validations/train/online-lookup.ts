import { z } from "zod";

export const gatewayPath = "/api/ot/train-lookup";
export const gatewayTokenPattern = /^otta-gateway-[A-Za-z0-9_-]{43}$/;

export function isPrivateGatewayAddress(host: string) {
  const octets = host.split(".");
  if (
    octets.length !== 4 ||
    octets.some(
      (part) => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255,
    )
  )
    return false;
  const first = Number(octets[0]);
  const second = Number(octets[1]);
  return (
    first === 127 ||
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

export const lookupTrainNumber = z.string().regex(/^[A-Z0-9]{4,6}$/);
export const lookupRequestId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const civilDate = z.iso.date();
export const trainLookupRequest = z.strictObject({
  requestId: lookupRequestId,
  trainNumber: lookupTrainNumber,
  originServiceDate: civilDate,
});
const endpoint = <T extends "origin" | "destination">(role: T) =>
  z.strictObject({
    role: z.literal(role),
    code: z.string().regex(/^[A-Z0-9]{1,12}$/),
    name: z.string().trim().min(1).max(120),
  });
const minute = z
  .string()
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) &&
      civilDate.safeParse(value.slice(0, 10)).success &&
      /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.slice(11)),
  );
const scheduled = z.strictObject({
  at: minute,
  basis: z.enum(["dated-schedule", "reference-timetable"]),
});
const actual = z.strictObject({ at: minute, basis: z.literal("reported") });
export const lookupErrorCode = z.enum([
  "disabled",
  "invalid-request",
  "offline",
  "authentication",
  "permission",
  "quota",
  "rate-limited",
  "timeout",
  "provider-unavailable",
  "invalid-response",
  "cancelled",
  "busy",
  "credential-unavailable",
]);
export const lookupDiagnostic = z.strictObject({
  hop: z.enum(["gateway", "railcore"]),
  httpStatus: z.number().int().min(400).max(599).optional(),
  reason: z.enum([
    "connection",
    "refused",
    "dns",
    "proxy",
    "tls",
    "timeout",
    "authentication",
    "permission",
    "http",
    "response",
  ]),
});

export const trainLookupResult = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("found"),
    trainNumber: lookupTrainNumber,
    trainName: z.string().trim().min(1).max(120),
    originServiceDate: civilDate,
    origin: endpoint("origin"),
    destination: endpoint("destination"),
    scheduledDeparture: scheduled.nullable(),
    scheduledArrival: scheduled.nullable(),
    actualDeparture: actual.nullable(),
    actualArrival: actual.nullable(),
    status: z.enum([
      "completed",
      "running",
      "cancelled",
      "diverted",
      "rescheduled",
      "short-terminated",
      "unknown",
    ]),
    actualCompleteness: z.enum(["complete", "partial", "unavailable"]),
    provider: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
    retrievedAt: z.iso.datetime(),
    sourceStale: z.literal(true).optional(),
    arrivalBoundaryReviewRequired: z.boolean(),
    arrivalDateReviewRequired: z.boolean(),
    arrivalAutoApplyAllowed: z.boolean(),
    arrivalDelay: z
      .strictObject({
        rawMilliseconds: z.number().int(),
        normalizedMinutes: z.number().int(),
      })
      .nullable(),
  }),
  z.strictObject({
    kind: z.literal("unavailable"),
    reason: z.enum(["no-run", "no-historical-data", "train-not-found"]),
  }),
  z.strictObject({
    kind: z.literal("error"),
    code: lookupErrorCode,
    diagnostic: lookupDiagnostic.optional(),
    retryAfterSeconds: z.number().int().nonnegative().max(86400).optional(),
  }),
]);
export const lookupCapability = z.strictObject({
  available: z.boolean(),
  configured: z.boolean(),
});
export const lookupCredentialStatus = z.strictObject({
  configured: z.boolean(),
});
export const lookupCancellation = z.strictObject({ cancelled: z.boolean() });
