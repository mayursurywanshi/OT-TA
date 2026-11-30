# New OT Register

Open **OT → Create Register**. The form starts empty. React Hook Form keeps one transient draft and tracks whether it differs from its initial values. The approved layout, civil date field, confirmation dialog and save feedback are reused.

## Fields and contract

| Field                     | Create property         | Behavior                                             |
| ------------------------- | ----------------------- | ---------------------------------------------------- |
| Employee Name             | `employeeName`          | Optional text, maximum 120 characters after trimming |
| Designation               | `designation`           | Optional text, maximum 120 after trimming            |
| P.F. Number               | `pfNumber`              | Optional text, maximum 64 after trimming             |
| Account / Ticket Number   | `accountOrTicketNumber` | Optional text, maximum 64 after trimming             |
| Headquarters              | `headquarters`          | Optional text, maximum 120 after trimming            |
| Shed / Yard               | `shedOrYard`            | Optional text, maximum 120 after trimming            |
| Period From               | `periodFrom`            | Required valid civil date through 9999-12-18         |
| Period To, Month and Year | Derived display         | Read-only and excluded from creation payload         |

Identifiers stay strings and preserve leading zeros. Blank employee fields are omitted from transport and stored as null by the backend. The form applies the existing shared Zod create schema and focuses the first invalid field, with field-level feedback. No employee fields are required for a draft. The end-date preview adds 13 calendar days without local timezone conversion. Reporting month and year come from the start date. Backend values are authoritative once saved.

## Saving and recovery

**Save Register** submits through the existing register adapter. In browser mode it uses REST POST `/api/ot/registers`. Desktop uses the exact restricted IPC create method. An immediate submission lock guards repeated Enter, clicks and concurrent events. Fields and conflicting actions are disabled during the request. Confirmed creation uses the returned positive ID and opens the Duty Register foundation, which reads the persisted register through the existing Get adapter. The summary displays the ID, supplied employee name and saved period. If that ID was deleted or cannot be loaded, the page explains the error. Direct Open Register still has no selection, and Home or Back clears the transient selection.

A known rejection leaves all values editable for manual retry. If the response was lost or the failure is indeterminate, the form keeps the draft visible, locks further POST from that instance and offers **Check existing registers**. This read-only check reports candidate IDs with the exact start date from the first 100 overlapping results. A match requires verification, and an empty result does not prove the save failed. Use a known ID to read the record through the existing adapter or wait for the saved-list feature before reconciling in the application. There is no idempotency key. Leaving or restarting the form removes its in-memory protection, so reconcile uncertain saves before starting another creation.

Cancel, Back and Home share the in-app dirty guard. **Continue Editing** is focused first and keeps all values. **Discard Changes** returns to the requested destination without saving. A clean form leaves immediately. This guard does not intercept system window closure or abrupt USB removal. No browser storage is used for employee data.

## Owner acceptance for Step 3.5

Use a disposable development copy with synthetic data. Browser and desktop store records in separate databases under the native and desktop runtime folders. A successful save creates a persistent synthetic record in whichever mode is active. Record each actual **Register ID** shown in the selected summary. No fixed test ID or cleanup by deletion is required.

1. Run `npm run dev` and open `http://127.0.0.1:5173/`. Choose **Open OT → Create Register**. Check the empty form, optional employee fields, required Period From and read-only derived fields.
2. Tab through the controls, submit with Period From empty, and verify the error and focus. Enter the following synthetic values. Verify the cross-year preview shows `2027-01-02`, month `12` and year `2026`.

   | Field                   | Value            |
   | ----------------------- | ---------------- |
   | Employee Name           | Élodie Synthetic |
   | Designation             | Test Clerk       |
   | P.F. Number             | 000123           |
   | Account / Ticket Number | 000456           |
   | Headquarters            | Test HQ          |
   | Shed / Yard             | Test Yard        |
   | Period From             | 2026-12-20       |

3. Use Cancel, Back or Home to open the discard dialog. Press Enter on **Continue Editing** and confirm the values remain. Try **Discard Changes** separately and verify no saved confirmation appears. Re-enter the values before saving.
4. Click **Save Register** twice quickly or press Enter repeatedly. Verify the pending state and one transition to the selected summary. This creates a persistent register. Record the displayed ID. In browser development, open `http://127.0.0.1:5173/api/ot/registers/` followed by that displayed ID to inspect the saved synthetic fields and both leading-zero values. Repeat the read after restarting the browser and native server to confirm persistence.
5. Open a new form, leave employee fields blank and save `2028-02-20`. The read-only end is `2028-03-04`, and this creates a second persistent synthetic register. Using fresh unsaved forms, check `2026-12-01 → 2026-12-14`, `2026-01-25 → 2026-02-07` and `2027-02-20 → 2027-03-05`. Discard those previews.
6. With a synthetic unsaved form open, stop Fastify and select Save. The uncertain outcome should preserve the values and block resubmission. Start the server and use **Check existing registers**. Inspect candidates before attempting another creation.
7. Test four viewport sizes (1024×768, 1280×720, 1366×768 and 1920×1080) and zoom at 100%, 125% and 150%. Verify the two-column grid stacks when space is limited and keyboard focus remains visible.
8. Stop the native processes. Run `npm run dev:desktop` with local dependencies available and networking disabled where permitted. Repeat the full synthetic create and record its actual desktop ID. This creates a persistent record in the separate desktop database. The selected summary is read from that database after saving. The end-to-end regression also checks the same record after reopening SQLite. There is no saved-register browsing screen yet.

Duty entry and table editing are documented in the [OT Duty Register guide](ot-duty-register.md). Saved-list navigation comes in Step 3.7, and physical Windows acceptance stays scheduled for Step 3.12.

## Source layout

`frontend/src/modules/ot/register/` owns the existing transport adapter, `new-register-page.tsx`, `register-form-data.ts`, `selected-register-summary.tsx` and `register-form.test.ts`. Shared navigation buttons are under `frontend/src/navigation/`. The form does not add APIs, migrations, or Electron privileges.

## Verification results

Native and Docker passed **211/211** each, retaining 197 baseline tests and adding 14 form cases. SQLite regression passed **15/15**. Chrome used isolated storage to verify the real REST payloads, selected ID and persisted fields, minimal draft, rapid duplicate submission, validation, cancel/discard, known rejection with retry, and the lost-response recovery path. It checked the four requested viewports at three content zoom levels. macOS Electron created a register through the actual UI with HTTP and HTTPS blocked and read the same fields after closing and reopening the isolated SQLite connection. The existing smoke passed all 20 business IPC operations, health retry and renderer isolation.

TypeScript, ESLint, Prettier, browser and desktop builds and Gitleaks passed. The production audit reported zero vulnerabilities, and six existing moderate development-tool findings remain. Vite reported a non-blocking renderer chunk-size warning. Both owner development databases and the initial migration matched their baseline fingerprints.

## Recorded Step 3.5 owner acceptance

The owner reported **20/20 passed, 0 failed, 0 blocked and 0 pending** and approved the New OT Register design. Passed scenarios were launch, form appearance and fields, fourteen-day period, cross-month, cross-year, leap and non-leap years, required date, employee data and leading zeros, duplicate save protection, saved summary, minimal draft, clean Cancel, unsaved changes, Continue Editing, Discard Changes, failed save, keyboard, responsive layout, offline Electron creation, and persistence. The cumulative owner-reported total is **160/160**. The owner did not record the synthetic browser register, browser draft or Electron register IDs. Their current existence was not assumed.
