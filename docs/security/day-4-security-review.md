# Day 4 security and code quality review

Step 4.12 is owner-approved. The owner recorded 15 passed, zero failed and three Day 5 UI blocks. The manual calculation checks used REST. Real Electron IPC evidence came from automation. Physical Windows USB results (16/16) and Windows persistence (15/15) were reported by the owner. The [manual checklist](../calculation-engine/day-4-manual-testing-checklist.md) records the isolated server recovery and corrected D4-12 test request.

## Findings by severity

| Severity            | Result                                                                                                                                                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical and high   | No findings in the reviewed Day 4 code, secret scans or npm audits.                                                                                                                                                                                              |
| Moderate            | Six development build-tool audit entries share the minimatch advisory. These entries remain deferred pending dependency approval.                                                                                                                                |
| Low and operational | The unsigned Windows executable remains subject to local execution policy. Register-wide synchronous calculation and pairwise overlap checking can increase latency for unusually large registers. The renderer still triggers its existing bundle-size warning. |

## Security boundaries

The repository SQL binds user values. Dynamic statements select tables and columns from fixed internal maps. REST and Electron use the same strict Zod request shapes and duty service. SQLite foreign keys bind rows to the register and entry, uniqueness guards physical identity and order, and transactions reject foreign row IDs and duplicate row mutations. Errors return stable codes and limited domain diagnostics. Unexpected persistence errors use generic responses. The REST development server binds to loopback and is intended for local use. Local REST access has no login.

The Electron renderer remains sandboxed and context-isolated with a narrow preload API and trusted main-frame validation. The desktop asset protocol allows only known local asset paths, checks physical paths and applies a policy with connect-src disabled. The calculation engine performs no filesystem or network operations. SQLite uses controlled application data paths with symlink and sidecar checks. Synthetic migration and persistence tests open only isolated databases.

Git hooks remain executable and are resolved through repository-local .githooks. Git and Docker exclude owner runtime data, secret environment files, private documents and generated application output. The Windows verifier checked the allowlisted runtime and ASAR contents, including migration 2 and the full calculation engine. Extracted application contents were scanned separately. The owner-tested unsigned Windows x64 executable retains its expected SHA-256 of 7d853d12732b0930e94e58a8f07f7c4f67ffec1d75755f045b3cf3353a97c7e2. Its build folder was preserved.

## Calculation and database integrity

Signs use independent manual overrides. Duty and progressive calculations distinguish null from explicit zero and apply checkpoints in physical date, order and ID order. Civil integer-minute arithmetic checks overflow and uses explicit calendar dates across midnight, month, year and leap-day boundaries. Confirmed plans preserve daily allocations and row associations and reject overlapping, duplicate and out-of-period contributions. The memo state distinguishes unknown from a confirmed absence. Safe incomplete drafts preserve source and manual fields while withholding unapproved derived writes.

The engine centralizes timing, allocation and progressive rules. The repository binds fields, enforces persistence and allocates IDs, while the service controls transaction and plan application. Migration 2 adds metadata and the ID sequence without changing legacy records or migration 1. Protected manual data must be explicitly resolved before generated rows can be retired. Regression tests cover repeated recalculation, stable row IDs, transaction rollback including sequence allocation, database reopen and read-only legacy and managed register retrieval. No runtime correction was required by this review.

Both owner database files matched their Step 4.13 starting hashes. Those starting hashes already differed from the Step 4.12 verification snapshot. The review did not inspect or change the owner records. Migration 1 matched its Step 4.12 hash.

## Dependency audit and verification

The production npm audit reported zero findings. The full audit reported six moderate build-tool entries through [the minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249). The affected build-tool copies are outside the application archive. npm's suggested Electron Builder 25.1.0 is a major downgrade from the pinned version. Dependency changes remain deferred. The npm audit covers the JavaScript dependency tree and is separate from assurance about the bundled Electron native runtime.

Native and Docker passed 491/491 each. The focused SQLite suite passed 15/15. Real macOS Electron passed all 20 business IPC operations and verified sandbox isolation, calculated values and database reopen. TypeScript, ESLint, Prettier and whitespace checks passed. Gitleaks passed for the complete candidate snapshot, local history and extracted Windows application.

The owner approved Step 4.13 with 491/491 native and Docker tests each, 15/15 database regressions, 20/20 real Electron IPC operations, 15/15 executable manual cases, zero critical or high findings and zero production npm vulnerabilities. Step 4.14.1 prepares the inventory. Staging requires separate approval.
