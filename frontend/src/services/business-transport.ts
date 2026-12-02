import { z } from "zod";
import type { DesktopBridge } from "../../../shared/types/desktop.js";
import type { IpcResult } from "../../../shared/types/ipc/result.js";

import {
  calculationIssue,
  dutyDate,
} from "../../../shared/validations/ot/duty-entry.js";

const issueId = calculationIssue.shape.entryId.unwrap();
const issueMinutes = z.number().int().nonnegative();
const rendererIssue = calculationIssue.extend({
  stage: z.enum([
    "identity",
    "timing",
    "signing",
    "allocation",
    "rest",
    "memo",
    "progressive",
  ]),
  // Forward only the diagnostics defined by the calculation contract.
  detail: z.object({
    code: z
      .string()
      .max(80)
      .regex(/^[A-Z][A-Z0-9_]*$/),
    rowId: issueId.optional().catch(undefined),
    rowIds: z.array(issueId).optional().catch(undefined),
    journeyId: issueId.optional().catch(undefined),
    date: dutyDate.optional().catch(undefined),
    recordedDate: dutyDate.optional().catch(undefined),
    actualDate: dutyDate.optional().catch(undefined),
    minutes: issueMinutes.optional().catch(undefined),
    effectiveSigningMinutes: issueMinutes.optional().catch(undefined),
    field: z
      .enum([
        "scheduledDepartureAt",
        "scheduledArrivalAt",
        "actualDepartureAt",
        "actualArrivalAt",
        "recordedDepartureAt",
        "recordedArrivalAt",
        "manualSignOnAt",
        "manualSignOffAt",
        "effectiveSignOnAt",
        "effectiveSignOffAt",
        "outStationMinutes",
        "homeStationMinutes",
        "periodicMinutes",
        "nightInBed",
        "periodicNote",
      ])
      .optional()
      .catch(undefined),
    ok: z.literal(false).optional().catch(undefined),
  }),
});

const errorSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    issues: z.array(z.unknown()).optional().catch(undefined),
  })
  .transform(({ code, message, issues }) => {
    const validIssues = issues?.flatMap((issue) => {
      const parsed = rendererIssue.safeParse(issue);
      return parsed.success ? [parsed.data] : [];
    });
    return {
      code,
      message,
      ...(validIssues?.length ? { issues: validIssues } : {}),
    };
  });
const unavailable: IpcResult<never> = {
  ok: false,
  error: {
    code: "INTERNAL_ERROR",
    message: "Application service unavailable.",
  },
};

export function resourcePath(path: string, id: string | number) {
  return path + "/" + encodeURIComponent(id);
}

export function withQuery(path: string, filters?: object) {
  const query = new URLSearchParams();
  if (filters)
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined) query.set(key, String(value));
    }
  const encoded = query.toString();
  return encoded ? path + "?" + encoded : path;
}

export async function businessRequest<T>(
  desktop: (bridge: DesktopBridge) => Promise<IpcResult<T>>,
  path: string,
  schema: z.ZodType<T>,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  body?: object,
): Promise<IpcResult<T>> {
  try {
    const bridge = globalThis.window?.otTa;
    if (bridge || globalThis.location?.protocol === "otta:") {
      if (!bridge) return unavailable;
      const result = await desktop(bridge);
      if (result.ok === true)
        return { ok: true, data: schema.parse(result.data) };
      if (result.ok === false)
        return { ok: false, error: errorSchema.parse(result.error) };
      return unavailable;
    }

    const response = await fetch(path, {
      method,
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const failure = z
        .object({ error: errorSchema })
        .parse(await response.json());
      return { ok: false, error: failure.error };
    }
    const payload: unknown =
      response.status === 204 ? null : await response.json();
    return { ok: true, data: schema.parse(payload) };
  } catch {
    return unavailable;
  }
}
