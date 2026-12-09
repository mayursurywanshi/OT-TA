import type { HealthResponse } from "../validations/health.js";

import type { RegisterBridge } from "./ipc/register.js";
import type { DutyBridge } from "./ipc/duty-entry.js";
import type { TrainBridge, StationBridge } from "./ipc/lookups.js";

import type { PrintingBridge } from "./ipc/printing.js";

import type { PrintedDocumentsBridge } from "./ipc/printed-documents.js";

import type { OnlineTrainLookupBridge } from "./train/online-lookup.js";

export interface DesktopBridge {
  onlineTrain: OnlineTrainLookupBridge;
  documents: PrintedDocumentsBridge;
  printing: PrintingBridge;
  getHealth(): Promise<HealthResponse>;
  ot: { register: RegisterBridge; dutyEntry: DutyBridge };
  train: TrainBridge;
  station: StationBridge;
}
