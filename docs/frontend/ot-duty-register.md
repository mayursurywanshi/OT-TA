# OT Duty Register

Step 3.6 replaces the selected-register summary with a manual duty editor. After creating a register, the app uses the actual returned ID in React memory. It loads the header and duty list through the existing adapters. Direct **Open Register** without an ID offers **Create Register** and **Saved OT Registers**. The [Saved OT Registers screen](saved-ot-registers.md) can reopen a persisted register after restart. Refresh on the duty page reloads the selected ID from SQLite. Invalid, missing and deleted selections never choose another register.

## Header, table and editor

The page shows the six employee fields and the authoritative period from/to, month and year. Identifiers stay strings. **Edit Register Details** uses the shared register update schema and submits only changed fields. Clearing an optional field sends null. A period conflict leaves the editor open and leaves existing duties in place.

The semantic table has 14 physical columns. Date is unnumbered, followed by the 13 written headings from Train No. to Periodic rests. It has no Actions column or merged special rows. **Maintenance Duty**, **TR**, **LAP**, and **In Route** appear inside the Train No. cell with horizontal lines on both sides. Exact handwritten proportions and final print fidelity await the authorized blank and filled railway references. The wide table scrolls within its own labelled keyboard-focusable region.

A date button selects an actual duty-entry ID and row ID. The toolbar opens the full entry editor, a focused row editor, or an entry deletion confirmation. An entry without associated rows has a separate selection button, so no physical row is fabricated. List and row ordering use the backend order. Explicit row edits preserve existing IDs. Deleted or moved rows follow the existing backend association and date rules.

## Simplified daily entry

Owner feedback in Step 3.6.1 reduced daily entry to Date, Train No. / Duty, and the relevant clock fields. **Add Duty Entry** and **Edit Selected Entry** use the compact form. **Advanced Add Duty Entry** and **Advanced Edit Selected Entry** open the complete editor. Existing Other entries open in the advanced editor. **Edit Selected Row** remains available for row dates, rest, and overrides. The fourteen-column table and special-row treatment are unchanged.

| Duty             | Daily fields                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| Train Duty       | Date, Train No. / Duty, Departure Time, Arrival Time, Sign On Time, Sign Off Time                           |
| Maintenance Duty | Date, Train No. / Duty, Sign On Time, Sign Off Time                                                         |
| TR or LAP        | Date and Train No. / Duty                                                                                   |
| In Route         | Date and Train No. / Duty. Optional signing times are available on request and shown when already recorded. |
| Other            | Advanced editor                                                                                             |

Date is restricted to the register period. Type a train number directly or select a local cache suggestion. Select special duties as labelled options so a train identifier and duty label cannot be mistaken for one another. Choosing a cached train uses its available name and station codes. Manual train input never requires a lookup match.

Departure and arrival map to actual times. Signing times map to manual overrides. Each entered clock uses the duty date by default. **Set dates for overnight times** exposes explicit per-time dates. Enter the correct date when a time crosses midnight. A simple edit retains dates already persisted, including dates different from the duty date. New entries create one physical row for the selected date. New Train Duty also starts with journey date equal to duty date and leaves scheduled times unset. TR and LAP get the existing backend-confirmed zero. In Route creates one row and performs no automatic allocation.

A normal edit preserves hidden fields and associated row IDs. Moving the date of a single aligned row preserves its ID and moves that row. For multiple rows, use the advanced editor to adjust their dates explicitly. Changing a train number requires confirmation and replaces obsolete train snapshot metadata with selected cache values or clears it on manual entry. Scheduled times remain available for review in Advanced Edit. A type change that can clear incompatible saved fields also requires confirmation.

### Advanced manual fields

- Duty date and each row date come from the selected register's inclusive period. Different entries can share a date. Every associated date must be unique within its entry. Additional rows are explicit and can be removed in the full editor.
- All six types are available. Train Duty and In Route support journey date, train number and name, station codes and names, source and optional supplied UTC retrieval metadata. Changing an existing duty to a type that can clear incompatible values requires confirmation. Maintenance and Other support manual signing times. TR and LAP omit signing inputs and nonzero manual duty, while keeping supported rest and progressive fields.
- Scheduled and actual times and manual signing times use separate civil date and 24-hour clock controls. A supplied time needs its actual date. Values serialize as `YYYY-MM-DDTHH:MM`, with no offset or overnight inference. Existing backend sequence checks remain authoritative. The retrieval timestamp is provenance metadata and uses the existing UTC schema.
- Train and station inputs use local debounced adapter searches capped at 10 suggestions. Stale responses cannot replace the current search. Selection copies text into the draft snapshot. Manual entry works with an empty cache or lookup failure. No lookup writes or external requests occur.
- Manual duty, progressive override and rest accept hours:minutes. `27:30` is 1,650 minutes, `08:30` is 510, `00:00` is zero, and blank clears a nullable value. Rest includes out station, home station and periodic minutes, the periodic note and three-state Night in Bed.
- Same-day times show HH:MM. The full DD/MM/YYYY HH:MM value and its source are available in timing details. An overnight date appears below the clock time. Recorded or calculated values come from persisted fields. A multi-row journey displays entry-level timings once and marks them as journey values. Blank calculations stay unset. TR and LAP retain backend-confirmed zero. Column 8 keeps its original heading and shows Late Memo only when the row already has the flag.

## Explicit saving and safety

The form uses React Hook Form and the shared create and update schemas. A synchronous lock blocks duplicate submissions. Modal editors keep navigation and other edits unavailable during a write. Cancel or Escape on a dirty editor offers **Continue Editing** and **Discard Changes**. A confirmed deletion identifies the duty type, date and ID and warns that associated rows will also be deleted. Unrelated entries, parent register and lookup records remain intact. Confirmed writes refresh the header and entries.

Known rejection leaves the draft available for correction or retry. An uncertain result locks that operation and offers a read-only register refresh. Compare dates, entry and row IDs and intended values before issuing another write. The APIs have no idempotency keys, and a matching value is not proof of which operation succeeded. Confirmation covers navigation inside the app. System window closure and abrupt USB removal can still lose unsaved work.

The browser uses the existing REST adapters. Electron uses the same feature adapters over the restricted preload bridge at `otta://app/index.html`. No new operation, storage path or renderer permission is introduced.

## Isolated owner acceptance

From the OT-TA repository root, prepare a temporary development copy with the installed dependencies shared read-only by convention:

```sh
project_dir="$PWD"
duty_test_dir="$(mktemp -d /tmp/otta-duty-acceptance.XXXXXX)"
cp -R frontend backend shared package.json tsconfig.json tsconfig.backend.json tsconfig.desktop.json vite.config.ts "$duty_test_dir/"
ln -s "$project_dir/node_modules" "$duty_test_dir/node_modules"
cd "$duty_test_dir"
FRONTEND_PORT=15173 BACKEND_PORT=14317 npm run dev
```

Open `http://127.0.0.1:15173/`. The native acceptance database is `$duty_test_dir/.runtime/native-db/ot-ta.db`. Stop the development workflow with Ctrl+C. To test desktop, stay in the same temporary directory and run `npm run dev:desktop`. The desktop acceptance database is `$duty_test_dir/.runtime/desktop/data/ot-ta.db`. Use standard Quit or close the desktop window. These are separate databases. Keep the temporary copy if you want to retain the synthetic records.

1. Create a synthetic register with employee name **Synthetic Duty Clerk**, P.F. **000123**, and Period From **2026-12-20**. Verify Period To **2027-01-02**. Record the **Register ID** shown in the header. This saves a synthetic register.
2. First select **Add Duty Entry**. Type train **00042**, enter departure **23:50**, arrival **00:20**, and sign on **23:00**. Select **Set dates for overnight times** and change the arrival date to **2026-12-21**. Save and check one row. Open a fresh simple form and select each special duty. Verify Maintenance only shows signing, TR and LAP show no clocks, and In Route offers optional signing. Save any of these to create a synthetic record. Edit the first duty with **Edit Selected Entry** and change only its sign-on clock. Verify its train number and overnight date remain.
3. Select **Advanced Add Duty Entry**. Use Train Duty on **2026-12-20**, train **00042**, stations **TSTA / Test Station A** and **TSTB / Test Station B**. Enter actual departure **2026-12-20 23:59**, arrival **2026-12-21 00:30**, manual signing on **2026-12-20 23:00**, and leave signing off blank. Enter manual duty **27:30**, out station rest **00:00**, and Night in Bed **No**. Save. The row should show overnight times, **27:30** duty, genuine **00:00** rest, and blank running or progressive duration.
4. In **Advanced Add Duty Entry**, add Maintenance Duty, TR, LAP, In Route and Other on **2026-12-20** as distinct entries. For In Route add an associated row for **2026-12-23**. Confirm TR/LAP zero, special labels with lines, and all fourteen physical cells. These saves create five more entries.
5. Use keyboard selection and note the actual **entry ID** and **row ID** announced below the toolbar. Open **Advanced Edit Selected Entry** to change train/signing fields and add a row dated **2026-12-22**. Use **Edit Selected Row** to set duty **08:30**, progressive **00:00**, blank out station rest, home station rest **00:00**, periodic rest **02:00**, Night in Bed **Not specified**, and note **Synthetic rest**. Save and check the retained row ID. Remove the additional row through the entry editor and save. These checks modify only the selected synthetic duty.
6. Enter an invalid clock time such as **24:30** and verify validation. Use Cancel, then **Continue Editing**, and confirm the draft remains. Use **Discard Changes** separately. Select the synthetic Other duty and verify Cancel-first deletion confirmation before deleting it. Confirm the other entries remain.
7. Edit Designation to **Synthetic Dispatcher** and save. Try moving Period From to **2026-12-21** and confirm the period conflict. Cancel and discard the invalid change. Use **Refresh register** to confirm persisted fields. In browser mode, you can read the actual selected register's saved duties at `http://127.0.0.1:15173/api/ot/registers/` followed by the displayed register ID and then `/entries`.
8. At 1024×768, 1280×720, 1366×768 and 1920×1080 and up to 150% content zoom, verify focus, form reflow and table-local horizontal scrolling. Repeat the synthetic create and focused row edit offline in Electron. Physical Windows acceptance remains Step 3.12.

## Source and deferred work

`register/duty-register-page.tsx` loads and coordinates the selected register. `register-details.tsx`, `register-edit-dialog.tsx` and `register-mutation.ts` handle header editing and explicit mutation state. `duty-entry/` contains the table, daily and advanced editors, field controls, payload mapping and tests. Existing REST and IPC adapters remain in place.

Day 4 owns the automatic rules. A delay of at most fifteen minutes or early arrival retains scheduled arrival. A delay over fifteen minutes uses actual arrival, with Late Memo on the actual arrival row. Signing defaults remain one hour before departure and one hour after arrival. Maintenance defaults to eight hours, a full intervening In Route day is 1,440 minutes, and TR/LAP contribute zero. Progressive reset must distinguish zero from null. Departure tolerance, cross-register allocation and OT eligibility remain unresolved. No automatic rule or print fidelity is introduced here.

## Verification results

Native and Docker each passed **231/231**, retaining 211 baseline tests and adding 20 cases. Database regression passed **15/15**. Chrome verified all six types on the same date, empty-cache manual entry and populated-cache selection, complete civil timing, explicit row add/edit/remove, stable row IDs, overrides and rest, entry deletion, period conflict, discard protection and read-only lost-response recovery. It reopened the same database after restarting Fastify and refreshed the existing selection. It also handled a deleted selection safely. Layout checks passed at four viewport sizes and three content zoom levels.

Real macOS Electron passed the existing 20 business IPC operations, health retry and isolation. With HTTP and HTTPS blocked it created a synthetic duty through the UI, edited the selected row and verified persistence after reopening SQLite. Electron kept the authorized URL. TypeScript, ESLint, Prettier, builds and Gitleaks passed. The owner database and migration fingerprints matched. The production audit found zero vulnerabilities, with six existing moderate findings in development tooling. The renderer chunk-size warning remains non-blocking.

### Step 3.6.1 verification

Native and Docker passed **246/246**, retaining all 231 baseline tests and adding 15 focused daily-entry cases. Database regression passed **15/15**. Chrome verified the restricted Date list, conditional fields, manual and cached train numbers, invalid and overnight clocks, one selected-date row, rapid submission protection, dirty Cancel, snapshot and row-ID preservation, train-change confirmation, advanced Other and row editing, and read-only reconciliation after an intentionally lost response. Real macOS Electron created and edited a daily duty with HTTP and HTTPS blocked and read it after reopening isolated SQLite. The existing 20 IPC operations, health retry and renderer isolation passed. TypeScript, ESLint, Prettier, builds and Gitleaks passed. The renderer chunk-size warning and six existing moderate development-tool findings remain. The production audit found zero vulnerabilities. Both owner databases and the initial migration matched their starting fingerprints.

## Step 3.6.2 register corrections

| Owner feedback                                     | Reproduced cause                                                                                                                    | Corrected behavior                                                                                                                                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing lines and broken Maintenance Duty text     | The former flex layout let the full label compete with flexible rules in a narrow cell. The general wrap rule could break the word. | Special labels stay together in the Train No. cell, with reserved space for a line on each side. Text, station data and timings keep their cells.                                                                             |
| Dates and technical annotations filled clock cells | The renderer concatenated an entire stored datetime and its provenance into visible text.                                           | A same-day time displays **HH:MM**. A different day has a compact **DD/MM/YYYY** date below it. The full datetime and provenance are available in the time element's accessible details.                                      |
| Borders lacked contrast and gaps appeared          | The previous table used a pale divider on the right side of cells alongside MUI defaults.                                           | Every header and data cell has a collapsed one-pixel border in the approved input-outline color. White data and light-blue headers remain readable.                                                                           |
| Unused cells showed dashes                         | The renderer replaced empty strings with a dash.                                                                                    | Unset cells are blank. Genuine zero is **00:00**. An override takes display precedence while underlying values remain accessible.                                                                                             |
| Row-dependent options appeared inactive            | Only the date button selected a row. Refresh discarded unconditional selection.                                                     | Clicking any cell selects that exact entry and row, and the date button still works by keyboard. Refresh retains the exact IDs when both still exist. Deletion clears their selection. The toolbar explains disabled actions. |

**DD/MM/YYYY** is the owner-approved application-wide display and entry standard. The visible date field is explicit text, with a calendar button where the host supports its date picker. The native calendar is only a date selection aid. Its regional labels do not control the field value's displayed order. Date dropdowns, register headers, overnight details, delete confirmation, and advanced retrieval metadata use the same presentation. HH:MM clock and elapsed duration formatting share the frontend utility in `frontend/src/utils/civil-format.ts`. REST, IPC and SQLite still use ISO civil dates, ISO civil datetimes and integer minutes. Railway times never cross a timezone conversion boundary.

### Manual acceptance for the corrected register

Use the isolated startup commands above. For this correction, create a register with Period From **01/11/2026** and verify **14/11/2026**. Add **Train Duty 00042** with departure **22:00**, arrival **06:30** on **02/11/2026**, and sign on **21:00**. Supply the arrival's date explicitly. Add **Maintenance Duty**, **TR**, **LAP**, and **In Route** on **01/11/2026**. Ensure the table shows all 14 columns with borders, no dashes for unavailable values, and separate rules on both sides of complete special labels. Hover or inspect the overnight timing details to confirm **02/11/2026 06:30**.

1. Use **Add Duty Entry** for the compact create and **Advanced Add Duty Entry** for a second same-date synthetic train. Verify they create separate entries.
2. Click a non-Date cell in the second entry. Verify the ID announcement, highlight, and enabled actions. Use **Refresh register** and verify the same IDs stay selected. Repeat selection with Tab and Enter on a date button.
3. Use **Edit Selected Entry** to change one clock, **Advanced Edit Selected Entry** to change the description, and **Edit Selected Row** to set progressive override to **00:00**. Confirm the other entry and unrelated rows stay unchanged.
4. Use **Edit Register Details** to save a new designation, then try shifting the start to **02/11/2026**. Verify the period-conflict message and discard the rejected edit.
5. Use **Delete Selected Entry**. Verify **01/11/2026** in the Cancel-first dialog. Confirm the selected synthetic entry is removed and that the other entries and parent register remain. The row-dependent actions should be disabled after deletion.
6. Verify the table can scroll to the Periodic rests column at the four requested viewport sizes and zoom levels. Run `npm run dev:desktop` from the isolated copy and repeat the applicable steps offline.

Original Image 2 remains unavailable. The special-row treatment is provisional until the owner can compare it to the authorized reference. Saved register selection, print layout and automatic calculations remain outside this correction.

### Step 3.6.2 verification

| Register action              | Chrome and real macOS Electron                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Add Duty Entry               | Saved a synthetic duty and showed its row.                                                             |
| Advanced Add Duty Entry      | Saved a separate same-date entry through the full editor.                                              |
| Edit Register Details        | Loaded DD/MM/YYYY fields and saved a designation. Chrome also verified the period-conflict rejection.  |
| Edit Selected Entry          | Changed a clock on the selected entry. The other entry remained independent.                           |
| Advanced Edit Selected Entry | Loaded the detailed editor and saved the selected entry's description.                                 |
| Edit Selected Row            | Saved manual row data without replacing unrelated rows.                                                |
| Delete Selected Entry        | Showed the selected date and Cancel-first confirmation, removed only that entry and cleared selection. |
| Refresh register             | Kept the exact selected IDs while valid and reloaded persisted data.                                   |

Chrome verified the 14-cell grid at all four requested viewport sizes and three content zoom levels. US English and German locale overrides retained the numeric date presentation. The eight actions passed on macOS Electron with and without HTTP and HTTPS blocked. The offline run also checked explicit US English locale, the authorized URL and persistence after reopening isolated SQLite. The existing 20 business IPC operations, health retry and renderer isolation passed. Native and Docker each passed **264/264**, retaining all 246 tests and adding 18. Database regression passed **15/15**. TypeScript, ESLint, Prettier, both builds and Gitleaks passed. The production audit found zero vulnerabilities. Six existing moderate development-tool findings and the non-blocking Vite chunk warning remain.

### Step 3.6.3 alignment

Horizontally and vertically center all 14 column headings and data cells, including wrapped headings, date-selection buttons, overnight dates, and special-duty descriptions. Keep the two lines beside each special-duty label, all cell borders, and table-local horizontal scrolling. This alignment applies to the OT Duty Register table only. Future Print Preview and printed OT registers must use the same centered headings and values.

Chrome verified computed center and middle alignment across all 14 columns, nested time values and date-button positions at 1024×768, 1280×720, 1366×768 and 1920×1080, at 100%, 125% and 150% content zoom. Real macOS Electron confirmed the same cell alignment and date-button centering with HTTP and HTTPS blocked. Synthetic runtime checks covered special-duty rows, visible borders, overnight dates, blank and zero values, and all eight register actions. Native and Docker each passed **265/265**, including the added alignment regression. Database tests passed **15/15** and Electron passed all **20 business IPC operations**.

For alignment acceptance, use the isolated startup commands and synthetic data under **Manual acceptance for the corrected register**. In the populated table, scroll to Column 13 and confirm every heading line and value is centered. Check the date button, the overnight date under its clock, a selected row, and the side lines around all four special-duty labels. Repeat at 150% zoom and in offline Electron. Original Image 2 remains unavailable for exact visual comparison.

## Recorded Step 3.6 owner acceptance

The owner approved Step 3.6 and corrections 3.6.1, 3.6.2 and 3.6.3. The owner reported **38/38 passed, 0 failed, 0 blocked and 0 pending**. The scenarios covered six duty and overnight entry workflows, same-date entries and leading zeros, the date dropdown, 14-column structure, borders, horizontal and vertical alignment, special labels and lines, DD/MM/YYYY and 24-hour time, clean cells, blank versus zero, overnight dates, all eight register actions, selection and enablement, duplicate and dirty guards, failure recovery, keyboard and responsive scrolling, offline creation and editing, and SQLite persistence. The cumulative owner-reported manual total is **198/198**. Original Image 2 comparison remains pending.

| Owner scenario                                  | Result |
| ----------------------------------------------- | ------ |
| Normal Train Duty creation                      | Passed |
| Maintenance Duty creation                       | Passed |
| TR creation                                     | Passed |
| LAP creation                                    | Passed |
| In Route creation                               | Passed |
| Overnight Train Duty creation                   | Passed |
| Multiple duties on the same date                | Passed |
| Leading-zero preservation                       | Passed |
| Fourteen-day date dropdown                      | Passed |
| Exactly fourteen physical columns               | Passed |
| Visible borders around every cell               | Passed |
| All column headings center-aligned              | Passed |
| All values horizontally center-aligned          | Passed |
| All values vertically center-aligned            | Passed |
| Maintenance Duty on one line                    | Passed |
| Horizontal lines beside all four special duties | Passed |
| DD/MM/YYYY date format                          | Passed |
| 24-hour HH:MM time format                       | Passed |
| No manual or entered annotations                | Passed |
| Blank unused cells                              | Passed |
| Zero values display as 00:00                    | Passed |
| Overnight dates displayed correctly             | Passed |
| Add Duty Entry                                  | Passed |
| Advanced Add Duty Entry                         | Passed |
| Edit Register Details                           | Passed |
| Edit Selected Entry                             | Passed |
| Advanced Edit Selected Entry                    | Passed |
| Edit Selected Row                               | Passed |
| Delete Selected Entry                           | Passed |
| Refresh register                                | Passed |
| Correct row selection and action enablement     | Passed |
| Duplicate submission protection                 | Passed |
| Unsaved-changes confirmation                    | Passed |
| Failed-save value preservation                  | Passed |
| Keyboard accessibility                          | Passed |
| Responsive layout and horizontal scrolling      | Passed |
| Offline Electron duty creation and editing      | Passed |
| SQLite persistence                              | Passed |

## Print Preview

Use **Print Preview** from an open register to view its saved information. **Back** returns to the same selected register. See the [preview guide](print-preview.md).
