import { z } from "zod";
import type { RegisterBridge } from "../../../../../shared/types/ipc/register.js";
import {
  registerListResponse,
  registerResponse,
} from "../../../../../shared/validations/ot/register.js";
import {
  businessRequest,
  resourcePath,
  withQuery,
} from "../../../services/business-transport.js";

const path = "/api/ot/registers";

export const registerApi: RegisterBridge = {
  create: (input) =>
    businessRequest(
      (b) => b.ot.register.create(input),
      path,
      registerResponse,
      "POST",
      input,
    ),
  list: (filters) =>
    businessRequest(
      (b) => b.ot.register.list(filters),
      withQuery(path, filters),
      registerListResponse,
    ),
  get: (id) =>
    businessRequest(
      (b) => b.ot.register.get(id),
      resourcePath(path, id),
      registerResponse,
    ),
  update: (id, input) =>
    businessRequest(
      (b) => b.ot.register.update(id, input),
      resourcePath(path, id),
      registerResponse,
      "PATCH",
      input,
    ),
  delete: (id, options) =>
    businessRequest(
      (b) => b.ot.register.delete(id, options),
      withQuery(resourcePath(path, id), options),
      z.null(),
      "DELETE",
    ),
};
