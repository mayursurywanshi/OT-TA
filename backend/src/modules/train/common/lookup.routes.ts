import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  lookupPage,
  lookupQuery,
  type LookupQuery,
} from "../../../../../shared/validations/train/common.js";

const noQuery = z.strictObject({});
type Params = { id: string };

export function registerLookupRoutes<Create, Update, Record>(
  app: FastifyInstance,
  path: "/api/trains" | "/api/stations",
  schemas: {
    create: z.ZodType<Create>;
    update: z.ZodType<Update>;
    params: z.ZodType<Params>;
    response: z.ZodType<Record>;
  },
  service: {
    create(input: Create): Record;
    list(query: LookupQuery): { items: Record[] };
    get(id: string): Record;
    update(id: string, input: Update): Record;
    delete(id: string): void;
  },
  idOf: (record: Record) => string,
) {
  const detail = z.toJSONSchema(schemas.response);
  const member = path + "/:id";
  const memberSchema = { params: schemas.params, querystring: noQuery };

  app.post<{ Body: Create }>(
    path,
    {
      schema: {
        body: schemas.create,
        querystring: noQuery,
        response: { 201: detail },
      },
    },
    (request, reply) => {
      const record = service.create(request.body as Create);
      return reply
        .code(201)
        .header("Location", path + "/" + encodeURIComponent(idOf(record)))
        .send(record);
    },
  );
  app.get<{ Querystring: LookupQuery }>(
    path,
    {
      schema: {
        querystring: lookupQuery,
        response: { 200: z.toJSONSchema(lookupPage(schemas.response)) },
      },
    },
    (request) => service.list(request.query),
  );
  app.get<{ Params: Params }>(
    member,
    {
      schema: { ...memberSchema, response: { 200: detail } },
    },
    (request) => service.get(request.params.id),
  );
  app.patch<{ Params: Params; Body: Update }>(
    member,
    {
      schema: {
        ...memberSchema,
        body: schemas.update,
        response: { 200: detail },
      },
    },
    (request) => service.update(request.params.id, request.body as Update),
  );
  app.delete<{ Params: Params }>(
    member,
    { schema: memberSchema },
    (request, reply) => {
      service.delete(request.params.id);
      return reply.code(204).send();
    },
  );
}
