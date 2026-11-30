# Day 2 manual acceptance

The project owner accepted the Day 2 REST APIs and desktop workflows in scope. All **103 of 103** owner-reported scenarios passed, with **zero failed, blocked, or pending**. Step 2.9 reviewed the existing evidence and did not repeat the manual tests.

## Owner-reported manual results

| Test category                   |   Total |  Passed | Failed |
| ------------------------------- | ------: | ------: | -----: |
| OT Register Postman tests       |      23 |      23 |      0 |
| Duty Entry Part A Postman tests |      36 |      36 |      0 |
| Duty Entry Part B Postman tests |      19 |      19 |      0 |
| Train and Station Postman tests |      10 |      10 |      0 |
| macOS desktop tests             |       7 |       7 |      0 |
| Windows USB desktop tests       |       8 |       8 |      0 |
| **Total**                       | **103** | **103** |  **0** |

### REST API acceptance

The owner passed all 88 Postman scenarios across [OT register CRUD](../ot-register-api.md), [duty entry and its calendar-day rows](../ot-duty-api.md), and offline [train](../train-api.md) and [station](../station-api.md) lookup management. The REST scope follows these documented contracts. Day 2 regression work changed test coverage and Docker test context, while preserving the accepted API contracts and executable inputs.

### macOS desktop acceptance

The owner verified Electron startup, health IPC, offline operation, SQLite initialization and persistence after reopening. The desktop ran without a separate Fastify HTTP server. Repeated desktop smoke runs passed, covering all 20 [business IPC operations](../electron-ipc.md) as well as the existing health IPC.

### Windows USB and portable storage acceptance

The owner started the Windows x64 application from the complete unpacked folder on a pen drive, offline and as a standard user without installation or administrator privileges. Health and repeated IPC smoke testing passed. SQLite initialized on the pen drive and preserved its data after closing and reopening the application. The owner also verified operation after safely removing and reconnecting the drive and after Windows assigned a different drive letter. The [database guide](../database.md) and [architecture guide](../architecture.md) describe the storage and transport boundaries.

## Automated regression and static package evidence

The [Step 2.8 regression report](day-2-regression.md) records 185/185 native tests, 185/185 Docker tests, 15/15 database tests, and 20/20 business IPC operations through real macOS Electron. REST/IPC consistency, historical snapshot protection, migration integrity, transaction rollback, and development database preservation passed. The production dependency audit reported zero vulnerabilities. The full audit reported six existing moderate development-tool findings.

Step 2.9 reran the static package verifier against the existing compiled inputs and reproduced the Windows x64 executable SHA-256 recorded in Step 2.8. The verifier checks the packaged application and its allowlist. Physical Windows execution and manual Postman testing are owner-reported evidence. The tested artifact is the unpacked x64 application folder, and its executable remains unsigned.

## Known limitations and outstanding requirements

Day 2 covers the documented API and desktop foundation. Full release acceptance is pending, along with:

- Production frontend screens.
- Automatic duty calculation, confirmation of the delayed-departure tolerance, automatic signing-time calculations, and automatic Late Memo generation.
- Automatic calendar-day journey splitting, cross-register journey allocation, and progressive-hours recalculation.
- The final overtime eligibility formula.
- Authorized external train information integration.
- Printing and PDF generation.
- TA functionality.
- The six moderate development-tool dependency findings.

## Retest conditions and readiness

Repeat physical Windows acceptance whenever executable application inputs change. Include offline standard-user startup from USB, database initialization and reopening, reconnection under a different drive letter, health, and business IPC. Recheck the affected REST and IPC contracts when behavior, schemas, error responses, or storage semantics change. Include the outstanding features in final release acceptance when implemented.

Day 2 manual acceptance is complete within the recorded scope. This documentation-only review requires no additional manual testing.
