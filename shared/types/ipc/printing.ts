import type { IpcResult } from "./result.js";
import type { OtRegister } from "../ot/register.js";
import type { output } from "zod";
import type { dutyResponse } from "../../validations/ot/duty-entry.js";

export type PrintReference = { registerId: number; operationId: string };
export type PrintOutcome = "submitted" | "cancelled" | "failed" | "unknown";
export type SavedPdf = { filename: string; relativePath: string };
export type PrintOperation = PrintReference & {
  state:
    | "preparing"
    | "validating"
    | "ready"
    | "printing"
    | "generating"
    | "generated"
    | "saved"
    | "disposed"
    | PrintOutcome;
  reason?:
    | "unavailable"
    | "empty"
    | "rowless"
    | "layout"
    | "stale"
    | "timeout"
    | "renderer"
    | "expired"
    | "pdf"
    | "storage"
    | "publication-unknown";
  savedFile?: SavedPdf;
  metadataWarning?: boolean;
};
export type PrintSnapshot = {
  record: OtRegister;
  entries: output<typeof dutyResponse>[];
};
export type PrintRenderInput = {
  operationId: string;
  fingerprint: string;
  snapshot: PrintSnapshot;
};
export type PrintRenderReport = {
  operationId: string;
  fingerprint: string;
  status: "valid" | "overflow";
  pages: number;
};

export interface PrintingBridge {
  prepare(input: { registerId: number }): Promise<IpcResult<PrintOperation>>;
  status(input: PrintReference): Promise<IpcResult<PrintOperation>>;
  submit(
    input: PrintReference & { previewFingerprint: string },
  ): Promise<IpcResult<PrintOperation>>;
  generatePdf(
    input: PrintReference & { previewFingerprint: string },
  ): Promise<IpcResult<PrintOperation>>;
  cancel(input: PrintReference): Promise<IpcResult<PrintOperation>>;
}
export interface PrintRendererBridge {
  snapshot(): Promise<PrintRenderInput | null>;
  report(input: PrintRenderReport): Promise<boolean>;
}
