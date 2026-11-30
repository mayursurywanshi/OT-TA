import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createRegisterBody,
  updateRegisterBody,
  registerIdParams,
  registerListQuery,
  registerDeleteQuery,
  registerResponse,
  registerListResponse,
  type CreateRegister,
  type UpdateRegister,
  type RegisterList,
} from "../../../../../shared/validations/ot/register.js";
import type { createRegisterService } from "./register.service.js";

type Id = { id: number };

export async function registerOtRoutes(
  server: FastifyInstance,
  service: ReturnType<typeof createRegisterService>,
) {
  const detail = z.toJSONSchema(registerResponse);
  const collection = "/api/ot/registers";
  const member = collection + "/:id";

  server.post<{ Body: CreateRegister }>(
    collection,
    {
      schema: { body: createRegisterBody, response: { 201: detail } },
    },
    (request, reply) => {
      const register = service.create(request.body);
      return reply
        .code(201)
        .header("Location", `${collection}/${register.id}`)
        .send(register);
    },
  );

  server.get<{ Querystring: RegisterList }>(
    collection,
    {
      schema: {
        querystring: registerListQuery,
        response: { 200: z.toJSONSchema(registerListResponse) },
      },
    },
    (request) => service.list(request.query),
  );

  server.get<{ Params: Id }>(
    member,
    {
      schema: { params: registerIdParams, response: { 200: detail } },
    },
    (request) => service.get(request.params.id),
  );

  server.patch<{ Params: Id; Body: UpdateRegister }>(
    member,
    {
      schema: {
        params: registerIdParams,
        body: updateRegisterBody,
        response: { 200: detail },
      },
    },
    (request) => service.update(request.params.id, request.body),
  );

  server.delete<{ Params: Id; Querystring: { confirm?: "true" | "false" } }>(
    member,
    {
      schema: { params: registerIdParams, querystring: registerDeleteQuery },
    },
    (request, reply) => {
      service.delete(request.params.id, request.query.confirm === "true");
      return reply.code(204).send();
    },
  );
}
