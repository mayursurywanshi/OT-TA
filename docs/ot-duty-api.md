# OT duty entry REST API

The base URL is `http://127.0.0.1:4317`. Start the API with `npm run dev:backend`, start both native services with `npm run dev`, or use the existing Docker development workflow. In Postman use **No Auth**. POST and PATCH require `Content-Type: application/json`. `Accept: application/json` is optional. Send GET and DELETE without a body.

| Method and complete URL                                   | Request                                                  | Success                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| POST `http://127.0.0.1:4317/api/ot/registers/:id/entries` | Register ID and create JSON                              | `201 Created`, duty detail, and relative `Location: /api/ot/entries/{id}` |
| GET `http://127.0.0.1:4317/api/ot/registers/:id/entries`  | Register ID, optional `dutyType` and `date` query fields | `200 OK`, `{"items":[...]}` with full details and rows                    |
| GET `http://127.0.0.1:4317/api/ot/entries/:id`            | Duty entry ID                                            | `200 OK`, duty detail                                                     |
| PATCH `http://127.0.0.1:4317/api/ot/entries/:id`          | Duty entry ID and nonempty partial JSON                  | `200 OK`, updated duty detail                                             |
| DELETE `http://127.0.0.1:4317/api/ot/entries/:id`         | Duty entry ID                                            | `204 No Content`, empty body                                              |

IDs are positive decimal safe integers. Query parameters are accepted only on list. Its filters combine with AND. `date` matches either an entry's duty date or any of its row dates, and the whole matching entry with all its rows is returned. An empty register returns `{"items":[]}`. Entries sort by duty date, stable entry order, then ID. Rows sort by date, row order, then ID. The list is unpaginated. Multiple entries can share a date. Within one entry each day can appear only once. New entries append within the register, and new or moved rows append within their target register date. Existing unaffected order values are retained.

## Request fields

Create requires `dutyType` and `dutyDate`. PATCH accepts any of the header fields and explicit row operations. Unknown fields, client-managed IDs, entry ordering, calculated data, timestamps, and register reassignment are rejected.

| Fields                                                                                                                    | Type and behavior                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `dutyType`                                                                                                                | `TRAIN_DUTY`, `MAINTENANCE`, `IN_ROUTE`, `TR`, `LAP`, or `OTHER`.                               |
| `dutyDate`                                                                                                                | Required on create. Valid calendar date `YYYY-MM-DD` inside the register.                       |
| `description`                                                                                                             | Optional string up to 240 characters after trimming, or null.                                   |
| `journeyDate`                                                                                                             | Optional `YYYY-MM-DD` or null. May fall outside the register.                                   |
| `trainNumber`                                                                                                             | Optional string up to 64 characters or null. Leading zeros are preserved.                       |
| `trainName`, `fromStationName`, `toStationName`, `trainSource`                                                            | Optional trimmed strings up to 120 characters or null.                                          |
| `fromStationCode`, `toStationCode`                                                                                        | Optional trimmed strings up to 32 characters or null.                                           |
| `trainRetrievedAt`                                                                                                        | Optional ISO UTC datetime with a `Z` suffix or null.                                            |
| `scheduledDepartureAt`, `scheduledArrivalAt`, `actualDepartureAt`, `actualArrivalAt`, `manualSignOnAt`, `manualSignOffAt` | Optional railway-local date and time `YYYY-MM-DDTHH:MM` or null, without a timezone or seconds. |

Blank strings in text fields become null. Omitted PATCH fields retain their values. Railway dates and clock times are Indian local civil values. The API preserves them as entered without interpreting the host timezone. The clock runs from `00:00` to `23:59`. Compare complete scheduled, actual, and manual signing pairs independently, allowing overnight and multi-day sequences. An arrival or sign-off before the corresponding departure or sign-on is rejected. An incomplete timing pair is allowed, and unknown actual timings remain null.

Train and journey fields are accepted for `TRAIN_DUTY` and `IN_ROUTE` without a train or station cache entry. Each entry stores an independent snapshot. `MAINTENANCE` and `OTHER` accept manual signing times. `OTHER` supports a custom description. `TR` and `LAP` reject train and signing fields and nonzero manual duty durations. Their supplied rows carry a known zero duty duration. Type changes validate the full resulting entry, so incompatible values must be explicitly cleared.

### Row inputs and mutation

Each new row requires `dutyDate` inside the register. Optional nullable fields are `manualDutyMinutes`, `progressiveOverrideMinutes`, `outStationRestMinutes`, `homeStationRestMinutes`, and `periodicRestMinutes` as nonnegative integers, `nightInBed` as a Boolean, and `periodicRestNote` as trimmed text up to 240 characters. Minutes may exceed 1,440. Null represents missing or cleared data and zero represents an explicit value. Train, station, and timing context belongs to the parent entry. The current row schema has no per-row timestamp or train snapshot columns.

Create accepts `rows` as an optional array. An omitted or empty array lets the service generate rows when the register has a complete plan. PATCH accepts `rows` as an object with at least one nonempty operation list:

- `add` takes new row objects without IDs.
- `update` takes objects with the row `id` and at least one row field. Omitted values and creation timestamps are preserved, and a moved row retains its ID.
- `remove` takes row IDs.

IDs must belong to the entry and may appear in only one operation. Removal happens before updates in supplied order, then additions. A date move into a still-occupied date is rejected by SQLite. Omitted rows are preserved. The whole PATCH rolls back if any operation fails. Journey dates are independent source values. A calculation that projects duty outside the selected period fails with a conflict.

## Response

POST, GET by ID, and PATCH return this shape. Audit timestamps are UTC. Recorded and calculated fields are server-owned. Uncalculated timings, delays, and durations remain null, except for the defined zero on TR and LAP rows. The authoritative Late Memo state distinguishes historical or unresolved information from a known outcome. A signed stored delay may be negative.

```json
{
  "id": 1,
  "registerId": 1,
  "order": 0,
  "type": "TRAIN_DUTY",
  "dutyDate": "2026-12-03",
  "journeyDate": null,
  "description": null,
  "train": {
    "number": "00042",
    "name": null,
    "from": { "code": "AAA", "name": null },
    "to": { "code": "BBB", "name": null },
    "source": null,
    "retrievedAt": null
  },
  "timings": {
    "scheduledDepartureAt": "2026-12-03T23:30",
    "scheduledArrivalAt": "2026-12-04T02:00",
    "actualDepartureAt": null,
    "actualArrivalAt": null,
    "recordedDepartureAt": null,
    "recordedArrivalAt": null,
    "calculatedSignOnAt": null,
    "calculatedSignOffAt": null,
    "departureDelayMinutes": null,
    "arrivalDelayMinutes": null
  },
  "overrides": { "signOnAt": null, "signOffAt": null },
  "rows": [
    {
      "id": 1,
      "registerId": 1,
      "dutyEntryId": 1,
      "dutyDate": "2026-12-03",
      "order": 0,
      "runningMinutes": null,
      "calculatedDutyMinutes": null,
      "lateMemo": false,
      "overrides": { "dutyMinutes": null, "progressiveMinutes": null },
      "rest": {
        "outStationMinutes": null,
        "homeStationMinutes": null,
        "periodicMinutes": null,
        "nightInBed": null,
        "periodicNote": null
      },
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    }
  ],
  "createdAt": "2026-11-30T10:00:00.000Z",
  "updatedAt": "2026-11-30T10:00:00.000Z"
}
```

## Errors

| Status | Code                                         | Meaning                                                       |
| ------ | -------------------------------------------- | ------------------------------------------------------------- |
| 400    | `REQUEST_ERROR`                              | Invalid JSON, ID, query or schema field.                      |
| 400    | `DUTY_DATE_OUTSIDE_PERIOD`                   | Entry or row lies outside the register.                       |
| 400    | `DUTY_TIME_SEQUENCE`                         | Complete source or manual signing pair runs backwards.        |
| 400    | `DUTY_TYPE_FIELDS`                           | Fields are incompatible with the resulting type.              |
| 400    | `DUTY_ROW_ASSOCIATION`                       | Unknown, foreign or repeated row ID.                          |
| 404    | `REGISTER_NOT_FOUND`, `DUTY_ENTRY_NOT_FOUND` | Parent register or duty entry is missing.                     |
| 409    | `DUTY_ROW_DATE_CONFLICT`, `DUTY_CONSTRAINT`  | Duplicate date within one entry or SQLite constraint failure. |
| 503    | `DATABASE_BUSY`                              | SQLite lock contention.                                       |
| 500    | `INTERNAL_ERROR`                             | Unexpected failure.                                           |

Example: `{"error":{"code":"DUTY_ENTRY_NOT_FOUND","message":"Duty entry not found."}}`. Schema validation uses `{"error":{"code":"REQUEST_ERROR","message":"The request could not be processed."}}`. Fastify parser failures such as unsupported content type can retain their framework status.

## Synthetic Postman sequence

1. POST `/api/ot/registers` with `{"periodFrom":"2026-12-01"}`. Use the returned ID as `R`; verify the period ends `2026-12-14`.
2. POST each of the following bodies to `/api/ot/registers/R/entries`. Expect 201 for each and keep the train duty ID as `E`, its first row ID as `A`, and the maintenance duty ID as `M`.

```json
{
  "dutyType": "TRAIN_DUTY",
  "dutyDate": "2026-12-03",
  "trainNumber": "00042",
  "fromStationCode": "AAA",
  "toStationCode": "BBB",
  "scheduledDepartureAt": "2026-12-03T23:30",
  "scheduledArrivalAt": "2026-12-04T02:00",
  "rows": [
    { "dutyDate": "2026-12-03" },
    { "dutyDate": "2026-12-04", "outStationRestMinutes": 0 }
  ]
}
```

```json
{
  "dutyType": "MAINTENANCE",
  "dutyDate": "2026-12-04",
  "manualSignOnAt": "2026-12-04T23:00",
  "manualSignOffAt": "2026-12-05T07:00",
  "rows": [{ "dutyDate": "2026-12-04" }]
}
```

```json
{
  "dutyType": "TR",
  "dutyDate": "2026-12-05",
  "rows": [{ "dutyDate": "2026-12-05" }]
}
```

```json
{
  "dutyType": "LAP",
  "dutyDate": "2026-12-06",
  "rows": [{ "dutyDate": "2026-12-06" }]
}
```

```json
{
  "dutyType": "IN_ROUTE",
  "dutyDate": "2026-12-07",
  "journeyDate": "2026-12-06",
  "trainNumber": "00042",
  "rows": [{ "dutyDate": "2026-12-07", "manualDutyMinutes": 1440 }]
}
```

```json
{
  "dutyType": "OTHER",
  "dutyDate": "2026-12-03",
  "description": "Synthetic special duty",
  "manualSignOnAt": "2026-12-03T10:00",
  "manualSignOffAt": "2026-12-03T11:00",
  "rows": [{ "dutyDate": "2026-12-03" }]
}
```

3. GET `/api/ot/registers/R/entries` and verify six entries, including two dated December 3. GET `/api/ot/registers/R/entries?dutyType=TRAIN_DUTY&date=2026-12-04` returns the full train duty. GET `/api/ot/entries/E` returns both train rows.
4. PATCH `/api/ot/entries/E` with the following; substitute the numeric ID `A` for `1`. Expect 200, updated manual overrides, the same existing row IDs, and preserved scheduled and actual timings.

```json
{
  "manualSignOnAt": "2026-12-03T22:30",
  "manualSignOffAt": "2026-12-04T03:00",
  "rows": {
    "update": [{ "id": 1, "progressiveOverrideMinutes": 0 }],
    "add": [{ "dutyDate": "2026-12-05", "nightInBed": false }]
  }
}
```

5. PATCH the same entry with `{"manualSignOnAt":null,"manualSignOffAt":null}` to clear both overrides. Expect 200. POST `{"dutyType":"TR","dutyDate":"2026-12-15"}` to the collection and expect 400 `DUTY_DATE_OUTSIDE_PERIOD`. POST `{"dutyType":"OTHER","dutyDate":"2026-12-03","manualSignOnAt":"2026-12-03T24:00"}` and expect 400 `REQUEST_ERROR`.
6. PATCH `/api/ot/registers/R` with `{"periodFrom":"2026-12-05"}`; expect 409 `REGISTER_PERIOD_CONFLICT`. DELETE `/api/ot/registers/R` without confirmation; expect 409 `REGISTER_DELETE_CONFIRMATION_REQUIRED`.
7. DELETE `/api/ot/entries/M`; expect 204, then GET it and expect 404. GET the register and verify it still exists.
8. DELETE `/api/ot/registers/R?confirm=true`; expect 204, then GET `/api/ot/entries/E` and expect 404.

## Architecture and pending calculations

Duty routes, service, and repository live in `backend/src/modules/ot/duty-entry/`. Shared OT errors are in `backend/src/modules/ot/common/` and duty validation is in `shared/validations/ot/duty-entry.ts`. Duty tests live in `backend/tests/modules/ot/duty-entry/`.

Routes use shared strict Zod schemas. The transport-independent service coordinates the existing SQLite connection and transactions, with fixed column mappings and bound values in the repository. Creating or editing an entry and its rows is atomic. Entry deletion cascades to its rows and preserves the parent register and lookup data. The duty entry DELETE route needs no API confirmation parameter. The future UI must ask before sending it. File outputs are outside the transaction.

Changes to duty dates or types, journey identity, source times, or manual signing times invalidate stored entry calculations and derived row values. Adding, removing or moving rows invalidates derived row values. This clears Late Memo and preserves manual corrections. Description and rest-only edits preserve existing calculated data. Progressive recalculation after edits or deletion belongs to the future engine.

The [database guide](database.md) preserves the original 14 columns, arrival tolerance and Late Memo rules, default signing times, eight-hour maintenance and 1,440-minute full transit rules. Departure tolerance and final OT eligibility remain pending. The service is also used by [Electron IPC](electron-ipc.md).

## Calculation fields and conflicts

Create and PATCH accept optional `inRouteClassification` for `IN_ROUTE`. Its values are `full-transit-day`, `partial-day` and `unknown` (the default). In a row update, optional nonnegative integer `order` changes physical position. An occupied position on the same date swaps with the affected row. Existing physical IDs remain attached to their manual values. A complete plan creates required dates and can retire obsolete generated dates with no manual fields. A still-required generated date cannot be removed.

The entry retains `timings` and `overrides`. The additive `calculation` object contains a register-wide `status` (`legacy`, `incomplete`, `completed` or `conflict`), structured `issues`, calculated and effective signing endpoints, and `closingProgressiveMinutes`. A row exposes its system-generated provenance in `generated`, authoritative `lateMemoState` and, where available, `calculation` with `dutyState`, `effectiveDutyMinutes`, calculated and effective progressive minutes, `column8Marker` and `journeyProjection`. Existing `calculatedDutyMinutes` and `overrides.dutyMinutes` retain their meanings. In the projection, `not-applicable` calls for a dash. `unknown` and `unresolved` have no value. The legacy Late Memo Boolean cannot distinguish an unknown value from a known absence.

A valid incomplete draft may return success with `status: "incomplete"` and issue codes. It retains source and manual inputs while the engine withholds a complete plan. A blocked mutation rolls back and returns HTTP 409 `DUTY_CALCULATION_CONFLICT` or HTTP 400 `DUTY_CALCULATION_INVALID`. The error retains `code` and `message` and adds an `issues` array with `stage`, `entryId` and `detail.code`, plus relevant civil dates or row IDs. Existing request, association and sequence errors keep their codes. GET never activates legacy records.
