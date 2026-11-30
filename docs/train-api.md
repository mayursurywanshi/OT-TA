# Offline train lookup API

Base URL: `http://127.0.0.1:4317`. In Postman select **No Auth**. Use `Content-Type: application/json` on POST and PATCH. `Accept: application/json` is optional for all requests. GET and DELETE have empty request bodies.

Train number is the immutable SQLite text primary key `trains.number`. Use the response's `trainNumber` or POST's `Location` for individual requests. Number identity is case-sensitive and preserves leading zeros. The lookup holds train identity and optional station metadata.

| Method | Complete example URL                     | Request                            | Success                                                              |
| ------ | ---------------------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| POST   | `http://127.0.0.1:4317/api/trains`       | Create JSON below                  | `201 Created`, relative `Location: /api/trains/00042` and full train |
| GET    | `http://127.0.0.1:4317/api/trains`       | Optional `search`, `page`, `limit` | `200 OK` with items and pagination                                   |
| GET    | `http://127.0.0.1:4317/api/trains/00042` | Path ID is train number            | `200 OK` with full train                                             |
| PATCH  | `http://127.0.0.1:4317/api/trains/00042` | Path ID and nonempty partial JSON  | `200 OK` with updated full train                                     |
| DELETE | `http://127.0.0.1:4317/api/trains/00042` | Path ID                            | `204 No Content`, empty body                                         |

Only the list route accepts query fields. The accepted JSON fields map directly to SQLite:

| Field                              | SQLite column                          | Validation                                                                                                                                     |
| ---------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `trainNumber`                      | `number`                               | Required on POST. Trimmed string of 1–64 ASCII letters, digits, hyphens or underscores, starting with a letter or digit. Immutable.            |
| `trainName`                        | `name`                                 | Optional trimmed string up to 120 characters, or null.                                                                                         |
| `fromStationCode`, `toStationCode` | `from_station_code`, `to_station_code` | Optional station codes, or null. Referenced codes must exist and are stored using the found station ID. See the [station API](station-api.md). |
| `source`                           | `source`                               | Optional trimmed string up to 120 characters, or null.                                                                                         |
| `retrievedAt`                      | `retrieved_at`                         | Optional ISO datetime with a UTC `Z` suffix, or null.                                                                                          |
| `createdAt`, `updatedAt`           | `created_at`, `updated_at`             | Read-only UTC timestamps. PATCH preserves creation time and advances update time.                                                              |

Blank optional names or sources become null. Optional create fields default to null. PATCH preserves omitted fields and rejects empty bodies, immutable fields, and unknown fields. A duplicate train number yields 409 without replacing the current record.

### Search and pagination

Search accepts a trimmed string up to 120 characters. A blank search lists all trains. It uses case-insensitive Unicode lowercase substring matching against train number and name. Characters such as `%` and `_` are literal. Order is case-insensitive number ascending, then case-sensitive number ascending. The result is sorted as text. A search for the complete number may also match longer numbers. Use GET by ID for exact lookup.

Defaults are `page=1` and `limit=20`. Page range is 1–1,000,000 and limit range is 1–100. Invalid, unknown or duplicate query fields are rejected. No matches yield HTTP 200 with empty items and zero totals. A page after the last page has empty items and retains the matching totals.

### Synthetic Postman requests

First create the two stations in the [station examples](station-api.md) if testing links. POST these separate bodies to `http://127.0.0.1:4317/api/trains`. The second record works with an empty station table.

```json
{
  "trainNumber": "00042",
  "trainName": "Synthetic Express",
  "fromStationCode": "TSTA",
  "toStationCode": "TSTB",
  "source": "manual"
}
```

```json
{ "trainNumber": "X-00043", "trainName": "Synthetic Special" }
```

Example full response to the first POST, also the shape for GET by ID and PATCH:

```json
{
  "trainNumber": "00042",
  "trainName": "Synthetic Express",
  "fromStationCode": "TSTA",
  "toStationCode": "TSTB",
  "source": "manual",
  "retrievedAt": null,
  "createdAt": "2026-11-30T10:00:00.000Z",
  "updatedAt": "2026-11-30T10:00:00.000Z"
}
```

Try these requests:

- GET `http://127.0.0.1:4317/api/trains` for both records.
- GET `http://127.0.0.1:4317/api/trains?search=0042` for a number substring, or replace the search with `00042` for the full number.
- GET `http://127.0.0.1:4317/api/trains?search=eXpReSs` for a case-insensitive name match.
- GET `http://127.0.0.1:4317/api/trains?page=2&limit=1` for the second sorted record. For an empty result, use `?search=not-a-match`.
- GET `http://127.0.0.1:4317/api/trains/00042` for exact identity.
- PATCH that URL with `{"trainName":"Synthetic Express Revised","retrievedAt":"2026-11-30T10:15:00Z"}`. Expect 200 and preserved station links.
- POST `{"trainNumber":"00042"}` again and expect 409. POST `{"trainNumber":42}` and expect 400. PATCH with `{"trainNumber":"X-00043"}` and expect 400.
- Restart the same development backend with the same isolated test storage and repeat GET by ID to confirm persistence.
- DELETE `http://127.0.0.1:4317/api/trains/00042` and expect 204. GET that URL and expect 404. The future UI should ask for confirmation before sending DELETE.

With just the two sample trains in the database, the full list response is:

```json
{
  "items": [
    {
      "trainNumber": "00042",
      "trainName": "Synthetic Express",
      "fromStationCode": "TSTA",
      "toStationCode": "TSTB",
      "source": "manual",
      "retrievedAt": null,
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    },
    {
      "trainNumber": "X-00043",
      "trainName": "Synthetic Special",
      "fromStationCode": null,
      "toStationCode": null,
      "source": null,
      "retrievedAt": null,
      "createdAt": "2026-11-30T10:01:00.000Z",
      "updatedAt": "2026-11-30T10:01:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2, "totalPages": 1 }
}
```

### Verify historical snapshots

Do this sequence before deleting lookup records from the example above, using fresh synthetic IDs if those records already exist.

1. Create the two stations and the linked train. POST `{"periodFrom":"2026-12-01"}` to `http://127.0.0.1:4317/api/ot/registers`. Copy its numeric `id` as `R`.
2. POST the following body to `http://127.0.0.1:4317/api/ot/registers/R/entries`, replacing `R` with the numeric register ID. Save the returned `Location` as the duty URL.

```json
{
  "dutyType": "TRAIN_DUTY",
  "dutyDate": "2026-12-02",
  "trainNumber": "00042",
  "trainName": "Synthetic Express",
  "fromStationCode": "TSTA",
  "fromStationName": "Synthetic Origin Station",
  "toStationCode": "TSTB",
  "toStationName": "Synthetic Élan Station"
}
```

3. PATCH `http://127.0.0.1:4317/api/trains/00042` with `{"trainName":"Synthetic New Train Name"}` and PATCH `http://127.0.0.1:4317/api/stations/TSTA` with `{"stationName":"Synthetic New Station Name"}`. GET the duty URL and confirm both original names remain.
4. DELETE the cached train and both cached stations using their literal URLs. GET the duty URL again and confirm the original snapshot remains. Repeat step 2 to confirm manual duty creation also works without lookup data.

### Errors and integration

| Status | Code                                                                      |
| ------ | ------------------------------------------------------------------------- |
| 400    | `REQUEST_ERROR` for invalid input                                         |
| 404    | `TRAIN_NOT_FOUND`                                                         |
| 409    | `TRAIN_ALREADY_EXISTS`, `TRAIN_STATION_NOT_FOUND`, or `LOOKUP_CONSTRAINT` |
| 503    | `DATABASE_BUSY`                                                           |
| 500    | `INTERNAL_ERROR`                                                          |

Example: `{"error":{"code":"TRAIN_NOT_FOUND","message":"Train not found."}}`. Generic validation returns `{"error":{"code":"REQUEST_ERROR","message":"The request could not be processed."}}`.

The service and repository use the existing SQLite connection and are reused by [Electron IPC](electron-ipc.md). The paginated search supports future frontend autocomplete. Train schedules and actual journey data belong to the duty record. External providers and schedule retrieval are pending.
