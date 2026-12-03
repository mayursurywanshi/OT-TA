import { z } from "zod";
import { failure, invalidRequest, numericId } from "../ipc/common/handler.js";
import type { createDocumentHistory } from "./document-history.js";

const filtersSchema = z
  .strictObject({
    search: z.string().trim().max(100).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    page: numericId.optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to);
const success = <T>(data: T) => ({ ok: true as const, data });
export async function dispatchDocuments(
  trusted: boolean,
  action: "list" | "verify" | "view" | "reprint" | "review",
  args: unknown[],
  history: ReturnType<typeof createDocumentHistory> | undefined,
  view: (bytes: Buffer) => Promise<void>,
) {
  if (!trusted) return invalidRequest();
  if (!history)
    return failure("DOCUMENTS_UNAVAILABLE", "Document history is unavailable.");
  try {
    if (action === "review")
      return args.length === 0 ? success(history.review()) : invalidRequest();
    if (args.length !== 1) return invalidRequest();
    if (action === "list") {
      const filters = filtersSchema.safeParse(args[0]);
      return filters.success
        ? success(await history.list(filters.data))
        : invalidRequest();
    }
    const id = numericId.safeParse(args[0]);
    if (!id.success) return invalidRequest();
    const result = await history.verify(id.data);
    if (action === "verify") return success({ integrity: result.integrity });
    if (!result.bytes)
      return failure(
        "DOCUMENT_INTEGRITY",
        "The saved PDF could not be verified. Refresh document history.",
      );
    if (action === "reprint")
      return failure(
        "DOCUMENT_REPRINT_UNAVAILABLE",
        "Reprinting from the saved PDF is unavailable.",
      );
    await view(result.bytes);
    return success(null);
  } catch {
    return failure(
      "DOCUMENTS_UNAVAILABLE",
      "The saved document operation could not be completed.",
    );
  }
}
