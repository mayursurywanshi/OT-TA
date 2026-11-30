import electron = require("electron");
import type { DesktopBridge } from "../../../shared/types/desktop.js";

const ipc = electron.ipcRenderer;
const bridge: DesktopBridge = {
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

electron.contextBridge.exposeInMainWorld("otTa", bridge);
