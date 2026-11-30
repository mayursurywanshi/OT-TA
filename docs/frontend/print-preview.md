# OT Print Preview

Open Print Preview from the OT Dashboard to choose a saved register. The selector uses the existing paginated register list in duty-period order. Each option includes the period in DD/MM/YYYY and the employee name when present. **Load Preview** reads the selected register and its duty entries. From an open OT Duty Register, **Print Preview** opens that register directly. **Back** returns to the originating screen and **Home** returns to the application dashboard. Existing unsaved-change prompts still apply in register editing.

`frontend/src/modules/ot/print-preview/` contains the page and request state in `print-preview-page.tsx`, the paginated selector in `preview-register-selector.tsx`, the paper in `register-paper-preview.tsx`, and focused tests in `print-preview.test.ts`. The feature reuses the existing REST and secure Electron IPC adapters, civil formatting utilities, and Duty Register table.

From [Printed Documents](printed-documents.md), **Go to Print Preview** opens the unselected preview. **Back** returns to Printed Documents.

## Paper and stored values

The provisional **OVERTIME DUTY REGISTER** heading and employee details sit above 14 bordered physical columns with the approved English headings and numbering. Headings and values are centered in both directions. Maintenance Duty, TR, LAP and In Route keep their side lines. The table displays dates as DD/MM/YYYY, clock times as 24-hour HH:MM, and the associated date with overnight times. Durations retain hours above 24. Unset values are blank and explicit zero is 00:00. The preview displays persisted values and preserves all persisted duty rows. Entries without rows appear in a separate summary.

The paper starts at 297 × 210 mm. Longer registers continue in one scrollable paper region. The preview opens in Fit Page mode. Zoom In and Zoom Out use 25-point steps from 50% through 200%. Fit Page sizes one A4 sheet to the available space and Reset Zoom returns to 100%. An empty register keeps the employee header and column headings. Print and Save PDF are disabled.

## Transport and error handling

The selector reads the existing list endpoint. The paper and refresh read register detail and duties through REST GET in Chrome and the existing secure preload IPC bridge in Electron. Electron runs offline. The paper contains no editing controls. Loading clears the prior paper and stale responses are discarded when the selected register changes or the page closes. Register detail and entries are separate reads. Concurrent edits can appear at different points in those reads. Reload with Refresh Preview to retrieve current values. Missing registers and other read failures provide retry guidance.

Original Image 2 remains unavailable for visual comparison. Duty calculations, printing, automatic PDF saving, final pagination, repeated headings and progressive-hour carry-forward are deferred.

## Step 3.8 owner acceptance

The owner approved the Print Preview design with **32/32** checks passed, zero failed, blocked or pending, and no additional feedback. Cumulative owner-reported manual acceptance is **267/267**. Original Image 2 comparison and final printing layout remain pending.

1. Print Preview opens from OT Dashboard — Passed.
2. Print Preview opens from selected OT Duty Register — Passed.
3. Correct saved register selection — Passed.
4. Register selector pagination — Passed.
5. Back returns to originating screen — Passed.
6. Home returns to main dashboard — Passed.
7. A4 landscape paper presentation — Passed.
8. Actual employee details and leading zeros — Passed.
9. Fourteen physical columns with Date unnumbered and columns 1–13 — Passed.
10. Clear borders around every cell — Passed.
11. Horizontal and vertical center alignment — Passed.
12. Maintenance Duty stays on one line — Passed.
13. Horizontal lines beside all four special duties — Passed.
14. DD/MM/YYYY dates and 24-hour clocks — Passed.
15. Correct overnight dates — Passed.
16. Blank unset values, explicit zeroes and durations over 24 hours — Passed.
17. Zoom In — Passed.
18. Zoom Out — Passed.
19. Fit Page — Passed.
20. Reset Zoom — Passed.
21. Refresh Preview — Passed.
22. Empty register preview — Passed.
23. Long register displays every saved row — Passed.
24. Switching registers displays correct information — Passed.
25. Loading, error and retry behavior — Passed.
26. Unsaved-changes protection — Passed.
27. Read-only behavior without editing controls — Passed.
28. Print and Save PDF remain disabled — Passed.
29. Keyboard accessibility — Passed.
30. Responsive layout and preview scrolling — Passed.
31. Offline Electron Print Preview — Passed.
32. Saved information remains unchanged after preview — Passed.

## Verification

Native and Docker suites each passed **282/282**, including five new focused preview tests and all 277 existing tests. Database regression passed **15/15**. Real Chrome exercised the live REST selector, preview and refresh, missing-record and retry states, stale-response protection, originating-register navigation and unsaved-change protection. Responsive checks used Chrome content-zoom simulation at 100%, 125% and 150% across 1024 × 768, 1280 × 720, 1366 × 768 and 1920 × 1080. Physical Windows scaling remains pending.

Real macOS Electron used the restricted preload bridge with HTTP and HTTPS requests blocked. The preview displayed populated, empty and 42-row registers, with all 20 existing business IPC smoke operations passing. Synthetic Chrome database bytes and Electron business records were unchanged by preview actions. Both owner database files and the initial migration retained their starting hashes.

## Isolated owner acceptance

Run from the repository root with the existing dependencies available. Use a fresh copy for each mode. In the first block set `fixture_mode=native` for Chrome or `fixture_mode=desktop` for Electron. The script prints returned register IDs.

```sh
project_dir="$PWD"
preview_dir="$(mktemp -d /tmp/otta-preview-acceptance.XXXXXX)"
cp -R frontend backend shared package.json tsconfig*.json vite.config.ts "$preview_dir/"
ln -s "$project_dir/node_modules" "$preview_dir/node_modules"
cd "$preview_dir"
fixture_mode=native
OTTA_FIXTURE_MODE="$fixture_mode" node --import tsx --input-type=module <<'JS'
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { initializeDatabase } from './backend/src/database/connection.ts';
import { createRegisterService } from './backend/src/modules/ot/register/register.service.ts';
import { createDutyService } from './backend/src/modules/ot/duty-entry/duty.service.ts';

const dir = process.env.OTTA_FIXTURE_MODE === 'desktop'
  ? '.runtime/desktop/data' : '.runtime/native-db';
mkdirSync(dir, { recursive: true });
const filename = resolve(dir, 'ot-ta.db');
const db = initializeDatabase(filename);
try {
  const register = createRegisterService(db);
  const duty = createDutyService(db);
  const sample = register.create({
    periodFrom: '2026-12-01', employeeName: 'TEST Employee',
    designation: 'Test Technician', pfNumber: '000123',
    accountOrTicketNumber: '000456', headquarters: 'TEST HQ', shedOrYard: 'TEST Yard',
  });
  const empty = register.create({ periodFrom: '2026-11-20', employeeName: 'TEST Empty' });
  const long = register.create({ periodFrom: '2026-11-15', employeeName: 'TEST Long' });
  console.log(filename, { sample: sample.id, empty: empty.id, long: long.id });
  const day = '2026-12-01';
  duty.create(sample.id, {
    dutyType: 'TRAIN_DUTY', dutyDate: day, trainNumber: '00042',
    actualDepartureAt: day + 'T22:00', actualArrivalAt: '2026-12-02T06:30',
    rows: [{ dutyDate: day, manualDutyMinutes: 480, progressiveOverrideMinutes: 0,
      periodicRestMinutes: 1650 }, { dutyDate: '2026-12-02', outStationRestMinutes: 0 }],
  });
  for (const dutyType of ['MAINTENANCE', 'TR', 'LAP', 'IN_ROUTE', 'OTHER']) {
    duty.create(sample.id, { dutyType, dutyDate: day, rows: [{ dutyDate: day }] });
  }
  for (let i = 1; i <= 42; i++) {
    duty.create(long.id, { dutyType: 'OTHER', dutyDate: '2026-11-15',
      description: 'Synthetic row ' + i, rows: [{ dutyDate: '2026-11-15' }] });
  }
  for (let i = 1; i <= 20; i++) {
    register.create({ periodFrom: '2025-01-' + String(i).padStart(2, '0'),
      employeeName: 'TEST Filler ' + i });
  }
} finally {
  db.close();
}
JS
find .runtime -name 'ot-ta.db' -exec shasum -a 256 {} +
```

For Chrome run `BACKEND_PORT=14317 FRONTEND_PORT=15173 npm run dev` in the disposable copy. Open [local OT-TA](http://127.0.0.1:15173), then **Open OT → Open Preview**. For Electron, disconnect network access and run `npm run dev:desktop` in the desktop fixture copy, then use the same navigation.

1. Use Tab and Enter to open Select OT Register, then choose **01/12/2026 – 14/12/2026 · TEST Employee** and load it. Confirm the employee header, P.F. **000123**, account or ticket **000456**, all 14 centered bordered columns, two lines around each special-duty label, **22:00**, **06:30** on **02/12/2026**, blank unset cells, **00:00** and **27:30**.
2. Compare Zoom In, Zoom Out, Fit Page and Reset Zoom. Tab into the named scrollable region and use keyboard scrolling. Check Chrome at 100%, 125% and 150%. Print and Save PDF remain disabled at every zoom.
3. Load **TEST Empty** and confirm the header and column headings remain. Load **TEST Long** and scroll through all 42 rows. Use Next Registers and Previous Registers to verify older entries remain selectable.
4. Refresh and confirm the current paper returns at the chosen zoom. In Chrome you can stop the test server during refresh to see the error, restart it and choose Retry Preview.
5. Use Back to return to the OT Dashboard. Open the TEST Employee duty register through Saved OT Registers. Choose Print Preview, then Back to verify the same register opens. Use Home to return to the application dashboard.
6. In Chrome's Network panel, verify the preview's API calls are GET. Close Electron or press Ctrl+C for the browser services. Run the following from the disposable directory and compare the hash with the initial value. Confirm there are no PDF files, then leave the disposable folder. Reconnect the network after the offline run.

```sh
find .runtime -name 'ot-ta.db' -exec shasum -a 256 {} +
find .runtime -iname '*.pdf' -print
cd "$project_dir"
```
