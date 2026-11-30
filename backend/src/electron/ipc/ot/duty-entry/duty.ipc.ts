import { z } from "zod";
import {
  createDutyBody,
  dutyListQuery,
  dutyResponse,
  updateDutyBody,
} from "../../../../../../shared/validations/ot/duty-entry.js";
import type { createDutyService } from "../../../../modules/ot/duty-entry/duty.service.js";
import { numericId, requestHandler } from "../../common/handler.js";

export function dutyHandlers(service: ReturnType<typeof createDutyService>) {
  return {
    "ot:duty:create": requestHandler(
      z.tuple([numericId, createDutyBody]),
      dutyResponse,
      service.create,
    ),
    "ot:duty:list": requestHandler(
      z.tuple([numericId, dutyListQuery.default({})]),
      z.object({ items: z.array(dutyResponse) }),
      service.list,
    ),
    "ot:duty:get": requestHandler(
      z.tuple([numericId]),
      dutyResponse,
      service.get,
    ),
    "ot:duty:update": requestHandler(
      z.tuple([numericId, updateDutyBody]),
      dutyResponse,
      service.update,
    ),
    "ot:duty:delete": requestHandler(z.tuple([numericId]), z.null(), (id) => {
      service.delete(id);
      return null;
    }),
  };
}
