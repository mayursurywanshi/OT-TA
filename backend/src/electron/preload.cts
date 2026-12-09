import electron = require("electron");
import type { DesktopBridge } from "../../../shared/types/desktop.js";

import type { PrintRendererBridge } from "../../../shared/types/ipc/printing.js";

const ipc = electron.ipcRenderer;
const bridge: DesktopBridge = {
  onlineTrain: {
    capability: () => ipc.invoke("ot:online-train:capability"),
    credentialStatus: () => ipc.invoke("ot:online-train:credential-status"),
    selectCredential: () => ipc.invoke("ot:online-train:select-credential"),
    clearCredential: () => ipc.invoke("ot:online-train:clear-credential"),
    lookup: (request) => ipc.invoke("ot:online-train:lookup", request),
    cancel: (id) => ipc.invoke("ot:online-train:cancel", id),
  },
  documents: {
    list: (filters) => ipc.invoke("ot:documents:list", filters),
    verify: (id) => ipc.invoke("ot:documents:verify", id),
    view: (id) => ipc.invoke("ot:documents:view", id),
    reprint: (id) => ipc.invoke("ot:documents:reprint", id),
    review: () => ipc.invoke("ot:documents:review"),
  },
  printing: {
    prepare: (input) => ipc.invoke("ot:print:prepare", input),
    status: (input) => ipc.invoke("ot:print:status", input),
    submit: (input) => ipc.invoke("ot:print:submit", input),
    generatePdf: (input) => ipc.invoke("ot:print:generatePdf", input),
    cancel: (input) => ipc.invoke("ot:print:cancel", input),
  },
  getHealth: () => ipc.invoke("otta:health"),
  ot: {
    register: {
      create: (input) => ipc.invoke("ot:register:create", input),
      list: (filters) => ipc.invoke("ot:register:list", filters),
      get: (id) => ipc.invoke("ot:register:get", id),
      update: (id, input) => ipc.invoke("ot:register:update", id, input),
      delete: (id, options) => ipc.invoke("ot:register:delete", id, options),
    },
    dutyEntry: {
      create: (id, input) => ipc.invoke("ot:duty:create", id, input),
      list: (id, filters) => ipc.invoke("ot:duty:list", id, filters),
      get: (id) => ipc.invoke("ot:duty:get", id),
      update: (id, input) => ipc.invoke("ot:duty:update", id, input),
      delete: (id) => ipc.invoke("ot:duty:delete", id),
    },
  },
  train: {
    create: (input) => ipc.invoke("train:create", input),
    list: (filters) => ipc.invoke("train:list", filters),
    get: (id) => ipc.invoke("train:get", id),
    update: (id, input) => ipc.invoke("train:update", id, input),
    delete: (id) => ipc.invoke("train:delete", id),
  },
  station: {
    create: (input) => ipc.invoke("station:create", input),
    list: (filters) => ipc.invoke("station:list", filters),
    get: (id) => ipc.invoke("station:get", id),
    update: (id, input) => ipc.invoke("station:update", id, input),
    delete: (id) => ipc.invoke("station:delete", id),
  },
};

if (location.href === "otta://print/index.html") {
  const printing: PrintRendererBridge = {
    snapshot: () => ipc.invoke("ot:print-render:snapshot"),
    report: (input) => ipc.invoke("ot:print-render:report", input),
  };
  electron.contextBridge.exposeInMainWorld("otTaPrint", printing);
} else if (location.href === "otta://app/index.html") {
  electron.contextBridge.exposeInMainWorld("otTa", bridge);
}
