import { initializePrintAdapter } from "./printing/native-print.js";
import { mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  app,
  dialog,
  ipcMain,
  Menu,
  net,
  protocol,
  session,
  type BrowserWindow,
  type Session,
} from "electron";
import type { DatabaseSync } from "node:sqlite";
import { openDesktopDatabase } from "./database.js";
import { createBusinessHandlers, dispatchBusiness } from "./ipc/business.js";
import { isTrustedSender } from "./ipc/common/handler.js";
import { appUrl, handleHealth } from "./ipc.js";
import { serveAsset } from "./protocol.js";
import {
  prepareLocalElectronProfile,
  prepareStorage,
  resolveStorage,
} from "./storage.js";
import { createDocumentHistory } from "./printing/document-history.js";
import { dispatchDocuments } from "./printing/documents-ipc.js";
import { createSavedDocumentViewer } from "./printing/saved-document-viewer.js";
import { storePortablePdf } from "./printing/pdf-storage.js";
import { createPrintPreparation } from "./printing/preparation.js";
import { createPrintRenderContext } from "./printing/render-context.js";
import { createRegisterService } from "../modules/ot/register/register.service.js";
import { createDutyService } from "../modules/ot/duty-entry/duty.service.js";
import {
  createGatewayLookupRunner,
  hostedLookupEndpoint,
  privateLookupEndpoint,
} from "./ipc/train/gateway-client.js";
import {
  createCredentialSession,
  loadPortableGatewayToken,
  personalGatewayOrigin,
} from "./ipc/train/online-lookup.credential.js";
import {
  createOnlineLookupIpc,
  onlineLookupActions,
} from "./ipc/train/online-lookup.ipc.js";
import { createWindow } from "./window.js";
import { createSmokeProfile } from "./smoke-profile.js";
import { getHealth } from "../services/health.js";

import { dutyResponse } from "../../../shared/validations/ot/duty-entry.js";
import { registerResponse } from "../../../shared/validations/ot/register.js";

import { gatewayTokenPattern } from "../../../shared/validations/train/online-lookup.js";

const portableWindows = app.isPackaged && process.platform === "win32";
let credentialReady: Promise<void> | undefined;
const trainCredential = createCredentialSession(
  async () => {
    if (!mainWindow || permanentLookup) return null;
    const selection = await dialog.showOpenDialog(mainWindow, {
      title: "Load private lookup access token",
      properties: ["openFile", "dontAddToRecent"],
      filters: [{ name: "Credential files", extensions: ["key", "txt"] }],
    });
    return !selection.canceled && selection.filePaths.length === 1
      ? (selection.filePaths[0] ?? null)
      : null;
  },
  (token) => gatewayTokenPattern.test(token),
);
// The official provider credential is held by the private server only.
const lookupEndpoint = app.commandLine.hasSwitch("ignore-certificate-errors")
  ? undefined
  : process.env.OTTA_HOSTED_LOOKUP_GATEWAY_ORIGIN !== undefined
    ? hostedLookupEndpoint(process.env.OTTA_HOSTED_LOOKUP_GATEWAY_ORIGIN)
    : (privateLookupEndpoint(process.env.OTTA_LOOKUP_GATEWAY_ORIGIN) ??
      (portableWindows
        ? hostedLookupEndpoint(personalGatewayOrigin)
        : undefined));
const permanentLookup =
  portableWindows &&
  lookupEndpoint === hostedLookupEndpoint(personalGatewayOrigin);
const dispatchOnlineLookup = createOnlineLookupIpc(
  trainCredential,
  lookupEndpoint
    ? createGatewayLookupRunner(lookupEndpoint, (input, init) =>
        net.fetch(String(input), {
          ...init,
          bypassCustomProtocolHandlers: true,
        }),
      )
    : undefined,
);

const printDutyEntries = dutyResponse.array();

app.setName("OT-TA");
app.commandLine.appendSwitch("disable-background-networking");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "otta",
    privileges: { standard: true, secure: true },
  },
]);

let mainWindow: BrowserWindow | undefined;
let smoke: ReturnType<typeof createSmokeProfile>;
let quitting = false;
let database: DatabaseSync | undefined;
let handlers: ReturnType<typeof createBusinessHandlers> | undefined;

let printing: ReturnType<typeof createPrintPreparation> | undefined;

let history: ReturnType<typeof createDocumentHistory> | undefined;
let documentViewer: ReturnType<typeof createSavedDocumentViewer> | undefined;

function closeDatabase() {
  history = undefined;
  printing?.invalidate();
  handlers = undefined;
  const connection = database;
  database = undefined;
  connection?.close();
}

function cleanup() {
  trainCredential.clear();
  try {
    documentViewer?.close();
    printing?.dispose();
    closeDatabase();
  } finally {
    smoke?.dispose();
    smoke = undefined;
  }
}

function trusted(event: Electron.IpcMainInvokeEvent) {
  return isTrustedSender(
    mainWindow?.webContents,
    event.sender,
    event.senderFrame,
    appUrl,
  );
}

function showStartupError() {
  if (quitting) return;
  quitting = true;
  if (smoke) console.error("OT-TA desktop smoke test failed.");
  else
    dialog.showErrorBox(
      "OT-TA",
      "OT-TA could not start. Verify the application files and writable storage location.",
    );
  try {
    cleanup();
  } finally {
    app.exit(1);
  }
}

async function openWindow(
  rendererSession: Session,
  reopenDatabase: () => DatabaseSync | undefined,
) {
  if (mainWindow || quitting) return;
  const { window, loaded } = createWindow(
    fileURLToPath(new URL("./preload.cjs", import.meta.url)),
    rendererSession,
  );
  mainWindow = window;
  window.once("closed", () => {
    trainCredential.clear();
    mainWindow = undefined;
    documentViewer?.close();
    printing?.invalidate();
  });
  await loaded;
  await smoke?.run(window, reopenDatabase);
}

async function start() {
  const storage = resolveStorage({
    platform: process.platform,
    packaged: app.isPackaged,
    applicationPath: app.getAppPath(),
    executablePath: app.getPath("exe"),
    ...(app.isPackaged && process.platform === "win32"
      ? { portableDirectory: process.env.PORTABLE_EXECUTABLE_DIR }
      : {}),
  });
  prepareStorage(storage, app.isPackaged, !portableWindows);
  // Chromium's disposable cache belongs on the host, not on removable storage.
  const transientSession = portableWindows
    ? mkdtempSync(join(app.getPath("temp"), "otta-session-"))
    : undefined;
  if (transientSession) {
    app.once("quit", () => {
      try {
        rmSync(transientSession, { recursive: true, force: true });
      } catch {
        // Chromium can still be releasing cache handles on Windows.
      }
    });
  }
  let profile = storage.profile;
  const localAppData = process.env.LOCALAPPDATA;
  if (portableWindows && localAppData && /^[A-Za-z]:[\\/]/.test(localAppData)) {
    try {
      profile = prepareLocalElectronProfile(localAppData);
    } catch {
      // Keep the portable profile available on a locked-down Windows account.
    }
  }
  // SQLite, PDFs and the private configuration keep their portable paths.
  app.setPath("userData", profile);
  app.setPath("sessionData", transientSession ?? storage.session);
  app.setPath("crashDumps", storage.crashDumps);
  app.setAppLogsPath(storage.logs);
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  smoke = createSmokeProfile(storage);
  function connect() {
    database =
      smoke?.open() ?? openDesktopDatabase(storage, app.isPackaged, true);
    handlers = createBusinessHandlers(database);
    history = createDocumentHistory(
      database,
      smoke?.root ?? storage.root,
      smoke?.root ?? (portableWindows ? dirname(storage.root) : storage.root),
    );
  }
  function reopenDatabase() {
    closeDatabase();
    connect();
    return database;
  }
  for (const action of onlineLookupActions) {
    ipcMain.handle(
      `ot:online-train:${action}`,
      async (event, ...args: unknown[]) => {
        const authorized = trusted(event);
        if (authorized) await credentialReady;
        if (
          permanentLookup &&
          authorized &&
          (action === "select-credential" || action === "clear-credential")
        ) {
          return trainCredential.status();
        }
        return dispatchOnlineLookup(
          trusted(event),
          event.sender.id,
          action,
          args,
        );
      },
    );
  }
  app.on("will-quit", () => {
    try {
      cleanup();
    } catch {
      console.error("OT-TA database shutdown failed.");
    }
  });

  await app.whenReady();
  if (!smoke && permanentLookup) {
    credentialReady = loadPortableGatewayToken(dirname(storage.root)).then(
      (token) => {
        if (token) trainCredential.configure(token);
      },
    );
  }
  Menu.setApplicationMenu(null);
  const rendererSession = session.fromPartition("otta-desktop", {
    cache: false,
  });
  rendererSession.setPermissionRequestHandler(
    (_contents, _permission, decide) => decide(false),
  );
  rendererSession.setPermissionCheckHandler(() => false);
  rendererSession.on("will-download", (event) => event.preventDefault());
  rendererSession.webRequest.onBeforeRequest((details, respond) => {
    respond({ cancel: !details.url.startsWith("otta://app/") });
  });
  rendererSession.protocol.handle("otta", (request) =>
    serveAsset(join(app.getAppPath(), "dist", "frontend"), request),
  );
  const printAdapter = initializePrintAdapter();
  const printContext = createPrintRenderContext(
    join(app.getAppPath(), "dist", "frontend"),
    fileURLToPath(new URL("./preload.cjs", import.meta.url)),
    printAdapter,
  );
  const viewer = createSavedDocumentViewer();
  documentViewer = viewer;
  for (const action of [
    "list",
    "verify",
    "view",
    "reprint",
    "review",
  ] as const) {
    ipcMain.handle(`ot:documents:${action}`, (event, ...args: unknown[]) =>
      dispatchDocuments(trusted(event), action, args, history, viewer.view),
    );
  }
  printing = createPrintPreparation({
    read(id) {
      const connection = database;
      if (!connection) throw new Error("Database unavailable.");
      const registers = createRegisterService(connection);
      const snapshot = createDutyService(connection).readRegisterSnapshot(
        id,
        () => registers.get(id),
      );
      return {
        record: registerResponse.parse(snapshot.record),
        entries: printDutyEntries.parse(snapshot.entries),
      };
    },
    ...printContext,
    indexPdf(record, file, certificate) {
      if (!history) throw Error("Document history unavailable.");
      history.record(record, file, certificate);
    },
    savePdf: (record, bytes, authorize, signal) =>
      storePortablePdf(
        smoke?.root ?? (portableWindows ? dirname(storage.root) : storage.root),
        record,
        bytes,
        authorize,
        signal,
        "Saved Register",
        history?.indexedNames(),
      ),
  });
  for (const action of [
    "prepare",
    "status",
    "cancel",
    "submit",
    "generatePdf",
  ] as const) {
    ipcMain.handle(`ot:print:${action}`, (event, ...args: unknown[]) =>
      printing!.dispatch(trusted(event), action, args),
    );
  }
  ipcMain.handle("otta:health", (event, ...args: unknown[]) => {
    return handleHealth(trusted(event), args, () => {
      smoke?.assertHealthy();
      return getHealth();
    });
  });

  app.on("activate", () => {
    void openWindow(rendererSession, reopenDatabase).catch(showStartupError);
  });
  app.on("second-instance", () => {
    if (!mainWindow) {
      void openWindow(rendererSession, reopenDatabase).catch(showStartupError);
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  process.once("SIGINT", () => app.quit());
  process.once("SIGTERM", () => app.quit());
  const initialWindow = openWindow(rendererSession, reopenDatabase);
  connect();
  for (const channel of Object.keys(handlers ?? {}) as (keyof ReturnType<
    typeof createBusinessHandlers
  >)[]) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const result = dispatchBusiness(trusted(event), handlers, channel, args);
      if (
        result.ok &&
        /^ot:(?:register|duty):(?:create|update|delete)$/.test(channel)
      )
        printing?.invalidate();
      return result;
    });
  }
  await initialWindow;
}

void start().catch(showStartupError);
