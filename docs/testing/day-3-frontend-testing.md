# Day 3 frontend regression tests

Step 3.11 extends the 285-test native and Docker baseline. The [integration inventory](../frontend/frontend-integration.md) records which production screens use each adapter. Owner-reported manual acceptance through Step 3.10 is **304/304**.

## Gaps addressed

| Area                        | Baseline coverage                                                                     | Added verification                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REST and IPC adapters       | Request encoding, REST 204, domain errors, missing preload and rejected IPC           | Matching lookup outcomes through both adapters for success, domain rejection, malformed payload and error envelope, and interruption. IPC deletion validates null success and the confirmed register ID. Malformed IPC discriminators are rejected without HTTP fallback                      |
| Navigation                  | Static rendering and destination metadata, plus one-off runtime checks                | Back from New and Saved opened by the unselected Duty Register, returned ID after creation, page and filter restoration, preview return to Duty Register and Printed Documents, Home and Back dirty-draft confirmation                                                                        |
| Identity                    | Row-selection and payload unit tests, relationship helper checks                      | Actual renderer rerenders against synthetic persisted records. The suite exercises two same-date duties, a focused row update, a single-duty deletion, wrong register detail, wrong register or row relationship, and safe missing-preview handling                                           |
| Mutation safety             | Form serialization, validation, rendering, backend constraints                        | A controlled definitive rejection leaves the draft intact. A held double submit reaches the adapter once. A lost committed response offers read-only reconciliation and keeps the count of writes stable. Populated deletion requires its second confirmation and preserves unrelated records |
| Race handling               | One-off runtime checks                                                                | Held preview refresh and held station lookup finish behind newer selections. Controls use deterministic release gates instead of depending on relative server response times                                                                                                                  |
| Read-only and accessibility | Static checks for civil formatting, approval controls, print and document foundations | Keyboard-driven selectors, initial Cancel focus, disabled print controls after a successful read, empty and failed preview states. Existing date, time, duration, validation and disabled-document assertions remain in the baseline                                                          |

## Defect and correction

The IPC transport treated a truthy non-boolean `ok` field as success. A test using valid lookup data wrapped in `{ ok: "success" }` reproduced the problem. The transport now requires the IPC envelope discriminator to be exactly `true` or `false`, returning the existing generic unavailable result for malformed responses. REST, IPC and SQLite contracts remain unchanged.

## Running the suites

Run from the repository root with the existing dependencies:

```sh
npm test
npm run docker:test
npm run test:database
node scripts/testing/frontend-runtime.mjs
```

The runtime command requires an installed Chrome or Chromium binary. On macOS it defaults to the standard Google Chrome application path. Set `OTTA_TEST_CHROME` to the full executable path if needed. Pass `REST` or `IPC` to run only one mode. Each mode starts its own temporary Vite and Fastify processes and SQLite database, uses a fresh Chrome profile, then shuts down its own processes and removes its temporary files.

The REST mode uses the frontend's production REST adapter and loopback Vite proxy. The IPC-labelled mode runs the same browser renderer with a **synthetic preload bridge**. Its fixture requests go to isolated Fastify from the harness, while any HTTP call by the frontend adapter fails the test. This verifies renderer behavior at the IPC adapter boundary. The separate real macOS Electron smoke verifies the actual restricted bridge and all 20 business IPC operations. Run it from a disposable project copy using `npm run dev:desktop -- --otta-smoke`.

## Verification results

| Check                      | Result                                                                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native Vitest              | 289/289, including all 285 baseline tests                                                                                                                 |
| Docker Vitest              | 289/289                                                                                                                                                   |
| Chrome renderer regression | REST and synthetic IPC adapter modes both passed navigation, mutation, identity, read-only and controlled-fault workflows                                 |
| SQLite regression          | 15/15                                                                                                                                                     |
| Real macOS Electron smoke  | All 20 business IPC operations, renderer isolation, health retry and SQLite reopen passed                                                                 |
| Quality                    | TypeScript, ESLint, Prettier, web and desktop builds passed. The existing Vite renderer chunk-size warning remains                                        |
| Security and isolation     | Gitleaks checks passed. Both Git security hooks remain configured and executable. Owner database and migration fingerprints matched their starting values |

## Remaining coverage

The installed Vitest configuration has no coverage provider, so line and branch percentages are unavailable. The real Electron smoke covers the real bridge, SQLite reopen and read/write operations. Delayed and malformed response injection runs at the renderer adapter boundary. Physical Windows launch, offline USB persistence, keyboard and display scaling acceptance remain Step 3.12. Original Image 2 comparison remains pending.

## Step 3.11 owner approval

The owner approved proceeding from comprehensive automated frontend testing to physical Windows USB acceptance. See the [Step 3.12 checklist](day-3-windows-acceptance.md). Physical results are pending.
