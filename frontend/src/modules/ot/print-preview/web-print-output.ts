import { z } from "zod";
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import { registerResponse } from "../../../../../shared/validations/ot/register.js";
import type { PrintSnapshot } from "../../../../../shared/types/ipc/printing.js";
import { webDocumentsChannel } from "../printed-documents/web-document-api.js";

const snapshotResponse = z.object({
  snapshot: z.object({
    record: registerResponse,
    entries: z.array(dutyResponse),
  }),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});

export function webPrintUrl(id: number, fingerprint: string, dialog = false) {
  return `/?otta-print=${id}&snapshot=${fingerprint}${dialog ? "&dialog=1" : ""}`;
}

export function isWebPrintOrigin() {
  return (
    globalThis.location?.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(globalThis.location.hostname)
  );
}

export async function loadWebPrintSnapshot(id: number) {
  const response = await fetch(`/api/ot/registers/${id}/web-print-snapshot`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("The selected register could not be loaded.");
  const checked = snapshotResponse.parse(await response.json());
  if (checked.snapshot.record.id !== id)
    throw Error("Unexpected print register.");
  return checked;
}

export async function webPreviewFingerprint(snapshot: PrintSnapshot) {
  const canonical = { record: snapshot.record, entries: snapshot.entries };
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(canonical)),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function downloadWebPdf(
  snapshot: PrintSnapshot,
  signal: AbortSignal,
) {
  try {
    const fingerprint = await webPreviewFingerprint(snapshot);
    signal.throwIfAborted();
    const response = await fetch(
      `/api/ot/registers/${snapshot.record.id}/web-pdf`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fingerprint }),
        signal,
      },
    );
    if (!response.ok) {
      if (response.status === 412)
        return "The saved register changed. Refresh the preview before printing.";
      return response.status === 503
        ? "PDF export requires a local Chrome or Chromium installation. You can also use Print and choose Save as PDF."
        : "The web PDF could not be generated. Refresh the preview and try again.";
    }
    if (response.headers.get("Content-Type") !== "application/pdf")
      return "The web PDF could not be downloaded.";
    const filename = /^attachment; filename="(OT_[\d_a-z-]+\.pdf)"$/i.exec(
      response.headers.get("Content-Disposition") ?? "",
    )?.[1];
    if (!filename) return "The web PDF could not be downloaded.";
    const blob = await response.blob();
    signal.throwIfAborted();
    const address = URL.createObjectURL(blob);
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
    return response.headers.get("X-OTTA-History") === "unindexed"
      ? `Saved PDF: ${filename}. Document history could not be recorded. Review unindexed files in Printed Documents.`
      : `Saved PDF: ${filename}`;
  } catch {
    return "The web PDF could not be downloaded.";
  }
}
