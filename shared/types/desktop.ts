import type { HealthResponse } from "../validations/health.js";

export interface DesktopBridge {
  getHealth(): Promise<HealthResponse>;
}
