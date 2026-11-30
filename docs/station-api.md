# Offline station lookup API

Base URL: `http://127.0.0.1:4317`. In Postman select **No Auth**. Use `Content-Type: application/json` on POST and PATCH. `Accept: application/json` is optional. Send GET and DELETE without a body.

Station code is the immutable SQLite text primary key `stations.code`. Use the API's `stationCode` or the POST `Location` to construct member URLs. Create trims and uppercases the code. The code is 1–32 ASCII letters, digits, hyphens or underscores, beginning with a letter or digit. Member routes accept either case and prefer an exact stored match if case-distinct legacy codes already exist. New case-equivalent duplicates return 409.

| Method | Complete example URL                      | Request                                  | Success                                                                 |
| ------ | ----------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| POST   | `http://127.0.0.1:4317/api/stations`      | Required `stationCode` and `stationName` | `201 Created`, relative `Location: /api/stations/TSTA` and full station |
| GET    | `http://127.0.0.1:4317/api/stations`      | Optional `search`, `page`, `limit`       | `200 OK` with items and pagination                                      |
| GET    | `http://127.0.0.1:4317/api/stations/TSTA` | Path ID is station code                  | `200 OK` with full station                                              |
| PATCH  | `http://127.0.0.1:4317/api/stations/TSTA` | Path ID and `stationName` JSON           | `200 OK` with updated full station                                      |
| DELETE | `http://127.0.0.1:4317/api/stations/TSTA` | Path ID                                  | `204 No Content`, empty body                                            |

`stationName` maps to `stations.name` and requires a nonblank trimmed string of at most 120 characters. Unicode spelling is preserved. Read-only `createdAt` and `updatedAt` map to `created_at` and `updated_at`. PATCH preserves creation time and advances update time. Unknown fields, immutable IDs, null names, and empty patches are rejected. The existing station schema holds code, name and timestamps.

Search accepts a trimmed term up to 120 characters. It matches a case-insensitive Unicode lowercase substring of the code or name and treats `%` and `_` literally. Blank search lists all records. Sort order is code ascending ignoring case, then exact code ascending. Default pagination is page 1 and limit 20. Page range is 1–1,000,000 and limit range is 1–100. Only the list route accepts query parameters. Invalid, unknown, or repeated query parameters return 400. Empty results return HTTP 200 with empty items and zero totals.

### Synthetic Postman requests

Send these as separate POST bodies:

```json
{ "stationCode": "tsta", "stationName": "Synthetic Origin Station" }
```

```json
{ "stationCode": "TSTB", "stationName": "Synthetic Élan Station" }
```

Example detail response for the first POST and the response shape for GET by ID and PATCH:

```json
{
  "stationCode": "TSTA",
  "stationName": "Synthetic Origin Station",
  "createdAt": "2026-11-30T10:00:00.000Z",
  "updatedAt": "2026-11-30T10:00:00.000Z"
}
```

With just these two records, GET `http://127.0.0.1:4317/api/stations` returns:

```json
{
  "items": [
    {
      "stationCode": "TSTA",
      "stationName": "Synthetic Origin Station",
      "createdAt": "2026-11-30T10:00:00.000Z",
      "updatedAt": "2026-11-30T10:00:00.000Z"
    },
    {
      "stationCode": "TSTB",
      "stationName": "Synthetic Élan Station",
      "createdAt": "2026-11-30T10:01:00.000Z",
      "updatedAt": "2026-11-30T10:01:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 2, "totalPages": 1 }
}
```

- GET `http://127.0.0.1:4317/api/stations?search=tsta` for a code search.
- GET `http://127.0.0.1:4317/api/stations?search=%C3%89LAN` for a case-insensitive Unicode name search.
- GET `http://127.0.0.1:4317/api/stations?page=2&limit=1` for pagination. To test an empty result, use `?search=not-a-match`.
- GET `http://127.0.0.1:4317/api/stations/TSTA` for detail. PATCH it with `{"stationName":"Synthetic Origin Revised"}` and expect 200.
- POST `{"stationCode":"tStA","stationName":"Synthetic Duplicate"}` and expect 409. POST `{"stationCode":"TSTC","stationName":42}` and expect 400.
- Restart the same backend using the same isolated test storage and GET the detail to confirm persistence.
- DELETE `http://127.0.0.1:4317/api/stations/TSTA` and expect 204. GET it again and expect 404. The existing foreign key clears matching optional station references on cached trains. Other station and train records survive. Use the [historical snapshot sequence](train-api.md#verify-historical-snapshots) to confirm duty data survives station edits and deletion.

| Status | Code                                            |
| ------ | ----------------------------------------------- |
| 400    | `REQUEST_ERROR` for invalid input               |
| 404    | `STATION_NOT_FOUND`                             |
| 409    | `STATION_ALREADY_EXISTS` or `LOOKUP_CONSTRAINT` |
| 503    | `DATABASE_BUSY`                                 |
| 500    | `INTERNAL_ERROR`                                |

Example: `{"error":{"code":"STATION_NOT_FOUND","message":"Station not found."}}`. Generic validation returns `{"error":{"code":"REQUEST_ERROR","message":"The request could not be processed."}}`.

The offline station service and repository share the existing SQLite connection. The same service is used by [Electron IPC](electron-ipc.md). The search contract supports frontend autocomplete and station names are entered locally.
