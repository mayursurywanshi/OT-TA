import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { registerIdParams } from "../../../../../shared/validations/ot/register.js";
import {
  createDutyBody,
  updateDutyBody,
  dutyListQuery,
  emptyDutyQuery,
  dutyResponse,
  type CreateDuty,
  type UpdateDuty,
  type DutyList,
} from "../../../../../shared/validations/ot/duty-entry.js";
import type { createDutyService } from "./duty.service.js";

type Id = { id: number };

export async function registerDutyRoutes(
  server: FastifyInstance,
  service: ReturnType<typeof createDutyService>,
) {
  const collection = "/api/ot/registers/:id/entries";
  const member = "/api/ot/entries/:id";
  const params = registerIdParams;
  const detail = z.toJSONSchema(dutyResponse);

  server.post<{ Params: Id; Body: CreateDuty }>(
    collection,
    {
      schema: {
        params,
        querystring: emptyDutyQuery,
        body: createDutyBody,
        response: { 201: detail },
      },
    },
    (request, reply) => {
      const entry = service.create(request.params.id, request.body);
      return reply
        .code(201)
        .header("Location", `/api/ot/entries/${entry.id}`)
        .send(entry);
    },
  );

  server.get<{ Params: Id; Querystring: DutyList }>(
    collection,
    {
      schema: {
        params,
        querystring: dutyListQuery,
        response: {
          200: z.toJSONSchema(z.object({ items: z.array(dutyResponse) })),
        },
      },
    },
    (request) => service.list(request.params.id, request.query),
  );

  server.get<{ Params: Id }>(
    member,
    {
      schema: {
        params,
        querystring: emptyDutyQuery,
        response: { 200: detail },
      },
    },
    (request) => service.get(request.params.id),
  );

  server.patch<{ Params: Id; Body: UpdateDuty }>(
    member,
    {
      schema: {
        params,
        querystring: emptyDutyQuery,
        body: updateDutyBody,
        response: { 200: detail },
      },
    },
    (request) => service.update(request.params.id, request.body),
  );

  server.delete<{ Params: Id }>(
    member,
    {
      schema: { params, querystring: emptyDutyQuery },
    },
    (request, reply) => {
      service.delete(request.params.id);
      return reply.code(204).send();
    },
  );
}
