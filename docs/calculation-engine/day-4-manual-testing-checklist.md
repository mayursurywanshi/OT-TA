# Day 4 manual calculation and Windows acceptance

Use synthetic data in a new test workspace or a fresh USB application folder. Keep existing databases and USB folders out of this exercise. The owner approved Step 4.12 with 15 passed, zero failed and three blocked. All 15 executable manual cases passed (100%). D4-03, D4-06 and D4-16 are deferred to Day 5. Native and Docker automation each passed 491/491, database regressions passed 15/15 and real Electron automation exercised 20/20 IPC operations. Manual calculation results were verified through REST. Windows results are owner-reported physical tests. IPC evidence came from automation.

## Start isolated environments

From the OT-TA repository on macOS, make a temporary code copy without environment files or runtime data.

```sh
otta_source="$PWD"
otta_test="$(mktemp -d /tmp/otta-day4.XXXXXX)"
cp -R frontend backend shared package.json tsconfig.json tsconfig.backend.json tsconfig.desktop.json vite.config.ts "$otta_test/"
ln -s "$otta_source/node_modules" "$otta_test/node_modules"
printf '%s\n' "$otta_test"
cd "$otta_test"
BACKEND_PORT=24317 FRONTEND_PORT=25173 npm run dev
```

Open [native development](http://127.0.0.1:25173). Its database is in `.runtime/native-db/ot-ta.db` inside the temporary copy. Stop with Ctrl+C. To verify restart, repeat the last command in the same copy. In a second terminal, from that temporary copy, use `npm run dev:desktop` to start Electron with a separate temporary-copy database at `.runtime/desktop/data/ot-ta.db`. Quit and run the command again for restart testing. The disposable automated desktop smoke command is `npm run dev:desktop -- --otta-smoke`.

For Docker, run this from the original source repository. The container uses a disposable internal database without an owner data mount.

```sh
docker compose -p ot-ta-step412 --env-file .env.example -f docker-compose.yml run --rm --no-deps --build -T --name ot-ta-step412-browser -p 127.0.0.1:35173:5173 app
```

Open [Docker development](http://127.0.0.1:35173). Stop with Ctrl+C, or use `docker stop ot-ta-step412-browser` from a separate terminal. Removing this container removes its synthetic database. Run `npm test` and `npm run docker:test` from the source repository for automated verification.

### REST and Electron console helper

Open DevTools on the isolated browser and run the following in the console. REST calls go to the same-origin API through Vite. The equivalent desktop calls use the existing isolated preload. The helper returns errors as data so the conflict cases can inspect them. Assign each returned entry to a variable before making changes so its ID can be reused.

```js
const api = async (path, method = "GET", body) => {
  const response = await fetch("/api/ot/" + path, {
    method,
    ...(body && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 204) return null;
  const data = await response.json();
  return response.ok ? data : { status: response.status, error: data.error };
};
const bridge = window.otTa?.ot;
const result = async (operation) => {
  const response = await operation;
  return response.ok ? response.data : { error: response.error };
};
const fresh = () =>
  bridge
    ? result(
        bridge.register.create({
          periodFrom: "2026-12-01",
          employeeName: "Synthetic Day 4",
        }),
      )
    : api("registers", "POST", {
        periodFrom: "2026-12-01",
        employeeName: "Synthetic Day 4",
      });
const add = (r, body) =>
  bridge
    ? result(bridge.dutyEntry.create(r.id, body))
    : api("registers/" + r.id + "/entries", "POST", body);
const list = (r) =>
  bridge
    ? result(bridge.dutyEntry.list(r.id))
    : api("registers/" + r.id + "/entries");
const edit = (e, body) =>
  bridge
    ? result(bridge.dutyEntry.update(e.id, body))
    : api("entries/" + e.id, "PATCH", body);
const remove = (e) =>
  bridge
    ? result(bridge.dutyEntry.delete(e.id))
    : api("entries/" + e.id, "DELETE");
const date = (n) => "2026-12-" + String(n).padStart(2, "0");
const at = (n, clock) => date(n) + "T" + clock;
const train = (n, departure, arrival, end = n, actual = arrival) => ({
  dutyType: "TRAIN_DUTY",
  dutyDate: date(n),
  trainNumber: "00042",
  fromStationCode: "TEST-A",
  toStationCode: "TEST-B",
  scheduledDepartureAt: at(n, departure),
  actualDepartureAt: at(n, departure),
  scheduledArrivalAt: at(end, arrival),
  actualArrivalAt: at(end, actual),
});
```

Use a fresh register per case unless it refers to an earlier fixture. All clock strings in the console are 24-hour civil values. Compare REST and IPC using separate fresh registers. Electron DevTools are disabled. Execute the manual JSON steps through REST and use the automated IPC equivalent from the repository with `npm test -- backend/tests/modules/ot/duty-entry/calculation-integration.test.ts`. Use the isolated Electron smoke command above for the real desktop run.

## 1. Browser and macOS desktop calculation testing

| ID    | Environment and precondition                                     | Synthetic input and steps                                                                                                                                                                                                                                         | Expected result                                                                                                                                                                               | Actual                                                                 | Status  |
| ----- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------- |
| D4-01 | Native Chrome, Docker Chrome, macOS Electron. Isolated app open. | Create a register with employee name Synthetic Day 4 and period start 01/12/2026. Open OT Dashboard, New OT Register, OT Duty Register, Saved OT Registers, Print Preview and Printed Documents. Find the synthetic register in Saved OT Registers and reopen it. | All six OT screens open. Register period ends 14/12/2026. The saved register reopens.                                                                                                         | Native 10/10, Docker 10/10, Electron 11/11                             | Pass    |
| D4-02 | Browser REST and macOS IPC. Fresh register for each boundary.    | Add `train(1,"08:00","12:00",1,"12:15")` and, in a separate register, `train(1,"08:00","12:00",1,"12:16")`. Read each with `list(r)`.                                                                                                                             | Both sign on 07:00. At 15 minutes sign-off is 13:00, duty 360 minutes, memo not required. At 16 minutes sign-off is 13:16, duty 376 minutes, memo required.                                   | Arrival boundary results 360 and 376 minutes. Integration suite 15/15. | Pass    |
| D4-03 | OT Duty Register and Print Preview. D4-02 completed.             | Open both registers and compare Column 10 and Late Memo display with `list(r)`.                                                                                                                                                                                   | UI should render calculated Progressive Hours and distinguish three memo states. Current UI uses manual progressive override and the legacy memo Boolean. Use D4-02 for backend verification. | Frontend calculation bindings pending                                  | Blocked |

## 2. Overnight and multi-day duty testing

| ID    | Environment and precondition                               | Synthetic input and steps                                                                                                            | Expected result                                                                                                                                                                                                   | Actual                                                              | Status  |
| ----- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------- |
| D4-04 | REST and IPC. Fresh register.                              | Add `train(3,"22:00","06:00",4)`. Read rows and projection states. Save IDs. PATCH actual arrival to `at(4,"06:16")` and read again. | Two rows with the same IDs after edit. Duty changes from 180 + 420 to 180 + 436. Day 3 has departure and Sign On, with arrival, To Station and Sign Off marked not applicable. Day 4 reverses those event fields. | Overnight total changed from 600 to 616 minutes. Row IDs preserved. | Pass    |
| D4-05 | REST and IPC. Fresh register.                              | Add `train(3,"22:00","06:00",5)`. Repeat PATCH with the same arrival, then list twice.                                               | Duty 180 + 1,440 + 420 minutes, closing 2,040. Day 4 projects In Route with train 00042. Exactly three stable row IDs.                                                                                            | 180 + 1,440 + 420 = 2,040 minutes. Stable IDs and train number.     | Pass    |
| D4-06 | OT Duty Register and Print Preview. D4-04 and D4-05 saved. | Open both records and compare generated rows and station/time cells with D4-04/05 JSON.                                              | Generated dated rows can load through the existing row array. Event-specific timing and dash markers require binding to `journeyProjection`.                                                                      | Frontend overnight projections pending                              | Blocked |

## 3. Special duty testing

| ID    | Environment and precondition  | Synthetic input and steps                                                                                                                                                                                                                                                                                 | Expected result                                                                                         | Actual                                                                  | Status |
| ----- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------ |
| D4-07 | REST and IPC. Fresh register. | Add Maintenance Dec 1 with manual Sign On 09:00. Add TR Dec 2 and LAP Dec 3. Add In Route Dec 4 with `inRouteClassification:"full-transit-day"`. Add Other Dec 5 with description Synthetic and signing 09:00–13:15. Use `dutyType` values `MAINTENANCE`, `TR`, `LAP`, `IN_ROUTE` and `OTHER`. List rows. | Maintenance signs off 17:00. Daily minutes 480, 0, 0, 1,440 and 255. Closing total 2,175.               | All special duties matched. Closing total 2,175 minutes.                | Pass   |
| D4-08 | REST and IPC. Fresh register. | Create In Route Dec 1 with classification partial-day and manual signing 07:00–11:00. Repeat in a second register with classification unknown.                                                                                                                                                            | Partial day contributes 240 minutes. Unknown classification with signing returns an ambiguity conflict. | Partial day 240 minutes. Unknown classification rejected with HTTP 409. | Pass   |

## 4. Manual overrides and Progressive Hours testing

| ID    | Environment and precondition                | Synthetic input and steps                                                                                                                                                                                                                                        | Expected result                                                                                                                                             | Actual                                                                | Status |
| ----- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------ |
| D4-09 | REST and IPC. Fresh register.               | Create `train(1,"08:00","10:00")` and `train(2,"08:00","10:00")`. PATCH the first with `manualSignOnAt:at(1,"06:30")` and `rows:{update:[{id:first.rows[0].id,manualDutyMinutes:0,progressiveOverrideMinutes:30}]}`. Then clear the same three fields with null. | Default Sign On stays 07:00. Effective Sign On becomes 06:30. Effective duty is zero and the next row closes at 270. Clearing restores 480 closing minutes. | Closing totals 480 → 270 → 480. Overrides and IDs preserved.          | Pass   |
| D4-10 | REST and IPC. Fresh register per transport. | Add the eight entries in the nine-row fixture below in order. List and compare each row.                                                                                                                                                                         | Daily and progressive columns match the fixture, closing at 63:32 (3,812 minutes).                                                                          | Eight entries, nine rows, 3,812 minutes. Correct Late Memo placement. | Pass   |

### Nine-row fixture

All dates are in December 2026. Use these inputs in order.

| Date | Entry input                                              | Daily minutes | Progressive minutes |
| ---- | -------------------------------------------------------- | ------------- | ------------------- |
| 01   | Maintenance, manual Sign On 09:00                        | 480           | 480                 |
| 02   | `train(2,"08:00","10:00")`                               | 240           | 720                 |
| 03   | `train(3,"08:00","18:47")`                               | 767           | 1,487               |
| 04   | TR                                                       | 0             | 1,487               |
| 05   | LAP                                                      | 0             | 1,487               |
| 06   | `train(6,"22:00","06:00",7,"06:30")`                     | 180           | 1,667               |
| 07   | Generated arrival row from Dec 6                         | 450           | 2,117               |
| 08   | In Route, full-transit-day                               | 1,440         | 3,557               |
| 09   | Other, description Synthetic, manual signing 09:00–13:15 | 255           | 3,812               |

## 5. Rest and Late Memo testing

| ID    | Environment and precondition            | Synthetic input and steps                                                                                                                                  | Expected result                                                                                                                                                                     | Actual                                                | Status |
| ----- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------ |
| D4-11 | REST and IPC. D4-04 after arrival edit. | PATCH arrival row by ID with `homeStationRestMinutes:0, nightInBed:false, periodicRestNote:"Synthetic rest"`. Then PATCH actual arrival to 06:15 and list. | Rest retains zero, false and the note. The memo was only on the Dec 4 actual arrival row and clears at 15 minutes. Column 9 changes with the timing policy, with no rest deduction. | Manual rest preserved. Closing total 616 → 616 → 600. | Pass   |

## 6. Editing, deletion and recalculation testing

| ID    | Environment and precondition  | Synthetic input and steps                                                                                                                                                      | Expected result                                                                                                                    | Actual                                                      | Status |
| ----- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------ |
| D4-12 | REST and IPC. Fresh register. | Add `train(1,"08:00","10:00")` and `train(1,"16:00","18:00")`. PATCH first row checkpoint to 0. Move it to the second row's order by PATCH. List, then delete the first entry. | Two independent same-date duties. Closing value changes 480 → 240 → 0 → 240. IDs and overrides remain associated through the swap. | Closing totals 480 → 240 → 0 → 240. Row identity preserved. | Pass   |

## 7. Conflict and incomplete draft testing

| ID    | Environment and precondition                             | Synthetic input and steps                                                                                                                                    | Expected result                                                                                                                                              | Actual                                                                               | Status  |
| ----- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------- |
| D4-13 | REST and IPC. Fresh register.                            | Add train Dec 1 with only actual departure 08:00 and supplied row `{dutyDate:date(1)}`. List, then PATCH actual arrival to 10:00.                            | Draft duty and closing minutes null. Same row ID on completion, duty 240, memo unknown while scheduled arrival is absent.                                    | Unknown draft completed to 240 minutes. Same row ID and unknown Late Memo preserved. | Pass    |
| D4-14 | REST and IPC. Fresh register.                            | Add `train(1,"08:00","10:00")`; try it again, then try `train(1,"09:00","11:00")` and `train(14,"22:00","06:00",15)`. List after failures.                   | Duplicate, overlap and out-of-period issues. First entry remains the only entry.                                                                             | Three conflicts rejected with HTTP 409. Original entry preserved.                    | Pass    |
| D4-15 | REST and IPC. D4-05 completed.                           | Set generated day 4 `nightInBed:false`; try shortening both arrival times to Dec 3 at 22:30. List, clear the rest value with null, and retry the shortening. | First edit conflicts and keeps all IDs and the false rest value. Following explicit resolution, the now-obsolete blank fragments can be retired.             | Manual data protected. Explicit clearing allowed shortening to 150 minutes.          | Pass    |
| D4-16 | Existing frontend. D4-08 and D4-14 executed through API. | Compare classification controls and attempt a conflicting edit in the UI.                                                                                    | An explicit In Route classification control and structured conflict details require Day 5 bindings. Use the REST or IPC checks for current backend behavior. | Frontend classification and conflict handling pending                                | Blocked |

## 8. Windows USB portability and offline testing

| ID    | Environment and precondition                                         | Synthetic input and steps                                                                                                                                                                                                                                                         | Expected result                                                                                                                                                                                                                                                                             | Actual                                            | Status |
| ----- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------ |
| D4-17 | Physical Windows x64, standard user, fresh writable USB test folder. | Copy the entire verified `win-unpacked` folder to a new folder on USB. Disconnect internet where permitted, launch the USB copy of `OT-TA.exe` and open all six OT screens. Create Synthetic Day 4, period start 01/12/2026, and a TR duty on 04/12/2026. Inspect the USB folder. | Launch succeeds offline without install, developer runtime or admin right. The app writes `data\ot-ta.db` and its application runtime under `.runtime` within that USB folder. OS traces are outside application control. If policy blocks launch, record Blocked and follow office policy. | Owner-reported physical Windows USB testing 16/16 | Pass   |

Build from the source repository using `npm run package:win:dir -- --config.directories.output=packaging-output/day-4-step-4.12`. Verify with `node scripts/packaging/verify.mjs packaging-output/day-4-step-4.12/win-unpacked`. The verified folder is `packaging-output/day-4-step-4.12/win-unpacked`. It is 376,441,507 bytes. Windows x64 executable `OT-TA.exe` SHA-256 is `7d853d12732b0930e94e58a8f07f7c4f67ffec1d75755f045b3cf3353a97c7e2`. The executable is unsigned. Use only a new USB folder with space for the full package and test data. A Windows policy block is a test result.

## 9. Application restart and persistence testing

| ID    | Environment and precondition                                                                  | Synthetic input and steps                                                                                                                                                                                                                                                                                                       | Expected result                                                                                                                                                                                                                           | Actual                                                                               | Status |
| ----- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------ |
| D4-18 | Native development and macOS Electron following D4-10, then physical Windows following D4-17. | Note register ID and representative row IDs. Quit the application or stop the native server. On Windows, safely eject and reconnect the USB after quitting. Relaunch from the same folder, using the new drive letter if Windows assigns one. Reopen the synthetic register. On development paths, use `list(r)` after restart. | Same stored entries and IDs, 3,812 closing minutes for the nine-row fixture and saved TR on Windows. Data remains in the original test folder. No drive-letter change or administrator permission is needed to perform the baseline test. | Native nine-row persistence verified. Electron 9/9 and owner-reported Windows 15/15. | Pass   |

## Testing issues resolved during acceptance

- The isolated server was recovered before testing resumed. This was a test environment issue.
- The D4-12 reorder request uses the duty entry ID in the URL, the first physical row ID in rows.update and the second physical row’s current order as the target. A corrected test request verified the swap.

```js
await edit(first, {
  rows: { update: [{ id: first.rows[0].id, order: second.rows[0].order }] },
});
```

## Day 5 follow-up acceptance

The owner approved final manual acceptance of D4-03, D4-06 and D4-16 in Step 5.16. The original Day 4 results above record the status at the time of testing. See the [Day 5 checklist](../integration/day-5-manual-testing-checklist.md) for local evidence and owner-confirmed Windows results.
