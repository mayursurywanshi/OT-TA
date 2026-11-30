import { z } from "zod";
import {
  createRegisterBody,
  registerListQuery,
  registerListResponse,
  registerResponse,
  updateRegisterBody,
} from "../../../../../../shared/validations/ot/register.js";
import type { createRegisterService } from "../../../../modules/ot/register/register.service.js";
import { numericId, requestHandler } from "../../common/handler.js";

export function registerHandlers(
  service: ReturnType<typeof createRegisterService>,
) {
  return {
    "ot:register:create": requestHandler(
      z.tuple([createRegisterBody]),
      registerResponse,
      service.create,
    ),
    "ot:register:list": requestHandler(
      z.tuple([registerListQuery.default({ page: 1, limit: 20 })]),
      registerListResponse,
      service.list,
    ),
    "ot:register:get": requestHandler(
      z.tuple([numericId]),
      registerResponse,
      service.get,
    ),
    "ot:register:update": requestHandler(
      z.tuple([numericId, updateRegisterBody]),
      registerResponse,
      service.update,
    ),
    "ot:register:delete": requestHandler(
      z.tuple([
        numericId,
        z.strictObject({ confirm: z.boolean().optional() }).optional(),
      ]),
      z.null(),
      (id: number, options?: { confirm?: boolean }) => {
        service.delete(id, options?.confirm === true);
        return null;
      },
    ),
  };
}
