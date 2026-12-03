import type { IpcResult } from "./result.js";

export type DocumentIntegrity =
  "verified" | "missing" | "modified" | "incomplete" | "unsafe" | "unavailable";
export type PrintedDocument = {
  id: number;
  registerId: number;
  from: string;
  to: string;
  filename: string;
  generatedAt: string;
  pages: number;
  bytes: number;
  integrity: DocumentIntegrity;
};
export type DocumentFilters = {
  search?: string;
  from?: string;
  to?: string;
  page?: number;
};
export type DocumentReview = {
  storage: "available" | "unavailable";
  files: { filename: string; state: "unindexed" | "abandoned" | "unsafe" }[];
};
export interface PrintedDocumentsBridge {
  list(
    filters: DocumentFilters,
  ): Promise<IpcResult<{ items: PrintedDocument[]; pages: number }>>;
  verify(id: number): Promise<IpcResult<{ integrity: DocumentIntegrity }>>;
  view(id: number): Promise<IpcResult<null>>;
  reprint(id: number): Promise<IpcResult<null>>;
  review(): Promise<IpcResult<DocumentReview>>;
}
