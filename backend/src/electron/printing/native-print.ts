import type { WebContents, WebContentsPrintOptions } from "electron";
import type { PrintOutcome } from "../../../../shared/types/ipc/printing.js";

type Handoff = (contents: WebContents) => Promise<PrintOutcome>;
export type PrintAdapter = Readonly<{ handoff: Handoff }>;
const initialized = new WeakMap<PrintAdapter, "controlled" | "native">();
const controlledExecution = () =>
  process.env.NODE_ENV === "test" ||
  process.env.OTTA_CONTROLLED_PRINT_TEST === "1";

export const nativePrintOptions = Object.freeze({
  silent: false,
  pageSize: "A4",
  landscape: true,
  scaleFactor: 100,
  margins: Object.freeze({ marginType: "none" }),
  printBackground: true,
} satisfies WebContentsPrintOptions);

export function nativePrintOutcome(
  success: boolean,
  reason: string,
): PrintOutcome {
  if (success) return "submitted";
  if (reason === "Print job canceled") return "cancelled";
  if (
    reason === "Invalid printer settings" ||
    reason === "No printers available on the network"
  )
    return "failed";
  return "unknown";
}

function nativeHandoff(contents: WebContents): Promise<PrintOutcome> {
  if (controlledExecution())
    throw Error("Native printing is disabled during controlled execution.");
  return new Promise((resolve) => {
    contents.print(nativePrintOptions, (success, reason) =>
      resolve(nativePrintOutcome(success, reason)),
    );
  });
}

export function initializePrintAdapter(
  initializeControlled?: () => Handoff,
): PrintAdapter {
  const controlled = controlledExecution();
  if (controlled !== (typeof initializeControlled === "function"))
    throw Error("Expected print adapter was not injected.");
  const handoff = controlled ? initializeControlled!() : nativeHandoff;
  if (typeof handoff !== "function")
    throw Error("Print adapter initialization failed.");
  const adapter = Object.freeze({ handoff });
  initialized.set(adapter, controlled ? "controlled" : "native");
  return adapter;
}

export function verifyPrintAdapter(adapter: PrintAdapter) {
  const mode = controlledExecution() ? "controlled" : "native";
  if (initialized.get(adapter) !== mode)
    throw Error("Unexpected print adapter identity.");
  return mode;
}

export function dispatchPrint(adapter: PrintAdapter, contents: WebContents) {
  verifyPrintAdapter(adapter);
  return adapter.handoff(contents);
}
