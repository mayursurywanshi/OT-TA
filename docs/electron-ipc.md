# Electron business IPC

The Electron main process applies existing migrations and opens one managed SQLite connection before registering the business handlers and loading the renderer. The main process uses the existing register, duty, train, and station services and repositories. The renderer talks to a sandboxed CommonJS preload via `contextBridge`; the desktop starts no Fastify listener.

## Allowlist and bridge signatures

All methods below are on `window.otTa`. Business methods return `Promise<IpcResult<T>>`. Register and entry IDs are positive safe integers. Train numbers and station codes are strings.

| Method signature                          | Fixed channel        | Success data                  |
| ----------------------------------------- | -------------------- | ----------------------------- |
| `getHealth()`                             | `otta:health`        | Existing direct health object |
| `ot.register.create(input)`               | `ot:register:create` | Register detail               |
| `ot.register.list(filters?)`              | `ot:register:list`   | Register items and pagination |
| `ot.register.get(id)`                     | `ot:register:get`    | Register detail               |
| `ot.register.update(id, input)`           | `ot:register:update` | Register detail               |
| `ot.register.delete(id, options?)`        | `ot:register:delete` | null                          |
| `ot.dutyEntry.create(registerId, input)`  | `ot:duty:create`     | Duty detail with rows         |
| `ot.dutyEntry.list(registerId, filters?)` | `ot:duty:list`       | Duty items with rows          |
| `ot.dutyEntry.get(id)`                    | `ot:duty:get`        | Duty detail with rows         |
| `ot.dutyEntry.update(id, input)`          | `ot:duty:update`     | Duty detail with rows         |
| `ot.dutyEntry.delete(id)`                 | `ot:duty:delete`     | null                          |
| `train.create(input)`                     | `train:create`       | Train detail                  |
| `train.list(filters?)`                    | `train:list`         | Train items and pagination    |
| `train.get(trainNumber)`                  | `train:get`          | Train detail                  |
| `train.update(trainNumber, input)`        | `train:update`       | Train detail                  |
| `train.delete(trainNumber)`               | `train:delete`       | null                          |
| `station.create(input)`                   | `station:create`     | Station detail                |
| `station.list(filters?)`                  | `station:list`       | Station items and pagination  |
| `station.get(stationCode)`                | `station:get`        | Station detail                |
| `station.update(stationCode, input)`      | `station:update`     | Station detail                |
| `station.delete(stationCode)`             | `station:delete`     | null                          |

Create and update accept the JSON body shapes from the [register](ot-register-api.md), [duty](ot-duty-api.md), [train](train-api.md), and [station](station-api.md) contracts. List filters use those contracts' query field names and string representations, for example `{ page: "1", limit: "20" }`. Omitted filters use the existing defaults. A populated register requires the explicit Boolean `{ confirm: true }`; a string value is invalid. The station and train member types preserve the existing identifier rules.

`IpcResult<T>` is `{ ok: true, data: T }` or `{ ok: false, error: { code: string, message: string } }`. Successful deletes use `{ ok: true, data: null }`. Business IPC preserves the REST domain codes without embedding HTTP status. `REQUEST_ERROR` corresponds to 400, missing codes to 404, conflicts to 409, `DATABASE_BUSY` to 503, and `INTERNAL_ERROR` to 500. Unknown failures and unavailable connections return a fixed safe message. The health method retains its existing direct result and rejection behavior. The response schemas only serialize approved fields.

Every request must come from the current application window's exact main-frame object at `otta://app/index.html`. The main process validates the entire argument tuple using shared Zod schemas. The preload exposes only the listed methods, and the existing sandbox, context isolation, navigation and permission denial, CSP, and custom protocol remain in effect. The bridge has no raw Electron, filesystem, SQL, environment, shell, or generic invocation methods.

## Storage and transport

| Context                    | SQLite path                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------ |
| Fastify native development | `.runtime/native-db/ot-ta.db`                                                        |
| Electron development       | `.runtime/desktop/data/ot-ta.db`                                                     |
| Packaged Windows           | `data/ot-ta.db` beneath the approved portable root                                   |
| Business smoke test        | Temporary database under the app's session directory, deleted after the smoke closes |

The desktop closes its connection during quit. Startup fails with a sanitized message if the portable path cannot be prepared or migration fails. It does not reset or replace the database and has no host fallback. The desktop uses the existing foreign keys, rollback journal, and synchronization settings. The packaged root follows the portable launcher directory or unpacked executable directory, independent of the USB drive letter.

Frontend feature adapters select the desktop bridge in Electron and relative REST calls through Vite in the browser. Both return the same result envelope. A desktop bridge rejection or missing preload fails closed. The verification screen still shows health only. Use the opt-in smoke command to exercise business operations until the feature screens exist.

## File structure

- `backend/src/electron/` retains `main.ts`, `window.ts`, `preload.cts`, `database.ts`, `storage.ts`, `protocol.ts`, `ipc.ts` (health), and `smoke.ts`.
- `backend/src/electron/ipc/` holds `business.ts`, `business-smoke.ts`, `common/handler.ts`, `ot/register/register.ipc.ts`, `ot/duty-entry/duty.ipc.ts`, and `train/{train,station}.ipc.ts`.
- `shared/types/desktop.ts` defines the preload surface. `shared/types/ipc/` holds `result.ts`, `register.ts`, `duty-entry.ts`, and `lookups.ts`.
- Frontend adapters are `frontend/src/modules/ot/{register/register-api,duty-entry/duty-api}.ts` and `frontend/src/modules/train/{train/train-api,station/station-api,common/lookup-api}.ts`. They use `frontend/src/services/business-transport.ts`.
- Handler and transport tests live in `backend/tests/electron/business-ipc.test.ts` and `frontend/src/services/business-transport.test.ts`.

## Manual macOS and Windows acceptance

On macOS, with native web development stopped, run `npm run dev:desktop` and confirm **Backend connected**. Check that `.runtime/desktop/data/ot-ta.db` exists. Quit the app and launch it again to confirm that it opens the same database. With native Fastify stopped, `http://127.0.0.1:4317/api/health` should be unreachable. Disconnect networking where permitted, relaunch, and verify health again. Run `npm run dev:desktop -- --otta-smoke` for the full business check. The expected output includes `business.operations: 20`, `business.reopened: true`, `business.snapshotsPreserved: true`, `rendererIsolated: true`, and `retry: "passed"`. The runner uses synthetic values and a disposable database. It exercises all 20 methods through the real renderer and preload, verifies rejected input and deletion protection, reopens SQLite, confirms the historical snapshot, and quits.

For Windows, use the freshly verified unpacked folder at `packaging-output/ipc-step-2.7/win-unpacked/`. Copy the **entire folder** to an approved writable USB drive. Run `OT-TA.exe` as a standard user and verify health offline. Confirm `data\ot-ta.db` exists alongside the application folder's runtime files. Quit before running the business smoke. From PowerShell in that folder:

```powershell
if (Test-Path .runtime/session/otta-smoke.json) {
  Remove-Item .runtime/session/otta-smoke.json
}
$app = Start-Process .\OT-TA.exe -ArgumentList '--otta-smoke' -Wait -PassThru
if ($app.ExitCode -ne 0) { throw "OT-TA smoke failed with exit code $($app.ExitCode)" }
Get-Content .runtime/session/otta-smoke.json -Raw
```

Expect the same business fields listed above and `arch: "x64"`. Smoke creates only its temporary DB and a result marker. Check that normal launches retain the USB database, close the app, safely eject, reconnect, and repeat on a different drive letter where available. Follow office IT policy for the unsigned executable. The package was inspected statically on macOS. Real Windows and USB acceptance for this revision remain pending.

Postman is for native REST and cannot call Electron IPC. Manual REST retesting is outside this step.

## Duty calculation integration

Existing duty channels use the same service and schema as the REST API. Requests accept optional `inRouteClassification` and explicit row position changes through `rows.update[].order`. Responses retain existing fields and add calculation status, signing defaults and effective times, progressive and duty values, daily projections and authoritative Late Memo state. Rejections keep the existing envelope and can include structured `error.issues`. See the [REST calculation field reference](ot-duty-api.md#calculation-fields-and-conflicts).

The main process owns the database and transaction. The trusted-frame and custom-protocol checks continue to apply. The isolated Electron smoke exercises an overnight split, a zero override, Late Memo, the dash marker and persistence across database reopen through the existing preload API.
