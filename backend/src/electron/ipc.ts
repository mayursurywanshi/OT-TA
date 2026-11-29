import { z } from "zod";
import { healthResponseSchema } from "../../../shared/validations/health.js";
import { getHealth } from "../services/health.js";

export const appUrl = "otta://app/index.html";

export function handleHealth(
  trustedSender: boolean,
  args: unknown[],
  readHealth: () => unknown = getHealth,
) {
  if (!trustedSender || !z.tuple([]).safeParse(args).success) {
    throw new Error("Desktop request rejected.");
  }
  try {
    return healthResponseSchema.parse(readHealth());
  } catch {
    throw new Error("Desktop health check failed.");
  }
}
