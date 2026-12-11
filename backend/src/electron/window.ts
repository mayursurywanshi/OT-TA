import { BrowserWindow, type Session } from "electron";
import { appUrl } from "./ipc.js";

export const title = "OT-TA — Railway Duty and Overtime Management System";

export function createWindow(preload: string, session: Session) {
  const window = new BrowserWindow({
    title,
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    resizable: true,
    show: false,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      session,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: false,
    },
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-frame-navigate", (event) =>
    event.preventDefault(),
  );
  window.webContents.on("will-redirect", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.on("page-title-updated", (event) => event.preventDefault());
  const reveal = () => {
    if (!window.isDestroyed() && !window.isVisible()) window.show();
  };
  // DOM readiness avoids waiting for Chromium's offscreen first-paint signal.
  window.webContents.once("dom-ready", reveal);
  window.once("ready-to-show", reveal);
  return { window, loaded: window.loadURL(appUrl) };
}
