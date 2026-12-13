import { z } from "zod";

export const dutyTypes = z.enum([
  "TRAIN_DUTY",
  "MAINTENANCE",
  "IN_ROUTE",
  "TR",
  "LAP",
  "OTHER",
]);
export const dutyDate = z.iso.date().refine((value) => value >= "0001-01-01");
const civilTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/)
  .refine((value) => dutyDate.safeParse(value.slice(0, 10)).success);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()
    .optional();
const timing = civilTime.nullable().optional();
const duration = z.number().int().nonnegative().nullable().optional();
const id = z.number().int().positive();

export const inRouteClassification = z.enum([
  "full-transit-day",
  "partial-day",
  "unknown",
]);
export const calculationIssue = z.object({
  stage: z.string(),
  entryId: id.nullable(),
  detail: z.looseObject({ code: z.string() }),
});

export const dutyHeader = z.strictObject({
  dutyType: dutyTypes,
  inRouteClassification: inRouteClassification.optional(),
  dutyDate,
  description: text(240),
  journeyDate: dutyDate.nullable().optional(),
  continuousDutyId: z
    .union([z.uuid(), z.literal("previous")])
    .nullable()
    .optional(),
  continuousComplete: z.boolean().nullable().optional(),
  trainNumber: text(64),
  trainName: text(120),
  fromStationCode: text(32),
  fromStationName: text(120),
  toStationCode: text(32),
  toStationName: text(120),
  trainSource: text(120),
  trainRetrievedAt: z.iso.datetime().nullable().optional(),
  scheduledDepartureAt: timing,
  scheduledArrivalAt: timing,
  actualDepartureAt: timing,
  manualDepartureAt: timing,
  manualLateMemo: z.boolean().nullable().optional(),
  actualArrivalAt: timing,
  manualSignOnAt: timing,
  manualSignOffAt: timing,
});
export const dutyRow = z.strictObject({
  dutyDate,
  manualDutyMinutes: duration,
  progressiveOverrideMinutes: duration,
  outStationRestMinutes: duration,
  homeStationRestMinutes: duration,
  periodicRestMinutes: duration,
  nightInBed: z.boolean().nullable().optional(),
  periodicRestNote: text(240),
});
const rowPatch = dutyRow
  .partial()
  .extend({ id, order: z.number().int().nonnegative().optional() })
  .refine((value) => Object.keys(value).length > 1);
export const createDutyBody = dutyHeader.extend({
  confirmContinuousEntryIds: z.array(id).min(1).optional(),
  rows: z.array(dutyRow).optional(),
});
export const updateDutyBody = dutyHeader
  .partial()
  .extend({
    linkContinuousEntryIds: z.array(id).min(1).optional(),
    rows: z
      .strictObject({
        add: z.array(dutyRow).optional(),
        update: z.array(rowPatch).optional(),
        remove: z.array(id).optional(),
      })
      .refine(({ add, update, remove }) =>
        Boolean(add?.length || update?.length || remove?.length),
      )
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const dutyListQuery = z.strictObject({
  dutyType: dutyTypes.optional(),
  date: dutyDate.optional(),
});
export const emptyDutyQuery = z.strictObject({});

const nullableText = z.string().nullable();
const nullableInteger = z.number().int().nullable();
const audit = { createdAt: z.string(), updatedAt: z.string() };
const projected = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("state", [
    z.object({ state: z.literal("value"), value }),
    z.object({
      state: z.enum(["unknown", "not-applicable", "unresolved"]),
      value: z.null(),
    }),
  ]);
const station = z.object({ code: nullableText, name: nullableText });
const rowCalculation = z.object({
  dutyState: z.enum(["allocated", "unknown", "not-applicable"]),
  effectiveDutyMinutes: nullableInteger,
  calculatedProgressiveMinutes: nullableInteger,
  effectiveProgressiveMinutes: nullableInteger,
  column8Marker: z.literal("Late Memo").nullable(),
  journeyProjection: z
    .object({
      representation: z.enum(["train-duty", "in-route"]),
      trainNumber: projected(z.string()),
      fromStation: projected(station),
      toStation: projected(station),
      departure: projected(civilTime),
      arrival: projected(civilTime),
      signOn: projected(civilTime),
      signOff: projected(civilTime),
    })
    .nullable(),
});
const rowResponse = z.object({
  ...audit,
  id,
  registerId: id,
  dutyEntryId: id,
  dutyDate: z.string(),
  order: z.number().int(),
  runningMinutes: nullableInteger,
  calculatedDutyMinutes: nullableInteger,
  lateMemo: z.boolean(),
  generated: z.boolean().optional(),
  lateMemoState: z.enum(["required", "not-required", "unknown"]).optional(),
  calculation: rowCalculation.optional(),
  overrides: z.object({
    dutyMinutes: nullableInteger,
    progressiveMinutes: nullableInteger,
  }),
  rest: z.object({
    outStationMinutes: nullableInteger,
    homeStationMinutes: nullableInteger,
    periodicMinutes: nullableInteger,
    nightInBed: z.boolean().nullable(),
    periodicNote: nullableText,
  }),
});
export const dutyResponse = z.object({
  ...audit,
  id,
  registerId: id,
  order: z.number().int(),
  type: dutyTypes,
  inRouteClassification: inRouteClassification.optional(),
  calculation: z
    .object({
      status: z.enum(["legacy", "incomplete", "completed", "conflict"]),
      issues: z.array(calculationIssue),
      calculatedSignOnAt: nullableText,
      calculatedSignOffAt: nullableText,
      effectiveSignOnAt: nullableText,
      effectiveSignOffAt: nullableText,
      closingProgressiveMinutes: nullableInteger,
    })
    .optional(),
  dutyDate: z.string(),
  journeyDate: nullableText,
  continuousDutyId: z.uuid().nullable().optional(),
  continuousComplete: z.boolean().nullable().optional(),
  manualLateMemo: z.boolean().nullable().optional(),
  description: nullableText,
  train: z.object({
    number: nullableText,
    name: nullableText,
    from: station,
    to: station,
    source: nullableText,
    retrievedAt: nullableText,
  }),
  timings: z.object({
    scheduledDepartureAt: nullableText,
    scheduledArrivalAt: nullableText,
    actualDepartureAt: nullableText,
    manualDepartureAt: nullableText.optional(),
    actualArrivalAt: nullableText,
    recordedDepartureAt: nullableText,
    recordedArrivalAt: nullableText,
    calculatedSignOnAt: nullableText,
    calculatedSignOffAt: nullableText,
    departureDelayMinutes: nullableInteger,
    arrivalDelayMinutes: nullableInteger,
  }),
  overrides: z.object({ signOnAt: nullableText, signOffAt: nullableText }),
  rows: z.array(rowResponse),
});
export type DutyHeader = z.infer<typeof dutyHeader>;
export type DutyRowInput = z.infer<typeof dutyRow>;
export type CreateDuty = z.infer<typeof createDutyBody>;
export type UpdateDuty = z.infer<typeof updateDutyBody>;
export type DutyList = z.infer<typeof dutyListQuery>;
