import { useEffect, useState } from "react";
import type {
  PrintRendererBridge,
  PrintRenderInput,
} from "../../../../../shared/types/ipc/printing.js";
import { RegisterPaperPreview } from "./register-paper-preview.js";
import type { PrintLayoutStatus } from "./print-register-page.js";

declare global {
  interface Window {
    otTaPrint?: PrintRendererBridge;
  }
}

export function IsolatedPrintDocument() {
  const [input, setInput] = useState<PrintRenderInput>();
  const [layout, setLayout] = useState<{
    status: PrintLayoutStatus;
    pages: number;
  }>();

  useEffect(() => {
    let active = true;
    void (async () => {
      const input = await window.otTaPrint?.snapshot();
      // Layout checks start after the local face and document fonts are ready.
      await document.fonts.load("8pt Arial");
      await document.fonts.load("bold 12pt Arial");
      await document.fonts.ready;
      if (active && input) setInput(input);
    })().catch(() => {
      /* Main owns the timeout and cleanup. */
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!input || !layout || layout.status === "pending") return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void window.otTaPrint
          ?.report({
            operationId: input.operationId,
            fingerprint: input.fingerprint,
            status: layout.status as "valid" | "overflow",
            pages: layout.pages,
          })
          .catch(() => {
            /* Main owns the timeout and cleanup. */
          });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [input, layout]);

  return (
    input && (
      <RegisterPaperPreview
        record={input.snapshot.record}
        entries={input.snapshot.entries}
        zoom={100}
        onValidation={(status, pages) =>
          setLayout((previous) =>
            previous?.status === status && previous.pages === pages
              ? previous
              : { status, pages },
          )
        }
      />
    )
  );
}
