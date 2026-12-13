import {
  withProvisionalJourneys,
  provisionalNotice,
} from "../duty-entry/web-provisional-journey.js";
import { useEffect, useState } from "react";
import { RegisterPaperPreview } from "./register-paper-preview.js";
import {
  previewEligibility,
  type PreviewResult,
} from "./print-preview-state.js";
import { loadWebPrintSnapshot } from "./web-print-output.js";
import type { PrintLayoutStatus } from "./print-register-page.js";

export function WebPrintDocument({
  id,
  dialog,
  fingerprint,
}: {
  id: number;
  dialog: boolean;
  fingerprint: string | null;
}) {
  const [result, setResult] = useState<PreviewResult>();
  const [layout, setLayout] = useState<PrintLayoutStatus>("pending");
  const eligibility = previewEligibility({ id }, result, layout);
  const status = eligibility.eligible
    ? "ready"
    : result && ("error" in result || layout !== "pending")
      ? "invalid"
      : "pending";

  useEffect(() => {
    let active = true;
    void loadWebPrintSnapshot(id).then(
      ({ snapshot, fingerprint: current }) => {
        if (active)
          setResult(
            fingerprint && fingerprint !== current
              ? {
                  error:
                    "The saved register changed. Refresh the preview before printing.",
                }
              : withProvisionalJourneys(
                    snapshot.entries,
                    snapshot.record.period,
                  ).provisional
                ? { error: provisionalNotice }
                : snapshot,
          );
      },
      () => {
        if (active)
          setResult({ error: "The selected register could not be loaded." });
      },
    );
    return () => {
      active = false;
    };
  }, [id, fingerprint]);

  useEffect(() => {
    if (!dialog || status !== "ready") return;
    const frame = requestAnimationFrame(() => window.print());
    return () => cancelAnimationFrame(frame);
  }, [dialog, status]);

  return (
    <div data-web-print={status}>
      {status === "invalid" && (
        <p role="alert">
          {result && "error" in result
            ? result.error
            : eligibility.reasons.join(" ")}
        </p>
      )}
      {result && "record" in result && (
        <RegisterPaperPreview
          record={result.record}
          entries={result.entries}
          zoom={100}
          onValidation={setLayout}
        />
      )}
    </div>
  );
}
