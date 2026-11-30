import { z } from "zod";
import { lookupIdentifier, nonemptyPatch } from "./common.js";

export const stationCode = lookupIdentifier(32);
const stationFields = { stationName: z.string().trim().min(1).max(120) };

export const createStationBody = z.strictObject({
  stationCode: stationCode.transform((value) => value.toUpperCase()),
  ...stationFields,
});
export const updateStationBody = z
  .strictObject(stationFields)
  .partial()
  .refine(nonemptyPatch);
export const stationParams = z.strictObject({ id: stationCode });
export const stationResponse = z.object({
  stationCode: z.string(),
  stationName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CreateStation = z.infer<typeof createStationBody>;
export type UpdateStation = z.infer<typeof updateStationBody>;
