import { BrowserWindow, ipcMain, session } from "electron";
import type {
  PrintRenderInput,
  PrintReference,
  PrintRenderReport,
} from "../../../../shared/types/ipc/printing.js";
import { isTrustedSender } from "../ipc/common/handler.js";
import { printAssetUrl, serveAsset } from "../protocol.js";
import { generateOfflinePdf } from "./offline-pdf.js";
import {
  dispatchPrint,
  verifyPrintAdapter,
  type PrintAdapter,
} from "./native-print.js";
import { renderReport } from "./preparation.js";

const printUrl = "otta://print/index.html";

export function createPrintRenderContext(
  root: string,
  preload: string,
  adapter: PrintAdapter,
) {
  verifyPrintAdapter(adapter);
  const partition = session.fromPartition("otta-print-render", {
    cache: false,
  });
  partition.setPermissionRequestHandler((_contents, _permission, decide) =>
    decide(false),
  );
  partition.setPermissionCheckHandler(() => false);
  partition.on("will-download", (event) => event.preventDefault());
  partition.webRequest.onBeforeRequest((details, done) =>
    done({ cancel: !printAssetUrl(details.url) }),
  );
  partition.protocol.handle("otta", (request) => {
    const url = printAssetUrl(request.url);
    return url && request.method === "GET"
      ? serveAsset(root, new Request(url))
      : new Response(null, { status: 404 });
  });

  let job:
    | {
        window: BrowserWindow;
        input: PrintRenderInput;
        read: boolean;
        reported: boolean;
        resolve: (result: PrintRenderReport) => void;
        stop: () => void;
      }
    | undefined;
  const trusted = (event: Electron.IpcMainInvokeEvent) =>
    isTrustedSender(
      job?.window.webContents,
      event.sender,
      event.senderFrame,
      printUrl,
    );
  ipcMain.handle("ot:print-render:snapshot", (event, ...args: unknown[]) => {
    if (!trusted(event) || args.length || !job || job.read) return null;
    job.read = true;
    return job.input;
  });
  ipcMain.handle("ot:print-render:report", (event, ...args: unknown[]) => {
    if (!trusted(event) || !job?.read || job.reported) return false;
    const result = renderReport.safeParse(args[0]);
    if (
      args.length !== 1 ||
      !result.success ||
      result.data.operationId !== job.input.operationId ||
      result.data.fingerprint !== job.input.fingerprint
    ) {
      job.stop();
      return false;
    }
    job.reported = true;
    job.resolve(result.data);
    return true;
  });

  const render = (
    input: PrintRenderInput,
    signal: AbortSignal,
    onFailure: () => void,
  ) =>
    new Promise<PrintRenderReport>((resolve, reject) => {
      if (job || signal.aborted)
        return reject(new Error("Print renderer unavailable."));
      const window = new BrowserWindow({
        show: false,
        width: 1280,
        height: 900,
        webPreferences: {
          preload,
          session: partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: false,
          backgroundThrottling: false,
        },
      });
      function release() {
        if (job?.window !== window) return;
        job = undefined;
        signal.removeEventListener("abort", release);
        if (!window.isDestroyed()) window.destroy();
        reject(new Error("Print renderer released."));
      }
      const stop = () => {
        if (job?.window !== window) return;
        release();
        onFailure();
      };
      job = { window, input, read: false, reported: false, resolve, stop };
      signal.addEventListener("abort", release, { once: true });
      const contents = window.webContents;
      contents.on("will-navigate", (event) => event.preventDefault());
      contents.on("will-frame-navigate", (event) => event.preventDefault());
      contents.on("will-redirect", (event) => event.preventDefault());
      contents.on("will-attach-webview", (event) => event.preventDefault());
      contents.setWindowOpenHandler(() => ({ action: "deny" }));
      contents.once("render-process-gone", stop);
      window.once("closed", stop);
      void window.loadURL(printUrl).catch(stop);
    });
  function validatedContents(reference: PrintReference, fingerprint: string) {
    if (
      !job?.reported ||
      job.input.operationId !== reference.operationId ||
      job.input.snapshot.record.id !== reference.registerId ||
      job.input.fingerprint !== fingerprint ||
      job.window.isDestroyed() ||
      job.window.webContents.getURL() !== printUrl
    )
      return undefined;
    return job.window.webContents;
  }
  return {
    render,
    async print(reference: PrintReference, fingerprint: string) {
      const contents = validatedContents(reference, fingerprint);
      return contents ? dispatchPrint(adapter, contents) : ("failed" as const);
    },
    async generatePdf(reference: PrintReference, fingerprint: string) {
      const contents = validatedContents(reference, fingerprint);
      if (!contents) throw new Error("Print renderer unavailable.");
      return generateOfflinePdf(contents);
    },
  };
}
