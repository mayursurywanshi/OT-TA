import { z } from "zod";

export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  application: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
