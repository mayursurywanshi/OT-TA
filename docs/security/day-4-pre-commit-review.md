# Day 4 secure Git pre-commit review

Step 4.13 is owner-approved. Native and Docker each passed 491/491. Database regressions passed 15/15, real Electron IPC passed 20/20 and executable manual acceptance passed 15/15. The review found zero critical or high findings and zero production npm vulnerabilities. The six moderate development-tool findings, renderer size warning and Day 5 dependencies remain documented in the [Day 4 security review](day-4-security-review.md).

## Read-only database investigation

The read-only migration ledgers confirmed migration 2 activity consistent with the fingerprint discrepancy. The available evidence does not establish the initiating command or whether migration explains every changed byte. Both owner databases matched their starting fingerprints at the end of the investigation. The investigation queried only migration ledger metadata.

The owner approved the exact 52-file candidate inventory and this documentation privacy correction before staging.

## Git baseline and integrity

Branch main, local HEAD and locally known origin/main are at 51f954c1855d9ad2d01ef5823861ece5ce0d2af3. Fetch and push both resolve to the credential-free OT-TA GitHub HTTPS URL. The index was empty during pre-staging verification. The retained Step 4.13 candidate snapshot matches current runtime, test and configuration candidates byte for byte. Changes since that snapshot are limited to acceptance and pre-commit documentation.

Migration 1 matches SHA-256 77ce6c9e8e81f39b0be307122004dbe04e43c5454c94639db3734caf17b0ed4c. The tested Windows executable matches SHA-256 7d853d12732b0930e94e58a8f07f7c4f67ffec1d75755f045b3cf3353a97c7e2. Repository-local core.hooksPath resolves to .githooks and both hooks are executable. Gitleaks passed against the complete candidate content, including untracked files. Git whitespace validation passed.

Git and Docker exclusions cover private records, local environment files, owner databases and sidecars, runtime data, logs and packaging output. The owner database, runtime and packaging paths are outside the Git index. The excluded count below applies to Git-visible changed paths considered for this commit. Existing ignored runtime and package files are outside the candidate set.

Proposed commit message:

```text
feat(ot-ta): implement OT calculation engine and transactional persistence
```

## Exact proposed inventory

**29 added, 23 modified, 0 deleted and 0 excluded Git-visible changes.**

| Path                                                                  | Status   | Classification                              |
| --------------------------------------------------------------------- | -------- | ------------------------------------------- |
| `backend/src/app.ts`                                                  | Modified | Approved Day 4 source code                  |
| `backend/src/database/migrations.ts`                                  | Modified | Approved Day 4 source code                  |
| `backend/src/electron/ipc/common/handler.ts`                          | Modified | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/calculate-register.ts`            | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/civil-time.ts`                    | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/daily-allocation.ts`              | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/duty-duration.ts`                 | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/journey-timings.ts`               | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/late-memo.ts`                     | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/progressive.ts`                   | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/rest-fields.ts`                   | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/signing.ts`                       | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/calculation/special-duty.ts`                  | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/common/ot.errors.ts`                          | Modified | Approved Day 4 source code                  |
| `backend/src/modules/ot/duty-entry/duty.calculation.ts`               | Added    | Approved Day 4 source code                  |
| `backend/src/modules/ot/duty-entry/duty.repository.ts`                | Modified | Approved Day 4 source code                  |
| `backend/src/modules/ot/duty-entry/duty.service.ts`                   | Modified | Approved Day 4 source code                  |
| `backend/src/modules/ot/register/register.service.ts`                 | Modified | Approved Day 4 source code                  |
| `shared/types/ipc/result.ts`                                          | Modified | Approved Day 4 source code                  |
| `shared/types/ot/duty-entry.ts`                                       | Modified | Approved Day 4 source code                  |
| `shared/validations/ot/duty-entry.ts`                                 | Modified | Approved Day 4 source code                  |
| `backend/src/database/migrations/002-duty-calculation.ts`             | Added    | Approved additive database migration        |
| `backend/src/electron/ipc/business-smoke.ts`                          | Modified | Approved automated tests                    |
| `backend/src/modules/ot/calculation/calculate-register.test.ts`       | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/civil-time.test.ts`               | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/daily-allocation.test.ts`         | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/duty-duration.test.ts`            | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/journey-timings.test.ts`          | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/late-memo.test.ts`                | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/progressive.test.ts`              | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/rest-fields.test.ts`              | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/signing.test.ts`                  | Added    | Approved automated tests                    |
| `backend/src/modules/ot/calculation/special-duty.test.ts`             | Added    | Approved automated tests                    |
| `backend/tests/database/database.test.ts`                             | Modified | Approved automated tests                    |
| `backend/tests/electron/business-ipc.test.ts`                         | Modified | Approved automated tests                    |
| `backend/tests/modules/ot/duty-entry/calculation-integration.test.ts` | Added    | Approved automated tests                    |
| `backend/tests/modules/ot/duty-entry/duty.test.ts`                    | Modified | Approved automated tests                    |
| `docs/calculation-engine/architecture.md`                             | Added    | Approved documentation                      |
| `docs/calculation-engine/business-rules.md`                           | Added    | Approved documentation                      |
| `docs/calculation-engine/day-4-development-plan.md`                   | Added    | Approved documentation                      |
| `docs/calculation-engine/day-4-manual-testing-checklist.md`           | Added    | Approved documentation                      |
| `docs/database.md`                                                    | Modified | Approved documentation                      |
| `docs/electron-ipc.md`                                                | Modified | Approved documentation                      |
| `docs/frontend/day-3-development-plan.md`                             | Modified | Approved documentation                      |
| `docs/ot-duty-api.md`                                                 | Modified | Approved documentation                      |
| `docs/ot-register-api.md`                                             | Modified | Approved documentation                      |
| `docs/security/day-4-pre-commit-review.md`                            | Added    | Approved documentation                      |
| `docs/security/day-4-security-review.md`                              | Added    | Approved documentation                      |
| `.dockerignore`                                                       | Modified | Required configuration or packaging changes |
| `electron-builder.yml`                                                | Modified | Required configuration or packaging changes |
| `scripts/packaging/verify.mjs`                                        | Modified | Required configuration or packaging changes |
| `vitest.config.ts`                                                    | Modified | Required configuration or packaging changes |

The inventory is ready for separate owner staging approval.
