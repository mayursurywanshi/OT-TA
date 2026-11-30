import { z } from "zod";
import type { DutyBridge } from "../../../../../shared/types/ipc/duty-entry.js";
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import {
  businessRequest,
  resourcePath,
  withQuery,
} from "../../../services/business-transport.js";

const collection = (id: number) =>
  resourcePath("/api/ot/registers", id) + "/entries";
const member = (id: number) => resourcePath("/api/ot/entries", id);
const list = z.object({ items: z.array(dutyResponse) });

export const dutyApi: DutyBridge = {
  create: (id, input) =>
    businessRequest(
      (b) => b.ot.dutyEntry.create(id, input),
      collection(id),
      dutyResponse,
      "POST",
      input,
    ),
  list: (id, filters) =>
    businessRequest(
      (b) => b.ot.dutyEntry.list(id, filters),
      withQuery(collection(id), filters),
      list,
    ),
  get: (id) =>
    businessRequest((b) => b.ot.dutyEntry.get(id), member(id), dutyResponse),
  update: (id, input) =>
    businessRequest(
      (b) => b.ot.dutyEntry.update(id, input),
      member(id),
      dutyResponse,
      "PATCH",
      input,
    ),
  delete: (id) =>
    businessRequest(
      (b) => b.ot.dutyEntry.delete(id),
      member(id),
      z.null(),
      "DELETE",
    ),
};
