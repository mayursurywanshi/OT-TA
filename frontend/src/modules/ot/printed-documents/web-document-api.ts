import { z } from "zod";
import type {
  DocumentFilters,
  DocumentReview,
} from "../../../../../shared/types/ipc/printed-documents.js";

const endpoint = "/api/ot/web-documents";
export const webDocumentsChannel = "otta-web-documents";

const integrity = z.enum([
  "verified",
  "missing",
  "modified",
  "incomplete",
  "unsafe",
  "unavailable",
]);
const webDocument = z.object({
  id: z.string().min(1),
  filename: z.string().min(1),
  registerId: z.number().int().positive(),
  generatedAt: z.string(),
  bytes: z.number().int().nonnegative(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  pages: z.number().int().nonnegative().nullable(),
  integrity,
  legacy: z.boolean(),
});
const listing = z.object({
  items: z.array(webDocument),
  pages: z.number().int().positive(),
});
const review = z.object({
  storage: z.enum(["available", "unavailable"]),
  files: z.array(
    z.object({
      filename: z.string(),
      state: z.enum(["unindexed", "abandoned", "unsafe"]),
    }),
  ),
});

export type WebPrintedDocument = z.infer<typeof webDocument>;

export async function listWebDocuments(filters: DocumentFilters) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== "") query.set(key, String(value));
  const search = query.toString();
  const response = await fetch(endpoint + (search ? `?${search}` : ""), {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Printed documents could not be loaded.");
  return listing.parse(await response.json());
}

export async function reviewWebDocuments(): Promise<DocumentReview> {
  const response = await fetch(endpoint + "/review", {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return { storage: "unavailable", files: [] };
  return review.parse(await response.json());
}

export function webDocumentUrl(id: string, download = false) {
  return `${endpoint}/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;
}
