import type { OtRegister } from "../../../../../shared/types/ot/register.js";
import { dutyApi } from "../duty-entry/duty-api.js";
import {
  dutyBelongsToRegister,
  type Entry,
} from "../duty-entry/duty-form-data.js";
import { registerApi } from "../register/register-api.js";
import type { PrintLayoutStatus } from "./print-register-page.js";

export type PreviewResult =
  { record: OtRegister; entries: Entry[] } | { error: string };
export type PreviewRequest = { id: number };
export const previewLoadError = "The selected register could not be loaded.";

export function matchingPreview(
  request: PreviewRequest | undefined,
  response: { request: PreviewRequest; result: PreviewResult } | undefined,
) {
  return response?.request === request ? response?.result : undefined;
}

export async function loadPreview(id: number): Promise<PreviewResult> {
  try {
    const [header, duties] = await Promise.all([
      registerApi.get(id),
      dutyApi.list(id),
    ]);
    if (
      (!header.ok && header.error.code === "REGISTER_NOT_FOUND") ||
      (!duties.ok && duties.error.code === "REGISTER_NOT_FOUND")
    )
      return {
        error:
          "The selected register no longer exists. Choose a saved register to continue.",
      };
    if (!header.ok || header.data.id !== id) return { error: previewLoadError };
    if (
      !duties.ok ||
      duties.data.items.some((entry) => !dutyBelongsToRegister(entry, id))
    )
      return {
        error: "Duty entries for the selected register could not be loaded.",
      };
    return { record: header.data, entries: duties.data.items };
  } catch {
    return { error: previewLoadError };
  }
}

export function previewEligibility(
  request: PreviewRequest | undefined,
  result: PreviewResult | undefined,
  layout: PrintLayoutStatus,
) {
  const reasons: string[] = [];
  if (!request) reasons.push("Select a saved register.");
  else if (!result) reasons.push("Wait for the current register to load.");
  else if ("error" in result || result.record.id !== request.id)
    reasons.push("The current register is unavailable. Reload the preview.");
  else {
    if (!result.entries.some((entry) => entry.rows.length))
      reasons.push("The register has no saved duty rows.");
    if (result.entries.some((entry) => !entry.rows.length))
      reasons.push("Resolve entries without saved duty rows.");
    if (
      result.entries.some(
        (entry) =>
          entry.type === "TRAIN_DUTY" &&
          entry.calculation?.status === "incomplete" &&
          !entry.timings.actualArrivalAt &&
          !entry.calculation.effectiveSignOffAt,
      )
    )
      reasons.push(
        "Complete the missing train timings before printing or saving.",
      );
    if (layout === "overflow")
      reasons.push("Correct the page layout errors before output.");
    if (layout === "pending")
      reasons.push("Wait for all pages to finish layout validation.");
  }
  return { eligible: reasons.length === 0, reasons };
}

export function boundedPage(page: number, count: number) {
  return Math.max(1, Math.min(page, count));
}
