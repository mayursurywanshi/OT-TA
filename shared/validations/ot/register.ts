import { z } from "zod";

const date = z.iso.date().refine((value) => value >= "0001-01-01");
export const periodFrom = date.refine((value) => value <= "9999-12-18");
const text = (max: number) => z.string().trim().max(max).nullable();
const fields = {
  periodFrom,
  employeeName: text(120).optional(),
  designation: text(120).optional(),
  pfNumber: text(64).optional(),
  accountOrTicketNumber: text(64).optional(),
  headquarters: text(120).optional(),
  shedOrYard: text(120).optional(),
};

export const createRegisterBody = z.strictObject(fields);
export const updateRegisterBody = createRegisterBody
  .partial()
  .refine((body) => Object.keys(body).length > 0);
const queryInteger = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

export const registerIdParams = z.strictObject({
  id: queryInteger(1, Number.MAX_SAFE_INTEGER),
});
export const registerListQuery = z
  .strictObject({
    page: queryInteger(1, 1_000_000).default(1),
    limit: queryInteger(1, 100).default(20),
    year: queryInteger(1, 9999).optional(),
    month: queryInteger(1, 12).optional(),
    fromDate: date.optional(),
    toDate: date.optional(),
  })
  .refine(({ fromDate, toDate }) => !fromDate || !toDate || fromDate <= toDate);
export const registerDeleteQuery = z.strictObject({
  confirm: z.enum(["true", "false"]).optional(),
});

const summaryFields = {
  id: z.number().int().positive(),
  period: z.object({
    from: z.string(),
    to: z.string(),
    month: z.number().int().nullable(),
    year: z.number().int().nullable(),
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
};
export const registerResponse = z.object({
  ...summaryFields,
  employee: z.object({
    name: z.string().nullable(),
    designation: z.string().nullable(),
    pfNumber: z.string().nullable(),
    accountOrTicketNumber: z.string().nullable(),
    headquarters: z.string().nullable(),
    shedOrYard: z.string().nullable(),
  }),
});
export const registerListResponse = z.object({
  items: z.array(
    z.object({ ...summaryFields, employeeName: z.string().nullable() }),
  ),
  pagination: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export type CreateRegister = z.infer<typeof createRegisterBody>;
export type UpdateRegister = z.infer<typeof updateRegisterBody>;
export type RegisterList = z.infer<typeof registerListQuery>;
