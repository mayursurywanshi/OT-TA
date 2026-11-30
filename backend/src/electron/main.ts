import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  app,
  dialog,
  ipcMain,
  Menu,
  protocol,
  session,
  type BrowserWindow,
  type Session,
} from "electron";
import type { DatabaseSync } from "node:sqlite";
import { initializeDatabase } from "../database/connection.js";
import { databaseIn } from "../database/location.js";
import { openDesktopDatabase } from "./database.js";
import { createBusinessHandlers, dispatchBusiness } from "./ipc/business.js";
import { isTrustedSender } from "./ipc/common/handler.js";
import { appUrl, handleHealth } from "./ipc.js";
import { serveAsset } from "./protocol.js";
import { prepareStorage, resolveStorage } from "./storage.js";
import { createWindow } from "./window.js";

app.setName("OT-TA");
app.commandLine.appendSwitch("disable-background-networking");
protocol.registerSchemesAsPrivileged([
  { scheme: "otta", privileges: { standard: true, secure: true } },
]);

let mainWindow: BrowserWindow | undefined;
const smoke =
  (!app.isPackaged || process.platform === "win32") &&
  process.argv.includes("--otta-smoke");
let smokeHealthBlocked = smoke;
let quitting = false;
let smokeResultPath: string | undefined;
let smokeData: string | undefined;
let database: DatabaseSync | undefined;
let handlers: ReturnType<typeof createBusinessHandlers> | undefined;

function closeDatabase() {
  handlers = undefined;
  const connection = database;
  database = undefined;
  connection?.close();
}

function cleanup() {
  try {
    closeDatabase();
  } finally {
    if (smokeData) rmSync(smokeData, { recursive: true, force: true });
    smokeData = undefined;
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
  reopenForSmoke: () => void,
) {
  if (mainWindow || quitting) return;
  const { window, loaded } = createWindow(
    fileURLToPath(new URL("./preload.cjs", import.meta.url)),
    rendererSession,
  );
  mainWindow = window;
  window.once("closed", () => {
    mainWindow = undefined;
  });
  await loaded;
  if (smoke) {
    const { runDesktopSmoke } = await import("./smoke.js");
    const result = await runDesktopSmoke(
      window,
      () => {
        smokeHealthBlocked = false;
      },
      reopenForSmoke,
    );
    if (smokeResultPath) {
      writeFileSync(smokeResultPath, JSON.stringify(result) + "\n", {
        flag: "wx",
      });
    }
    app.quit();
  }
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
  prepareStorage(storage, app.isPackaged);
  if (smoke && app.isPackaged) {
    smokeResultPath = join(storage.session, "otta-smoke.json");
  }
  app.setPath("userData", storage.profile);
  app.setPath("sessionData", storage.session);
  app.setPath("crashDumps", storage.crashDumps);
  app.setAppLogsPath(storage.logs);
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  if (smoke) smokeData = mkdtempSync(join(storage.session, "otta-business-"));
  function connect() {
    database = smokeData
      ? initializeDatabase(databaseIn(smokeData))
      : openDesktopDatabase(storage, app.isPackaged);
    handlers = createBusinessHandlers(database);
  }
  function reopenForSmoke() {
    if (!smokeData) throw new Error("Smoke storage is unavailable.");
    closeDatabase();
    connect();
  }
  connect();
  for (const channel of Object.keys(handlers ?? {}) as (keyof ReturnType<
    typeof createBusinessHandlers
  >)[]) {
    ipcMain.handle(channel, (event, ...args: unknown[]) =>
      dispatchBusiness(trusted(event), handlers, channel, args),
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
  ipcMain.handle("otta:health", (event, ...args: unknown[]) => {
    return handleHealth(
      trusted(event),
      args,
      smokeHealthBlocked
        ? () => {
            throw new Error();
          }
        : undefined,
    );
  });

  app.on("activate", () => {
    void openWindow(rendererSession, reopenForSmoke).catch(showStartupError);
  });
  app.on("second-instance", () => {
    if (!mainWindow) {
      void openWindow(rendererSession, reopenForSmoke).catch(showStartupError);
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
  await openWindow(rendererSession, reopenForSmoke);
}

void start().catch(showStartupError);
