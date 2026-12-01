# OT register REST API

Base URL `http://127.0.0.1:4317`. Start native development with `npm run dev` or just the API with `npm run dev:backend`. For Docker, use the existing `npm run docker:up` command. The Vite proxy forwards `/api` in browser development. The packaged desktop uses [Electron IPC](electron-ipc.md) and starts no HTTP server.

Use **No Auth** in Postman. Send `Content-Type: application/json` for POST and PATCH. The other requests require no application headers. `Accept: application/json` is optional for all requests.

| Method | Path                    | Request                                                 | Success                                                                   |
| ------ | ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------- |
| POST   | `/api/ot/registers`     | Create JSON body, no query needed                       | `201 Created`, full register, relative `Location: /api/ot/registers/{id}` |
| GET    | `/api/ot/registers`     | Optional list query, no body                            | `200 OK`, items and pagination                                            |
| GET    | `/api/ot/registers/:id` | Positive decimal safe-integer ID, no body               | `200 OK`, full register                                                   |
| PATCH  | `/api/ot/registers/:id` | ID and nonempty partial JSON body                       | `200 OK`, full updated register                                           |
| DELETE | `/api/ot/registers/:id` | ID, optional `confirm=true` or `confirm=false`, no body | `204 No Content`, empty body                                              |

## Create and update fields

| Field                                                       | Create   | PATCH    | Validation                                                                       |
| ----------------------------------------------------------- | -------- | -------- | -------------------------------------------------------------------------------- |
| `periodFrom`                                                | Required | Optional | Real civil date `YYYY-MM-DD` from `0001-01-01` through `9999-12-18`.             |
| `employeeName`, `designation`, `headquarters`, `shedOrYard` | Optional | Optional | String up to 120 characters after trimming, or null.                             |
| `pfNumber`, `accountOrTicketNumber`                         | Optional | Optional | String up to 64 characters after trimming, or null. Leading zeros are preserved. |

Empty trimmed employee strings become null. Omitted employee fields become null on creation and retain their values on PATCH. Unknown body properties, empty PATCH bodies, and attempts to set derived or immutable fields are rejected. An incomplete header is a draft and this API supplies no print-ready status.

The server derives the period end as start plus 13 days. UTC calendar arithmetic in the service and the existing SQLite generated column agree across month, year, and leap-day boundaries. Month and year default to the start date when creating or changing a period. Existing reporting month and year are retained when the period is unchanged. Identical and overlapping periods are allowed. A period update is rejected if it would exclude an attached duty entry or row. PATCH preserves the creation timestamp and advances the update timestamp.

Synthetic create request:

```json
{
  "periodFrom": "2026-12-25",
  "employeeName": "Synthetic Employee",
  "pfNumber": "00012345",
  "accountOrTicketNumber": "000987"
}
```

Example full response for POST, GET by ID, and PATCH:

```json
{
  "id": 1,
  "period": {
    "from": "2026-12-25",
    "to": "2027-01-07",
    "month": 12,
    "year": 2026
  },
  "employee": {
    "name": "Synthetic Employee",
    "designation": null,
    "pfNumber": "00012345",
    "accountOrTicketNumber": "000987",
    "headquarters": null,
    "shedOrYard": null
  },
  "createdAt": "2026-11-30T10:00:00.000Z",
  "updatedAt": "2026-11-30T10:00:00.000Z"
}
```

Synthetic PATCH body for `/api/ot/registers/1`:

```json
{ "headquarters": "TEST-HQ", "designation": "Synthetic Designation" }
```

## List and delete

Pagination accepts `page` from 1 to 1,000,000 (default 1) and `limit` from 1 to 100 (default 20). Optional `year` is 1–9999, `month` is 1–12, and `fromDate` and `toDate` are valid calendar dates. A supplied date range is inclusive and must be ordered. Either bound can be omitted. Date filters return any period that overlaps the bounds. Year and month are calendar overlap filters rather than comparisons with the stored reporting labels. When both are supplied, the register must overlap that specific month in that year. A month alone matches that calendar month in any year. Unknown, duplicate, and malformed query fields are rejected. Sort order is start date descending, then ID descending. No matches yield an empty list with zero totals. A page beyond the last page has empty items with the original filtered totals.

Example `GET /api/ot/registers?year=2027&month=1&page=1&limit=20` response:

```json
{
  "items": [
    {
      "id": 1,
      "period": {
        "from": "2026-12-25",
        "to": "2027-01-07",
        "month": 12,
        "year": 2026
      },
      "employeeName": "Synthetic Employee",
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

An empty register can be deleted with `DELETE /api/ot/registers/1`. If it contains duty records, that request returns 409. Resubmit with `DELETE /api/ot/registers/1?confirm=true` to delete the register and its dependent duty entries and rows in a single transaction. Train and station lookups and printed files are outside the deletion. Replace `1` with the actual ID from the create response.

## Errors

| Status | Code                                    | Condition                                                                   |
| ------ | --------------------------------------- | --------------------------------------------------------------------------- |
| 400    | `REQUEST_ERROR`                         | Invalid body, ID, query, date, pagination, or unsupported route field.      |
| 404    | `REGISTER_NOT_FOUND`                    | The requested register does not exist.                                      |
| 409    | `REGISTER_PERIOD_CONFLICT`              | Period update excludes an attached duty date.                               |
| 409    | `REGISTER_DELETE_CONFIRMATION_REQUIRED` | Deleting a populated register requires `confirm=true`.                      |
| 409    | `REGISTER_CONSTRAINT`                   | SQLite constraint prevents the operation.                                   |
| 503    | `DATABASE_BUSY`                         | SQLite cannot acquire a lock. Retry after the competing operation finishes. |
| 500    | `INTERNAL_ERROR`                        | Unexpected failure.                                                         |

Invalid request example:

```json
{
  "error": {
    "code": "REQUEST_ERROR",
    "message": "The request could not be processed."
  }
}
```

Missing register example:

```json
{
  "error": { "code": "REGISTER_NOT_FOUND", "message": "OT register not found." }
}
```

Fastify parser errors retain their framework status with the same generic request-error envelope, for example 415 for an unsupported content type.

## Lifecycle and scope

Register routes, service, and repository live in `backend/src/modules/ot/register/`. Shared OT errors are in `backend/src/modules/ot/common/` and register validation is in `shared/validations/ot/register.ts`. Register tests live in `backend/tests/modules/ot/register/`.

Routes validate with shared Zod schemas and map HTTP responses. The transport-independent service manages period and deletion rules. The repository maps rows and uses bound SQLite parameters and the existing transaction helper. The server initializes and migrates one isolated development connection before listening and closes it during Fastify shutdown. A connection injected without ownership remains the caller's responsibility. Standalone tests inject memory or disposable databases. The existing schema and migrations are unchanged.

Existing `GET /api/health` and generic unknown-route responses are unchanged. The owner performs manual Postman testing with synthetic data. See the separate [duty API](ot-duty-api.md) and [Electron IPC](electron-ipc.md) contracts. Departure tolerance and the final OT eligibility formula are still pending.

## Register period and duty calculations

A period change checks existing stored duty dates first. If those dates fit, the same SQLite transaction validates the duty calculation against the proposed period. A projected fragment outside the period blocks the change with structured calculation issues. See the [duty API calculation contract](ot-duty-api.md#calculation-fields-and-conflicts).
