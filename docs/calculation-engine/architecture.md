# OT calculation engine architecture

Steps 4.1 through 4.9 are owner-accepted. Step 4.10 composes the pure modules into a complete register calculation. The [business-rule matrix](business-rules.md) records approved timing decisions and open policy questions. SQLite remains authoritative. Fastify and the restricted Electron preload call the same backend duty service. The renderer displays results in DD/MM/YYYY and 24-hour HH:MM. It sends civil dates and datetimes using the existing ISO-shaped formats.

## Current data model

| Scope                        | Existing SQLite fields                                                                                                                           | Shared representation                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Schedule and observed source | `scheduled_departure_at`, `scheduled_arrival_at`, `actual_departure_at`, `actual_arrival_at`                                                     | `JourneyTimings.scheduledDepartureAt`, `scheduledArrivalAt`, `actualDepartureAt`, `actualArrivalAt` |
| Recorded timing              | `recorded_departure_at`, `recorded_arrival_at`                                                                                                   | `JourneyTimings.recordedDepartureAt`, `recordedArrivalAt`                                           |
| Signing                      | `calculated_sign_on_at`, `calculated_sign_off_at`, `manual_sign_on_at`, `manual_sign_off_at`                                                     | Calculated `JourneyTimings` and independent `SigningOverrides`                                      |
| Delays                       | `departure_delay_minutes`, `arrival_delay_minutes`                                                                                               | Nullable signed integers on `JourneyTimings`                                                        |
| Physical daily rows          | `register_id`, `duty_entry_id`, `duty_date`, `row_order`, `running_minutes`, `calculated_duty_minutes`, `late_memo`                              | `CalendarDutyRow`, with nullable minutes and Boolean Late Memo                                      |
| Manual row values            | `manual_duty_minutes`, `progressive_override_minutes`                                                                                            | `DurationOverrides.dutyMinutes` and `progressiveMinutes`. Zero is a value                           |
| Rest                         | `out_station_rest_minutes`, `home_station_rest_minutes`, `periodic_rest_minutes`, `night_in_bed`, `periodic_rest_note`                           | `RestInformation`. Night in Bed supports true, false and null                                       |
| Register and journey context | Inclusive `period_from` through generated `period_to`, entry and row order, entry duty date, journey date and independent train/station snapshot | Register period, `DutyEntry`, `TrainDetails`                                                        |

There is no persisted effective signing field, computed progressive total, per-row timing snapshot, or link joining duties in different registers. Each row belongs to precisely one entry and its register. A given entry may have at most one row per date. Different duties may share a date. Scheduled, actual and manual signing pairs are currently validated independently. PATCH omission preserves values, and an explicit null clears a nullable field. See the [database guide](../database.md#relationships-and-field-reference), [REST contract](../ot-duty-api.md#row-inputs-and-mutation), and [IPC contract](../electron-ipc.md).

`duty.repository.ts` maps the existing fields and clears derived values on invalidation. `duty.service.ts` applies CRUD and row changes transactionally. Timing and row changes clear derived values, with TR/LAP zero retained. No calculator currently writes recorded timings or running minutes or derives progressive totals. The original migration already has the individual numeric fields needed for those core outputs.

## Proposed module structure

| Module under `backend/src/modules/ot/calculation/` | Responsibility                                                                                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `civil-time.ts`                                    | Strict Gregorian date validation and conversions to and from an integer civil-minute coordinate. Explicit overflow and invalid input results |
| `journey-timings.ts`                               | Recorded timings, signed delay and Late Memo decisions under confirmed policy                                                                |
| `signing.ts`                                       | Compute signing defaults and resolve each independent manual override                                                                        |
| `daily-allocation.ts`                              | Intersect intervals with civil days, produce per-day derived values and report out-of-period fragments                                       |
| `progressive.ts`                                   | Carry effective duty in stable register row order and apply approved override checkpoints                                                    |
| `calculate-register.ts`                            | Compose the pure functions and return derived entry and row fields, unresolved cases and the persistence plan inputs                         |

Use typed, immutable snapshots as inputs. The pure layer excludes SQL, REST, IPC, system time, locale, network calls and display formatting. Derive all arithmetic from whole minutes on the same civil timeline. Validate dates, keep delays signed, check that integer outputs are within safe bounds and reject backwards effective intervals. Represent elapsed duration separately from the clock. A calculated end outside the supported calendar range requires a validation result. No rule should infer an overnight date from a backward clock alone.

## Calculation order and precedence

1. Validate and normalize the final source snapshot and register/row identities. Apply explicit edit intent to manual fields before calculating.
2. Calculate signed delays where both source endpoints exist. Apply confirmed recorded-timing rules per endpoint. Preserve unresolved data as null and surface a typed issue when needed.
3. Calculate default signing times. Use `manualSignOnAt ?? calculatedSignOnAt` and `manualSignOffAt ?? calculatedSignOffAt` independently for effective signing. Preserve both defaults and overrides. Validate the effective pair before deriving an interval.
4. Compute total duty as effective sign-off minus effective sign-on with no automatic rest deduction. Treat Column 8 running duration as a separate concern. TR and LAP contribute known zero. Maintenance follows the approved eight-hour rule. Use the approved full-transit rule for a confirmed full intervening In Route day.
5. Apply approved allocation to physical dates and separately assign Late Memo to the actual arrival-day row. The approved duty split uses half-open intervals at civil midnight so an endpoint at midnight adds no minutes to the next day. Handle the flag independently if arrival is exactly at midnight. Preserve row IDs and manual values where association remains unambiguous. Stop or report unresolved remapping under the approved workflow.
6. Resolve effective row duty using `manualDutyMinutes ?? calculatedDutyMinutes`. Derive Column 10 by continuously accumulating effective Column 9 duty in physical row order, using civil date, row order and row ID for stable ordering. The owner’s example gives 08:00, 12:00 and 24:47 for successive duty durations of 08:00, 04:00 and 12:47. Totals do not wrap at 24 hours. A present override, including zero, sets a new baseline. Step 4.8 starts at zero unless an explicit opening balance is supplied. An unknown duty propagates until correction or a checkpoint supplies a known balance. Sum entry and register aggregates only after the treatment of partial results is agreed.

## Persistence and transaction boundaries

The proposed service reads the register and affected duty snapshots inside the existing synchronous `BEGIN IMMEDIATE` write transaction. It validates the mutation, invokes the pure engine, and persists approved derived changes, including audit timestamps, before commit. It returns the committed representation through the existing service path. Any rejected write rolls back inputs and derived values together. Reads and previews do not trigger writes. Keep print carry-forward out of duty rows.

Start with recomputation of the affected register from its ordered rows for deterministic correctness. Recompute after create, input or override changes, row edits and entry deletion. A date move invalidates both old and new positions. Later optimization can start at the earliest dirty row if equivalence is tested. Description or rest-only changes preserve calculations under the current policy. Edits must never reattach a manual correction to a different journey or day by array position. Out-of-period fragments must never disappear silently or be inserted into a guessed register. Cross-register writes remain gated on ownership and allocation approval.

## Storage and API impact

- Existing entry and row calculation columns can store the confirmed core values. Derive effective, progressive and aggregate totals on read initially. There is no justification yet for new persisted totals or changes to migration 1.
- If the renderer needs calculated progressive values, distinct effective fields, a calculation status, or structured validation issues, agree a backward-compatible REST and IPC representation. Preserve current field meanings and verify older clients and validators. Keep calculated fields backend-owned. No new IPC channel or endpoint is assumed.
- Current constraints cannot represent a single duty entry owning rows in two registers. A confirmed sibling-link or common parent model could require a new migration and transactional multi-register service flow. Register employee fields are editable, so employee names or identifiers alone must not be used to link registers. Provenance for generated versus manually entered rows, or unknown versus false Late Memo, may also require additive representation if approved.
- Existing data must retain manual values and IDs. Agree explicitly whether legacy entries derive on read, on an explicit reviewed operation, or on the next edit. Avoid a silent write-on-open backfill. Any migration is separate, consecutive and checksum-verified.

## Testing plan

Add table-driven Vitest tests for civil arithmetic, threshold edges, independent override precedence, interval conservation, progressive resets, same-date ordering and missing data. Test negative delay, zero-length segments, leap days, year rollover, midnight start and finish, intervals over 24 hours, and maximum supported civil dates. Add integration tests for row association, rollback, invariant checks, audited timestamps, edit and delete recalculation, existing records, REST/IPC parity and isolated SQLite reopening. Check packaged offline behavior and preserve the security and Git gates. Use synthetic values only.

## Implemented civil-time contract

| Exports                                                                   | Contract                                                                                                                                                                     |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isCivilDate(value)`, `isCivilTime(value)`, `isCivilDateTime(value)`      | Accept unknown inputs and return validators for exact `YYYY-MM-DD`, `HH:MM`, and `YYYY-MM-DDTHH:MM` strings. Date validation reuses the existing shared duty-date validator  |
| `isLeapYear(year)`, `daysInMonth(year, month)`                            | Gregorian leap-year and month length for years 1 through 9999                                                                                                                |
| `toCivilMinutes(value)`, `fromCivilMinutes(coordinate)`                   | Inverse mapping between a civil datetime and whole minutes from `0001-01-01T00:00`                                                                                           |
| `addCivilMinutes(value, minutes)`, `subtractCivilMinutes(value, minutes)` | Signed whole-minute arithmetic with bounds checks                                                                                                                            |
| `signedCivilMinutes(value, reference)`, `elapsedCivilMinutes(start, end)` | Value minus reference, or nonnegative end minus start. Either endpoint may be null. The result stays null when a value is missing, and invalid provided endpoints still fail |
| `addCalendarDays(date, days)`, `compareCivilDates(left, right)`           | Signed whole-day offset and three-way comparison                                                                                                                             |
| `isMidnight(value)`, `nextMidnight(value)`                                | Detect 00:00 and return the strictly following civil midnight                                                                                                                |
| `toDurationMinutes(hours, minutes)`, `splitDurationMinutes(total)`        | Convert nonnegative whole-minute durations. The minute component is 0–59, and hours can exceed 23                                                                            |

Arithmetic throws `RangeError` on invalid values, unsafe or fractional integers, backwards elapsed intervals, or overflow beyond `9999-12-31T23:59`. Duration arithmetic is independent of that calendar range and supports up to `Number.MAX_SAFE_INTEGER` minutes. The module uses Gregorian day and minute arithmetic without querying timezones, locale or the clock. Display formatting remains in the frontend. Railway policies, persistence and transport integration remain later milestones.

The Step 4.2 suite adds 19 cases to the 289-test baseline. Native and Docker each passed **308/308**. Subprocesses in UTC, Asia/Kolkata and America/New_York agreed on arithmetic across civil DST transition times. The existing database regression suite passed **15/15**.

## Implemented journey timing contract

`calculateJourneyTimings(input: JourneyTimingInput): JourneyTimingResult` accepts the four readonly scheduled and actual civil timestamps, each of type `CivilDateTime | null`. Success returns readonly `recordedDepartureAt`, `recordedArrivalAt`, `departureDelayMinutes`, `arrivalDelayMinutes` and `lateMemo`. The timestamp and delay fields are nullable. `lateMemo` has a `state` of `required`, `not-required` or `unknown`, and a civil `date` only when required. Input source fields remain unchanged.

A failure returns `ok: false` and a code of `INVALID_SOURCE_TIMESTAMP`, `BACKWARDS_SOURCE_INTERVAL`, or `BACKWARDS_RECORDED_INTERVAL`. Invalid and backwards source results name the affected input field. The recorded interval is checked independently because choosing actual departure and scheduled arrival can yield a backwards interval even when both original source pairs are valid. The function does not repair timestamps or infer an overnight date.

The calculation layer retains unknown Late Memo independently of the Boolean database field. It returns the actual arrival date and leaves physical row placement and persistence to later milestones. Signing, running hours, duty hours and all writes are outside this module.

Native and Docker each passed **335/335** tests, retaining all 308 baseline tests and adding 27 journey timing cases. Subprocesses in UTC, Asia/Kolkata and America/New_York produced identical results for the DST-boundary fixture. Database regressions passed **15/15**.

## Implemented train journey signing contract

`calculateJourneySigning(input: JourneySigningInput): JourneySigningResult` takes readonly `recordedDepartureAt`, `recordedArrivalAt`, `manualSignOnAt` and `manualSignOffAt`. Each field is `CivilDateTime | null`. For train journeys, pass recorded values from a successful journey timing calculation.

Success returns `ok: true` and readonly `calculatedSignOnAt`, `calculatedSignOffAt`, `manualSignOnAt`, `manualSignOffAt`, `effectiveSignOnAt` and `effectiveSignOffAt`. Each endpoint is nullable. Calculated defaults are recorded departure minus 60 minutes and recorded arrival plus 60 minutes. Each effective endpoint independently uses the manual value when present. Null clears an override and restores its corresponding calculated default if available.

Failure returns `ok: false` with `INVALID_SIGNING_TIMESTAMP` and the affected input field, `SIGNING_CALENDAR_OVERFLOW` and the affected recorded endpoint, or `BACKWARDS_EFFECTIVE_SIGNING_INTERVAL`. Default overflow is rejected even when a manual override is available because both values must be represented independently. Missing endpoints stay null. Equal endpoints are valid. Neither source timestamps nor override inputs are modified. Maintenance-specific signing is deferred to Step 4.7.

Native and Docker each passed **361/361**, retaining the 335 baseline tests and adding 26 signing cases. Both arrival-threshold composition examples passed. Separate UTC, Asia/Kolkata and America/New_York processes agreed on the civil DST fixture. Database regressions passed **15/15**.

## Implemented total duty-duration contract

`calculateDutyDuration(input: DutyDurationInput): DutyDurationResult` accepts readonly `effectiveSignOnAt` and `effectiveSignOffAt` from a successful signing result. Both endpoints are `CivilDateTime | null`. Success returns readonly `{ ok: true, dutyMinutes: number | null }`. Minutes are the whole civil difference between the effective timestamps. The bounded calendar guarantees a safe integer. Equal endpoints return zero, and either missing endpoint yields null if the other endpoint is valid.

Failure returns `INVALID_EFFECTIVE_SIGNING_TIMESTAMP` with the affected field for malformed or out-of-range timestamps, or `BACKWARDS_DUTY_INTERVAL` for reversed endpoints. No automatic overnight date correction occurs. The module uses the existing manual signing precedence through the effective endpoints and accepts no rest deduction or train running duration inputs. Existing Column 8 semantics remain unchanged. The separate allocator consumes this total. Special duty, progressive accumulation, frontend changes and persistence remain deferred.

Native and Docker each passed **384/384**, preserving all 361 baseline tests and adding 23 duty-duration cases. The composed timing and signing tests produced 360 and 376 minutes at the arrival threshold. UTC, Asia/Kolkata and America/New_York agreed on the elapsed civil minutes across the DST fixture. Database regression passed **15/15**.

## Implemented daily allocation and row projection

`allocateDailyDuty(input: DailyAllocationInput): DailyAllocationResult` consumes effective signing endpoints, journey and register IDs, a selected register period, recorded departure and arrival and actual arrival, and train and station details. Optional caller-supplied existing rows and other contributions provide association and overlap evidence. The function is pure and operates on readonly inputs.

Success returns total duty minutes, ordered `inPeriod` and `outOfPeriod` fragments, `unmatchedExistingRows` and typed `issues`. All fragments carry the same journey ID. The sum of allocated minutes in both lists equals the known total. Duty states distinguish allocated minutes, including explicit zero, from unknown duty and event-only rows with no applicable contribution. Out-of-period rows do not select a destination register.

Projection cell states are `value`, `unknown`, `not-applicable` or `unresolved`. Only `not-applicable` means a display dash for a station or timing cell. Departure and From Station follow recorded departure date. Arrival and To Station follow recorded arrival date where actual and recorded arrival dates agree or no discrepancy is known. Each signing endpoint follows its own date. An actual versus recorded arrival date conflict leaves arrival and destination cells unresolved for both candidate dates. A full 1,440-minute date strictly between known departure and arrival dates is marked In Route and retains the train number. This marker does not introduce an extra duty contribution.

An existing row attaches only through a unique ID and date with the same journey and register. Its running, Late Memo, override and rest fields are carried intact as metadata. Duplicate dates, duplicate IDs, unrelated identities and unmatched rows are returned for review. A known intersection with another supplied interval is flagged with overlap minutes. Supplied separate In Route rows on the same allocated date are flagged as potential duplicates. Callers must resolve these issues before merging rows or computing register totals. The result represents one journey's contribution. It performs no deduction, deletes no rows, and generates no second contribution for other journeys.

Invalid duty endpoints and backwards intervals forward the duty-duration typed errors. Invalid journey timestamps, IDs, register range or other supplied contribution metadata return separate typed failures. The projection leaves Column 8 and the 14-column renderer contract intact. Progressive accumulation, special duty handling, cross-register writes and persistence remain separate work.

Native and Docker each passed **404/404**, retaining all 384 existing tests and adding 20 allocation cases. Tests include timezone subprocesses in UTC, Asia/Kolkata and America/New_York, month, year and leap-day boundaries, and conservation across register boundaries. Database regression passed **15/15**.

## Implemented special duty contract

`calculateSpecialDuty(input: SpecialDutyInput): SpecialDutyResult` accepts a readonly duty type, dated journey and register context, optional existing rows and other contribution evidence, and a nullable manual duty correction. Maintenance, TR, LAP and Other accept manual signing fields. In Route takes effective signing endpoints and an explicit full, partial or unknown classification. Other supports a manual description.

Success returns calculated, manual and effective duty minutes separately. It also returns the calculated Maintenance sign-off default, manual signing and effective signing fields. The in-period and out-of-period arrays hold base-interval fragments and any uniquely associated existing row metadata. A confirmed date-based full transit day returns one fragment and does not turn the next-midnight endpoint into a signing event. TR and LAP expose known zero with empty signing fields.

`allocationStatus` is `requires-review` when any issue or out-of-period fragment is present. A manual total correction never silently changes fragment minutes. Missing Maintenance sign-on leaves the fixed base available as a total with no derived interval to allocate. Overlapping intervals, ambiguous or unmatched rows and out-of-period fragments are retained for review. In Route also withholds the effective total for ambiguous classification or a possible duplicate. Its base fragments remain diagnostic and must not be counted while unresolved.

Invalid duty dates or manual duration values, incompatible TR/LAP inputs, backwards or malformed signing, invalid allocation context, and calendar overflow return typed failures. The module leaves Column 8, the register layout, service APIs and persistent data unchanged. Progressive accumulation and integration are deferred.

Native and Docker each passed **422/422**, retaining all 404 baseline tests and adding 18 special duty cases. Database regressions passed **15/15**. Timezone subprocesses in UTC, Asia/Kolkata and America/New_York returned the same Maintenance allocation.

## Implemented Progressive Hours contract

`calculateProgressiveHours(input: ProgressiveHoursInput): ProgressiveHoursResult` accepts a register ID, optional nonnegative integer `openingBalanceMinutes`, and readonly `ProgressiveDutyRow` values. Each row contains the stable row and duty entry IDs, register ID, civil date, physical order, duty type, calculated minutes, the existing manual duty and progressive override fields, and a contribution state.

Success returns sorted rows with their input identity and corrections, `effectiveDutyMinutes`, `calculatedProgressiveMinutes`, `effectiveProgressiveMinutes`, and the nullable `closingBalanceMinutes`. The calculation uses ascending civil date, physical row order, and row ID. The calculated progressive value adds the current effective duty to the previous effective progressive balance. A manual checkpoint overrides only the effective result for its row and becomes the next row’s starting balance. An explicit zero resets the balance. Unknown duty and prior unknown balance produce null calculated results. A valid manual checkpoint can restore the running balance, including after unknown duty. Recalculation starts from the supplied snapshot each time.

Failure reports invalid IDs, dates, order or minute values, wrong register association, duplicate row IDs or duplicate dates for a single duty entry, incompatible nonzero TR or LAP minutes, unresolved or overlapping contributions, or unsafe addition. The caller must classify unresolved and overlapping allocation evidence before folding, because the progressive input carries row amounts and no interval timestamps. Multiple independent duty entries on the same date remain valid. No database writes, cross-register transfer, renderer or payable overtime behavior is implemented.

Native and Docker each passed **435/435**, retaining all 422 baseline tests and adding 13 progressive cases. The owner’s nine-row sequence closes at 4,322 minutes (72:02). Database regressions passed **15/15**.

## Implemented manual rest and Late Memo contracts

- `validateRestFields(rest: ManualRestFields): RestValidationResult` returns an independent copy. Each duration is null or a nonnegative safe integer. Night in Bed is true, false or null. The periodic note is preserved exactly and validated against the existing length bound.
- `preserveRestFields(input: RestPreservationInput): RestPreservationResult` reconciles existing manual rest snapshots against recalculated physical row identities. A match requires the same row ID, duty entry ID, register and date. A new row has no attached manual snapshot. Unmatched or ambiguous existing rows and their original manual values are returned for review. Bad rest values and bad register identity return typed validation failures.
- `allocateLateMemo(input: LateMemoAllocationInput): LateMemoAllocationResult` calls the canonical journey timing policy. Its output includes the journey's three-state memo result, fresh per-row states, unchanged `runningMinutes`, and `column8Marker` set to `Late Memo` only at the unique actual arrival-date row. Missing, ambiguous and out-of-period arrival rows produce issues. Every unambiguous row in the selected journey is reprojected so old memo markers can be cleared or moved. Other journeys are omitted from the output. Timing and register validation failures are returned without producing a projection.

The rest inputs and marker do not feed duty duration, allocation minutes or the progressive fold. Unknown Late Memo remains distinct from false. Integrating these outputs into the existing Boolean storage field, handling an unresolved allocation, and orchestrating the service pipeline remain deferred.

Native and Docker each passed **464/464**, retaining all 435 baseline tests and adding 29 rest and Late Memo cases. The composition fixture returned 180 and 450 duty minutes, with progressive values of 180 and 630. Manual rest edits preserved those values. Database regressions passed **15/15**.

## Implemented register orchestration

`calculateRegister(input: RegisterCalculationInput): RegisterCalculationResult` accepts a readonly register ID and date range, optional opening balance, readonly duty entries and readonly physical rows. The input preserves scheduled and actual timing snapshots, train and station values, manual signing, physical row identity, manual duty and progressive overrides, rest information, and the existing Column 8 numeric value. In Route requires an explicit classification for a determinate calculation.

1. Validate register, entry and row identities and associations.
2. Calculate train recorded timings and signed delays, then sign-on and sign-off defaults and effective endpoints. Route other types through the special duty calculator.
3. Reuse duration and daily allocation. Compare supplied journeys' complete intervals through the allocator's overlap checks. Keep each journey's projected rows, including separate out-of-period fragments.
4. Match existing dated rows to retain IDs and override fields. Preserve rest through exact physical-row reconciliation. Project Late Memo onto the matching in-period arrival row, including a uniquely projected new row.
5. Fold effective daily duty across the register's physical order. Existing IDs and order are retained. New rows carry null IDs and are proposed after existing rows of the same date in stable entry order. Fold and memo indexes are internal and never substitute for a persisted ID.

Output includes calculated entry details and projected rows, structured issues, unmatched manual rows and out-of-period fragments. Severe issues withhold register totals. Incomplete but otherwise unambiguous drafts can return partial row progress, including recovery through a checkpoint, while the register total remains unknown. A plan is returned only when status is `ready`. Its register, entry and row projections describe possible additions and updates. It performs no writes, and unmatched or displaced rows require explicit disposition. Re-running with a complete updated snapshot recalculates from the beginning. A caller must supply the whole register, including entries with competing transit contributions.

Native and Docker each passed **476/476**, retaining the 464 baseline tests and adding 12 orchestration cases. The nine-row fixture closes at 3,812 minutes (63:32), with Late Memo only on the overnight arrival row. Runtime subprocesses in UTC, Asia/Kolkata and America/New_York returned identical projections. Database regression passed **15/15**.

## Step 4.11 SQLite and transport integration

The owner accepted Step 4.10 with **476/476 automated tests**. REST and Electron duty handlers use the same service. The service begins a synchronous SQLite write transaction, validates the request, applies tentative source and manual changes, and sends the full register snapshot to the engine. It checks the result, applies the complete plan and commits. SQLite and calculation failures roll back source, rows, derived fields and ID allocation together. Register period updates use the same transaction. Rest-only and description-only patches skip derived writes.

The persistence adapter matches a projected row by register, duty entry, date and physical ID. New dates get permanent IDs from a SQLite high-water mark. A complete plan can retire an obsolete generated row with all manual fields unset. Manually created dates that no longer match require explicit resolution. A generated row carrying an explicit zero, false or another manual value needs those values resolved first. A still-required generated date cannot be deleted and assigned a different ID. Row-order changes keep manual fields attached to the row ID.

The database stores recorded timing, signing defaults, calculated row minutes and authoritative Late Memo from a completed plan. It derives effective signing, effective duty, progressive minutes and the display projection from the snapshot. Reads run in a deferred transaction and work on a read-only connection. A register without a calculation-affecting write continues to expose its legacy data. Its first calculation-affecting write may require resolving historical conflicts.

A safe incomplete draft retains source and manual values and does not apply a partial plan. Reads can expose available signing previews and progressive values for existing physical rows. Incomplete projections that require new rows wait for a complete register plan. Blocking conflicts and invalid calculation inputs roll back the mutation and return structured issues. See the [database changes](../database.md), [REST contract](../ot-duty-api.md) and [Electron contract](../electron-ipc.md).
