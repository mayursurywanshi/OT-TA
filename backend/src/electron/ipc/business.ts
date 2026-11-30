import type { DatabaseSync } from "node:sqlite";
import { createRegisterService } from "../../modules/ot/register/register.service.js";
import { createDutyService } from "../../modules/ot/duty-entry/duty.service.js";
import { createStationService } from "../../modules/train/station/station.service.js";
import { createTrainService } from "../../modules/train/train/train.service.js";
import { registerHandlers } from "./ot/register/register.ipc.js";
import { dutyHandlers } from "./ot/duty-entry/duty.ipc.js";
import { stationHandlers } from "./train/station.ipc.js";
import { trainHandlers } from "./train/train.ipc.js";
import { invalidRequest, unavailable } from "./common/handler.js";

export function createBusinessHandlers(database: DatabaseSync) {
  return {
    ...registerHandlers(createRegisterService(database)),
    ...dutyHandlers(createDutyService(database)),
    ...trainHandlers(createTrainService(database)),
    ...stationHandlers(createStationService(database)),
  };
}

type Handlers = ReturnType<typeof createBusinessHandlers>;

export function dispatchBusiness(
  trusted: boolean,
  handlers: Handlers | undefined,
  channel: keyof Handlers,
  args: unknown[],
) {
  if (!trusted) return invalidRequest();
  if (!handlers) return unavailable();
  return Object.hasOwn(handlers, channel)
    ? handlers[channel](args)
    : invalidRequest();
}
