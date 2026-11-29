import electron = require("electron");
import type { DesktopBridge } from "../../../shared/types/desktop.js";

const bridge: DesktopBridge = {
  getHealth: () => electron.ipcRenderer.invoke("otta:health"),
};

electron.contextBridge.exposeInMainWorld("otTa", bridge);
