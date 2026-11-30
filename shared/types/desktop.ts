import type { HealthResponse } from "../validations/health.js";

import type { RegisterBridge } from "./ipc/register.js";
import type { DutyBridge } from "./ipc/duty-entry.js";
import type { TrainBridge, StationBridge } from "./ipc/lookups.js";

export interface DesktopBridge {
  getHealth(): Promise<HealthResponse>;
  ot: { register: RegisterBridge; dutyEntry: DutyBridge };
  train: TrainBridge;
  station: StationBridge;
}
