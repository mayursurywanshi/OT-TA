import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import { registerResponse } from "../../../../../shared/validations/ot/register.js";
import { createDutyService } from "../duty-entry/duty.service.js";
import { createRegisterService } from "../register/register.service.js";

export function webPrintSnapshot(database: DatabaseSync, id: number) {
  const registers = createRegisterService(database);
  const { record, entries } = createDutyService(database).readRegisterSnapshot(
    id,
    () => registers.get(id),
  );
  const snapshot = {
    record: registerResponse.parse(record),
    entries: entries.map((entry) => dutyResponse.parse(entry)),
  };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(snapshot))
    .digest("hex");
  return { snapshot, fingerprint };
}
