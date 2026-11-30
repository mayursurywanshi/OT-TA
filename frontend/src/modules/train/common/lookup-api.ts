import { z } from "zod";
import type { DesktopBridge } from "../../../../../shared/types/desktop.js";
import type { LookupBridge } from "../../../../../shared/types/ipc/lookups.js";
import { lookupPage } from "../../../../../shared/validations/train/common.js";
import {
  businessRequest,
  resourcePath,
  withQuery,
} from "../../../services/business-transport.js";

export function createLookupApi<
  Record,
  Create extends object,
  Update extends object,
>(
  path: string,
  schema: z.ZodType<Record>,
  bridge: (desktop: DesktopBridge) => LookupBridge<Record, Create, Update>,
): LookupBridge<Record, Create, Update> {
  return {
    create: (input) =>
      businessRequest(
        (b) => bridge(b).create(input),
        path,
        schema,
        "POST",
        input,
      ),
    list: (filters) =>
      businessRequest(
        (b) => bridge(b).list(filters),
        withQuery(path, filters),
        lookupPage(schema),
      ),
    get: (id) =>
      businessRequest((b) => bridge(b).get(id), resourcePath(path, id), schema),
    update: (id, input) =>
      businessRequest(
        (b) => bridge(b).update(id, input),
        resourcePath(path, id),
        schema,
        "PATCH",
        input,
      ),
    delete: (id) =>
      businessRequest(
        (b) => bridge(b).delete(id),
        resourcePath(path, id),
        z.null(),
        "DELETE",
      ),
  };
}
