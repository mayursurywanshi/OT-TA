import type {
  PrintingBridge,
  PrintOperation,
  PrintReference,
  PrintSnapshot,
} from "../../../../../shared/types/ipc/printing.js";

const stale =
  "The saved register changed. Refresh the preview before printing.";
const unknown =
  "The print submission outcome is unknown. Check the printer queue before trying again.";

export function printMessage(operation: PrintOperation) {
  switch (operation.state) {
    case "saved":
      return `Saved PDF: ${operation.savedFile?.relativePath ?? ""}${operation.metadataWarning ? ". Document history could not be recorded. Review unindexed files in Printed Documents." : ""}`;
    case "submitted":
      return "Print job submitted successfully.";
    case "cancelled":
      return "Printing was cancelled.";
    case "unknown":
      return operation.reason === "publication-unknown"
        ? "The PDF save outcome is unknown. Check printed-documents/OT before trying again."
        : unknown;
  }
  switch (operation.reason) {
    case "stale":
      return stale;
    case "storage":
      return "The PDF could not be saved. Check that USB storage is connected, writable and has free space.";
    case "layout":
      return "The prepared document does not fit the approved layout.";
    case "expired":
      return "The prepared document expired. Refresh the preview and try again.";
    case "rowless":
    case "empty":
      return "The saved register is not eligible for printing. Refresh the preview.";
  }
  return "Printing failed. Review the register and printer settings before trying again.";
}

export async function submitPreviewPrint(
  bridge: Pick<PrintingBridge, "prepare" | "status" | "cancel" | "submit"> &
    Partial<Pick<PrintingBridge, "generatePdf">>,
  snapshot: PrintSnapshot,
  signal: AbortSignal,
  output: "print" | "pdf" = "print",
) {
  let reference: PrintReference | undefined;
  let submitting = false;
  const cancel = () => {
    if (!reference || (submitting && output === "print")) return;
    const pending = reference;
    reference = undefined;
    void bridge.cancel(pending).catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  try {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(snapshot)),
    );
    if (signal.aborted) return;
    const previewFingerprint = Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const prepared = await bridge.prepare({ registerId: snapshot.record.id });
    if (!prepared.ok) return prepared.error.message;
    const { registerId, operationId } = prepared.data;
    reference = { registerId, operationId };
    while (!signal.aborted) {
      const status = await bridge.status(reference);
      if (signal.aborted) break;
      if (!status.ok) return status.error.message;
      if (status.data.state === "ready") {
        submitting = true;
        const send = output === "print" ? bridge.submit : bridge.generatePdf;
        if (!send) return "PDF saving is unavailable.";
        const result = await send({
          ...reference,
          previewFingerprint,
        });
        reference = undefined;
        return result.ok ? printMessage(result.data) : result.error.message;
      }
      if (
        status.data.state !== "preparing" &&
        status.data.state !== "validating"
      )
        return printMessage(status.data);
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    }
  } catch {
    return submitting
      ? output === "pdf"
        ? "The PDF save outcome is unknown. Check printed-documents/OT before trying again."
        : unknown
      : "The register could not be prepared for printing.";
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}
