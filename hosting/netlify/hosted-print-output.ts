import type { PrintSnapshot } from "../../shared/types/ipc/printing.js";
import { webPreviewFingerprint } from "../../frontend/src/modules/ot/print-preview/web-print-output.ts";
import { webDocumentsChannel } from "../../frontend/src/modules/ot/printed-documents/web-document-api.js";

export {
  loadWebPrintSnapshot,
  webPrintUrl,
} from "../../frontend/src/modules/ot/print-preview/web-print-output.ts";

export function isWebPrintOrigin() {
  return globalThis.location?.protocol === "https:";
}

export async function downloadWebPdf(
  snapshot: PrintSnapshot,
  signal: AbortSignal,
) {
  try {
    const fingerprint = await webPreviewFingerprint(snapshot);
    signal.throwIfAborted();
    const result = await fetch(
      `/api/ot/registers/${snapshot.record.id}/web-pdf`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fingerprint }),
        signal,
      },
    );
    if (result.status === 412)
      return "The saved register changed. Refresh the preview before saving.";
    if (result.status === 422)
      return "This register did not pass PDF layout validation.";
    if (result.status === 409) return "A PDF is already being generated.";
    if (!result.ok || result.headers.get("Content-Type") !== "application/pdf")
      return "Hosted PDF export is unavailable. You can use Print and choose Save as PDF for a local copy.";

    const filename = /^attachment; filename="(OT_[\d_a-z-]+\.pdf)"$/i.exec(
      result.headers.get("Content-Disposition") ?? "",
    )?.[1];
    if (!filename) return "The hosted PDF could not be downloaded.";
    const pdf = await result.blob();
    signal.throwIfAborted();
    const address = URL.createObjectURL(pdf);
    const link = document.createElement("a");
    link.href = address;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel(webDocumentsChannel);
      channel.postMessage("saved");
      channel.close();
    }
    return `Saved PDF: ${filename}`;
  } catch {
    return signal.aborted
      ? "PDF export cancelled."
      : "The hosted PDF could not be downloaded.";
  }
}
