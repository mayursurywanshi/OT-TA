# Day 4 development plan

Day 3 completed and synchronized to the private OT-TA GitHub repository at `51f954c1855d9ad2d01ef5823861ece5ce0d2af3`. The verified push updated only `main`. Day 3 owner-reported manual acceptance was **241/241**, cumulative **344/344**. Existing development audit findings and the renderer chunk-size warning remain deferred.

These 14 milestones are proposed. The owner accepted Step 4.1 and authorized Step 4.2. The civil-time module and its focused tests are complete. The owner accepted Step 4.2 at 308/308 automated tests and approved the Step 4.3 departure, arrival, delay and Late Memo rules. Milestones that depend on unresolved rules remain gated on the relevant owner decision.

| Step | Milestone                                             | Exit evidence                                                                                                                                                                         |
| ---- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1  | Calculation architecture and rule analysis            | Current fields inventoried, approved rules cited, open questions and expected examples ready for review                                                                               |
| 4.2  | Civil arithmetic and calculation contracts            | Pure integer-minute utilities, explicit null and RangeError behavior, leap-year and rollover tests, no host timezone dependency                                                       |
| 4.3  | Recorded journey timings and delays                   | Confirmed departure and arrival rules, negative and exact-threshold fixtures                                                                                                          |
| 4.4  | Signing defaults and manual precedence                | Independent manual endpoints, defaults, incomplete and backwards effective interval checks                                                                                            |
| 4.5  | Total Duty Hours                                      | Calculate Column 9 using effective signing endpoints. Preserve null, zero and long duty durations. Keep Column 8 unchanged                                                            |
| 4.6  | Overnight and multi-day duty allocation               | Split Column 9 at midnight, preserve 1,440-minute full intervening days and implement the approved overnight row layout and no-duplication rules at the appropriate integration layer |
| 4.7  | Special duty types and rest                           | Include Maintenance-specific signing, TR, LAP, In Route and Other under approved rules. Preserve manual rest and Late Memo semantics                                                  |
| 4.8  | Progressive totals and explicit resets                | Confirmed opening and partial-balance behavior, stable same-date order and explicit zero checkpoints                                                                                  |
| 4.9  | Manual rest and Late Memo allocation                  | Preserve rest by exact physical identity. Apply or clear the Column 8 marker without affecting separate numeric values or hours                                                       |
| 4.10 | Pure register calculation engine and manual overrides | Compose all six duty types, guard conflicted contributions, preserve Column 8 and manual inputs, and return a conditional persistence plan                                            |
| 4.11 | Service, repository and contract integration          | Transactional service and SQLite integration, additive migration, REST and IPC parity, stable rows and retained manual values                                                         |
| 4.12 | Automated and physical acceptance                     | Synthetic unit and integration regressions, offline desktop tests, rebuild and targeted Windows USB verification                                                                      |
| 4.13 | Security and code quality                             | Quality, audit, packaging, privacy and owner-data preservation gates, exact candidate inventory                                                                                       |
| 4.14 | Secure Git commit and push                            | Separate owner approvals for staging, local commit and push. Verify fingerprints, hooks and private remote synchronization                                                            |

The [architecture](architecture.md) defines module boundaries and transactional ownership. The [business rules](business-rules.md) identify every gating clarification. Final OT eligibility remains outside implementation until the owner confirms its formula. Printing, payment and Phase 2 travelling allowance stay outside this plan.

## Step 4.2 owner clarification

The owner confirmed continuous Column 10 Progressive Hours from effective Column 9 Duty Hours in physical row order. Duty values of 08:00, 04:00 and 12:47 produce progressive values of 08:00, 12:00 and 24:47. Later rows keep accumulating without 24-hour wrapping. Manual checkpoints, explicit zero resets and unknown-value handling remain part of the rule. The [business-rule matrix](business-rules.md) records all approvals supported by the project record. Neither progressive calculation nor another railway policy was implemented in Step 4.2.

Step 4.2 verification passed **308/308** native and Docker checks, including 19 new civil-time cases, and **15/15** database regressions. Timezone subprocess checks passed in UTC, Asia/Kolkata and America/New_York. The owner accepted Step 4.2 and supplied the Step 4.3 timing policy.

## Step 4.3 journey timing

The pure engine records actual departure without tolerance, applies the inclusive 15-minute arrival tolerance and records signed delays. It preserves unknown Late Memo when either arrival timing is missing and dates a required memo by actual arrival. Backwards source and recorded intervals return typed failures. The owner accepted Step 4.3 with 335/335 tests and authorized Step 4.4 train signing.

Step 4.3 verification passed **335/335** tests in native and Docker runs and **15/15** database regressions. The 27 new journey timing cases cover threshold, missing-value, civil boundary, invalid interval and timezone behavior. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.4 train signing

Train signing now calculates and retains defaults separately from manual overrides and effective endpoints. Missing and cleared inputs remain null where appropriate. Invalid timestamps, calendar overflow and backwards effective pairs return typed failures. The 15-minute arrival case signs off at 13:00, while the 16-minute case signs off at 13:16. Maintenance-specific signing remains scheduled for Step 4.7. The owner accepted Step 4.4 at 361/361 and authorized total Column 9 duty duration for Step 4.5.

Step 4.4 verification passed **361/361** tests in native and Docker runs, including 26 new signing cases, and **15/15** database regressions. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.5 total duty duration

Column 9 now has a pure total-minute calculation from effective sign-on to sign-off. The example from 21:00 to next-day 07:00 is 600 minutes. The approved 03:00 and 07:00 daily split, subsequent progressive values and frontend layout are documented for Step 4.6 and later integration. The owner accepted Step 4.5 at 384/384 and authorized daily allocation and row preparation in Step 4.6.

Step 4.5 verification passed **384/384** in native and Docker runs, including all 23 new duty-duration cases, and **15/15** database regressions. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.6 overnight and multi-day allocation

The pure allocator conserves the journey total across midnight and returns out-of-period fragments separately. It prepares station and timing cells by event date with explicit dash, unknown and unresolved markers. It keeps existing manual corrections and reports ambiguous mappings and possible overlaps before any future persistence. Progressive, special duty and frontend changes remain deferred.

Native and Docker each passed **404/404**, including 20 new allocation cases. Database regressions passed **15/15**. TypeScript, ESLint, Prettier and security checks passed. The owner accepted Step 4.6 at 404/404 and authorized Step 4.7.

## Step 4.7 special duty calculations

Maintenance keeps its eight-hour base and splits the underlying calculated interval at midnight. TR and LAP contribute zero. In Route uses explicit full or partial classification and withholds possible duplicate totals. Other retains its description and uses manual signing. Manual total differences, discrepancies and out-of-period fragments remain available for review. The owner accepted Step 4.7 at 422/422 and authorized Step 4.8 progressive accumulation.

Step 4.7 native and Docker verification each passed **422/422**, including all 18 new special-duty cases. Database regression passed **15/15**. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.8 Progressive Hours

The pure fold accumulates effective Column 9 minutes in physical row order, preserving unknowns, manual checkpoint semantics and totals above 24 hours. The nine-row owner fixture closes at 72:02. Incomplete duty is represented as unknown. Conflicted contributions require review rather than being added. The owner accepted Step 4.8 at 435/435 and authorized Step 4.9 for rest fields and Late Memo.

Step 4.8 verification passed **435/435** native and Docker tests, including 13 progressive cases, and **15/15** database regressions. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.9 rest fields and Late Memo

Manual rest remains editable and is attached only to a matching physical row. Late Memo uses the existing journey timing decision and reports unresolved target rows. The composition fixture yields duty 03:00 and 07:30, closing progressive 10:30, and Late Memo on the arrival date only. Cross-register destination and persistence decisions remain open. The owner accepted Step 4.9 at 464/464 and authorized Step 4.10 pure register orchestration.

Step 4.9 verification passed **464/464** in both native and Docker runs, including 29 new rest and Late Memo cases, and **15/15** database regressions. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.10 pure register engine

The complete composition fixture produced all nine expected duty and progressive values, including Late Memo only on the overnight arrival row. The engine reports actionable issues and withholds the persistence plan for unresolved registers. The owner later approved Step 4.11, including the additive migration and transaction design. Cross-register routing stays deferred.

Step 4.10 verification passed **476/476** native and Docker tests, including 12 register engine cases, and **15/15** database regressions. TypeScript, ESLint, Prettier and security checks passed.

## Step 4.11 backend and database integration

The owner accepted Step 4.10 at **476/476 automated tests** and authorized backend integration. Migration 2 preserves legacy records. The shared REST and IPC service calculates within the source transaction. Focused integration fixtures cover the 63:32 register, manual corrections, generated row IDs, conflict rollback, legacy migration and REST/IPC parity. See the [integration architecture](architecture.md) and [approved decisions](business-rules.md).

Native and Docker each passed **487/487**, retaining all 476 existing cases and adding 11 integration cases. The focused database suite passed **15/15**. The isolated macOS Electron smoke passed all **20** business IPC operations, including calculation, database reopen and renderer isolation. TypeScript, ESLint, Prettier and Gitleaks passed. Both owner database files and migration 1 matched their pre-work fingerprints.

The owner approved Step 4.11 with **487/487** in both environments, **15/15** database regressions and **20/20** real Electron IPC operations.

## Step 4.12 automated and manual testing

Native and Docker each passed **491/491**, retaining all 487 baseline cases and adding four REST and IPC cases for the 63:32 register and the inclusive 15-minute versus 16-minute threshold. The focused database suite passed **15/15**. The isolated real macOS Electron run passed the original 20 operations and verified the complete 63:32 fixture through the preload before and after reopening SQLite. Chrome navigated to the OT Dashboard and all five OT destinations in native and Docker environments, then reopened the synthetic register and rendered both generated rows. Browser REST returned the expected 03:00 and 07:16 overnight durations. No calculation defect was found in these workflows.

The Day 5 renderer still needs to present row projections, effective and progressive hours, three-state Late Memo, classification controls and structured issues. The Windows x64 portable folder passed package-content and architecture verification. The [18-case manual checklist](day-4-manual-testing-checklist.md) records the exact build, isolated startup and test steps. The owner approved Step 4.12 with 15 passed, zero failed and three blocked. All executable manual cases passed. Physical Windows USB testing was owner-reported at 16/16, and Windows persistence was owner-reported at 15/15. D4-03, D4-06 and D4-16 are deferred to Day 5.

## Step 4.13 security and code quality

The final review repeated 491/491 native and Docker cases, 15/15 database regressions and 20 real Electron IPC operations. The tested Windows package retained its approved executable checksum. Owner database fingerprints remained unchanged during this review. The production npm audit was clear. Six moderate development tooling entries and the existing renderer bundle warning remain deferred. The [security review](../security/day-4-security-review.md) records the findings and verification. The owner approved Step 4.13 with 491/491 native and Docker tests each, 15/15 database regressions, 20/20 real Electron IPC operations, 15/15 executable manual cases, zero critical or high findings and zero production npm vulnerabilities. Step 4.14.1 prepares the inventory. Staging requires separate approval.

## Final Day 4 owner acceptance

The owner approved Day 4 closure after Step 4.14.5 verified private GitHub synchronization at 544e10fae629078f8611c88e9a040df992731b9e. Native and Docker each passed 491/491. Manual acceptance recorded 15 passed, zero failed and three Day 5 blocks. D4-03, D4-06 and D4-16 carry forward to the [Day 5 integration plan](../integration/day-5-development-plan.md). Exact print-format acceptance remains pending.

## Day 5 follow-up acceptance

The owner approved final manual acceptance of D4-03, D4-06 and D4-16 in Step 5.16. The original Day 4 results above record the status at the time of testing. See the [Day 5 checklist](../integration/day-5-manual-testing-checklist.md) for local evidence and owner-confirmed Windows results.
