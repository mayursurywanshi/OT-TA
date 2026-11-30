import { z } from "zod";

export const lookupIdentifier = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);

const integer = (max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(max));

export const lookupQuery = z.strictObject({
  search: z.string().trim().max(120).optional(),
  page: integer(1_000_000).default(1),
  limit: integer(100).default(20),
});
export type LookupQuery = z.infer<typeof lookupQuery>;

export const lookupPage = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    pagination: z.object({
      page: z.number().int(),
      limit: z.number().int(),
      total: z.number().int(),
      totalPages: z.number().int(),
    }),
  });

export const nonemptyPatch = (body: object) => Object.keys(body).length > 0;
