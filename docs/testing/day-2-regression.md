# Day 2 regression verification

## Test inventory and coverage matrix

The baseline was 183 discoverable tests across 10 files. This step adds two focused cases and keeps every baseline case.

| Suite                            | Test file                                             | Baseline |   Final | Regression coverage                                                                                                                                |
| -------------------------------- | ----------------------------------------------------- | -------: | ------: | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database infrastructure          | `backend/tests/database/database.test.ts`             |       14 |      15 | Initialization, migration ledger and checksum, idempotency, constraints, foreign keys, rollback, busy handling, persistence, and storage isolation |
| Fastify health and configuration | `backend/tests/app.test.ts`                           |       12 |      12 | Health response, generic errors, environment validation, and injection without listeners                                                           |
| OT Register                      | `backend/tests/modules/ot/register/register.test.ts`  |       40 |      40 | CRUD, 14-day periods, calendar boundaries, drafts, identifiers, pagination, overlap, protection, cascades, and persistence                         |
| Duty Entry                       | `backend/tests/modules/ot/duty-entry/duty.test.ts`    |       42 |      42 | Six types, civil times, overnight and multi-day records, same-day duties, row edits and association, overrides, rest, rollback, and deletion       |
| Train                            | `backend/tests/modules/train/train/train.test.ts`     |       22 |      22 | CRUD, identity, search, pagination, literal wildcards, station references, historical snapshots, errors, and persistence                           |
| Station                          | `backend/tests/modules/train/station/station.test.ts` |       12 |      12 | CRUD, normalization, Unicode, search, pagination, duplicates, and optional cached train references                                                 |
| Desktop infrastructure           | `backend/tests/electron/desktop.test.ts`              |       10 |      10 | Health IPC validation, portable paths, different drive letters, read-only and unsafe storage, and protocol path restrictions                       |
| Business IPC                     | `backend/tests/electron/business-ipc.test.ts`         |       15 |      15 | Channel allowlist, sender and frame guards, schemas, sanitized errors, CRUD, and isolated database lifecycle                                       |
| Frontend health transport        | `frontend/src/services/api.test.ts`                   |       12 |      12 | Browser and desktop health selection, validation, retry-related error behavior, and missing bridge                                                 |
| Frontend business transport      | `frontend/src/services/business-transport.test.ts`    |        4 |       4 | REST and IPC selection, response and error normalization, and fail-closed desktop behavior                                                         |
| Integrated REST/IPC parity       | `backend/tests/integration/rest-ipc.test.ts`          |        0 |       1 | Cross-feature workflow on separate disposable databases, equivalent results and errors, rollback, persistence, and cascades                        |
| **Total**                        |                                                       |  **183** | **185** | **11 test files**                                                                                                                                  |

## Gaps identified and corrections

Individual REST and IPC tests covered each feature, but had no single cross-feature workflow asserting that both transports produce equivalent persisted data and domain errors. The regression now creates stations, a train, and a cross-year register. It adds same-day duties and multiple calendar rows, edits manual signing times, duty minutes, progression and rest, then verifies period protection and rollback. It also verifies that lookup renames and deletions preserve duty snapshots, reopens both databases, checks populated-register deletion confirmation and cascading rows, and confirms an unrelated register survives. Generated IDs and audit timestamps are compared only within their own test contexts.

Migration tests already covered newer and unknown histories. A separate case now verifies that a recognized version with an altered checksum is rejected by both migration and health verification while existing data survives. The failure is induced only in memory.

The only configuration change for runtime verification is the explicit Docker context entry for the new integration test. No application defect required a production-code, dependency, API, security-policy, business-rule, or migration change.

## Automated results

- Native and Docker suites passed **185 of 185** tests each. The focused database command passed **15 of 15**.
- TypeScript, ESLint, Prettier, the browser and desktop builds, and the security checks passed. The nested regression report was also checked directly with Prettier.
- The real macOS command `npm run dev:desktop -- --otta-smoke` ran from an isolated source copy. It passed all 20 business IPC operations, health retry, renderer isolation, in-memory SQLite 3.54.1, and business database reopening and snapshot preservation. The test verified no desktop TCP listener and cleaned up its business database. The logged first health rejection is intentionally induced by the retry check.
- An isolated native launch passed direct Fastify health, Vite proxy health, renderer serving, and loopback binding. Integration suites passed the existing register, duty, train, and station REST contracts.
- Unit and integration IPC tests use handler dispatch without Electron. The macOS smoke separately verifies the real renderer-to-preload-to-main path. BrowserWindow configuration supplies sandboxing and context isolation with Node integration disabled; the smoke checks that the renderer cannot access Node globals or a generic IPC method.

## Database preservation

Read-only before-and-after fingerprints cover the file bytes, every application table, and the SQLite schema for both native and desktop development databases. Migration 1 is fingerprinted separately. Native synthetic register 1 is present and register 2 is absent. No record contents are printed. Disposable tests and smoke runs use isolated storage.

## Windows package and owner acceptance

The owner reported **88 Postman, 7 macOS desktop, and 8 Windows USB scenarios passed**, for **103 manual scenarios with zero failures**. Owner Windows checks included USB persistence and a different drive letter.

The Step 2.7 Windows x64 package passed static regression inspection against freshly rebuilt application inputs. The verifier compared the packaged main process, preload, IPC modules, services, repositories, validation schemas, and migration with the compiled inputs and enforced the file allowlist. The executable still requests `asInvoker` and remains unsigned. The package excludes private databases, private configuration and test fixtures. Its SHA-256 is `3a23664fee1b8d5008e44b07a343004f756c1a4ac586beee0cd808e1ae86fdd9`. Static verification ran on macOS. Physical Windows execution is the owner's prior Step 2.7 verification.

The same executable package applies to this test-only step. Repeat Windows acceptance when a future step changes executable application inputs.

## Security and remaining scope

Gitleaks and the tracked-path checks passed. Both Git hooks remained active. Private configuration, SQLite and sidecars, private records, printed output, and packaging outputs remained excluded. `npm audit --omit=dev` reported zero findings. The full audit reported the existing six moderate development-tool findings linked to [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249). No new findings were reported.

Keep the parity workflow and checksum test in the native and Docker regression suites. Pending business calculations and feature screens remain outside this verification. Step 2.9 requires owner approval.
