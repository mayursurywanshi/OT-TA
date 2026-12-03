import { BrowserWindow, session } from "electron";

const documentUrl = "otta://document/saved.pdf";
const pdfViewer = "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/";

// Bundled Chromium resources used by the offline PDF viewer.
const viewerResources = "chrome://resources/";

export function createSavedDocumentViewer() {
  const partition = session.fromPartition("otta-saved-document", {
    cache: false,
  });
  let current: { window: BrowserWindow; bytes: Buffer } | undefined;
  partition.setPermissionRequestHandler((_contents, _permission, decide) =>
    decide(false),
  );
  partition.setPermissionCheckHandler(() => false);
  partition.on("will-download", (event) => event.preventDefault());
  partition.webRequest.onBeforeRequest((details, done) =>
    done({
      cancel:
        details.url.split("#", 1)[0] !== documentUrl &&
        !details.url.startsWith(pdfViewer) &&
        !details.url.startsWith(viewerResources),
    }),
  );
  partition.protocol.handle("otta", (request) => {
    if (
      !current ||
      request.method !== "GET" ||
      request.url.split("#", 1)[0] !== documentUrl
    )
      return new Response(null, { status: 404 });
    return new Response(new Uint8Array(current.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
  function close() {
    const window = current?.window;
    current = undefined;
    if (window && !window.isDestroyed()) window.destroy();
  }
  return {
    close,
    async view(bytes: Buffer) {
      close();
      const window = new BrowserWindow({
        title: "Saved OT PDF",
        show: false,
        width: 1100,
        height: 820,
        autoHideMenuBar: true,
        webPreferences: {
          session: partition,
          plugins: true,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: false,
        },
      });
      current = { window, bytes };
      const cleanup = () => {
        if (current?.window === window) close();
      };
      window.once("closed", cleanup);
      window.webContents.once("render-process-gone", cleanup);
      window.webContents.on("will-navigate", (event) => event.preventDefault());
      window.webContents.on("will-frame-navigate", (event) => {
        if (!event.url.startsWith(pdfViewer)) event.preventDefault();
      });
      window.webContents.on("will-redirect", (event) => event.preventDefault());
      window.webContents.on("will-attach-webview", (event) =>
        event.preventDefault(),
      );
      window.webContents.on("before-input-event", (event, input) => {
        if ((input.control || input.meta) && input.key.toLowerCase() === "p")
          event.preventDefault();
      });
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      try {
        const timeout = setTimeout(cleanup, 15_000);
        try {
          await window.loadURL(documentUrl + "#toolbar=0");
        } finally {
          clearTimeout(timeout);
        }
        if (current?.window !== window) throw Error("Viewer superseded.");
        window.show();
      } catch (error) {
        cleanup();
        throw error;
      }
    },
  };
}
