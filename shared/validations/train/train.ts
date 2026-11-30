import { z } from "zod";
import { lookupIdentifier, nonemptyPatch } from "./common.js";
import { stationCode } from "./station.js";

const trainNumber = lookupIdentifier(64);
const nullableText = z
  .string()
  .trim()
  .max(120)
  .transform((value) => value || null)
  .nullable()
  .optional();
const trainFields = {
  trainName: nullableText,
  fromStationCode: stationCode.nullable().optional(),
  toStationCode: stationCode.nullable().optional(),
  source: nullableText,
  retrievedAt: z.iso.datetime().nullable().optional(),
};

export const createTrainBody = z.strictObject({ trainNumber, ...trainFields });
export const updateTrainBody = z
  .strictObject(trainFields)
  .refine(nonemptyPatch);
export const trainParams = z.strictObject({ id: trainNumber });
export const trainResponse = z.object({
  trainNumber: z.string(),
  trainName: z.string().nullable(),
  fromStationCode: z.string().nullable(),
  toStationCode: z.string().nullable(),
  source: z.string().nullable(),
  retrievedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CreateTrain = z.infer<typeof createTrainBody>;
export type UpdateTrain = z.infer<typeof updateTrainBody>;
