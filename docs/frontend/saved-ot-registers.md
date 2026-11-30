# Saved OT Registers

From **Open OT → View Registers**, the app loads the first unfiltered page through the existing Register adapter. Cards show the DD/MM/YYYY period, supplied employee name or a truthful empty-name label, and the saved reporting month and year. Backend ordering is latest period start first, with descending ID as the tie-breaker. Details and duties are fetched only when needed, never for every card.

Month and year may be entered independently or together. **From Date** and **To Date** support either bound or an inclusive range. **Apply Filters** uses the shared validation and sends only the supported query fields to the existing REST or IPC list. The backend matches overlapping periods. For example, 25/01/2026–07/02/2026 appears for February 2026, and 20/12/2026–02/01/2027 appears for January 2027. Cards retain the stored starting month and year. Invalid or reversed dates stay in the filter form with a readable error. **Reset Filters** returns to page one of the full list.

Pagination uses the server default of 20. The page indicator reports the actual total. Refresh retains the applied query. Stale responses are ignored, and an out-of-range page after deletion reloads the last valid page. The screen distinguishes loading, an empty database, no filter matches, and a failed read with Retry.

**Open Register** passes the returned ID in memory to the existing Duty Register. Back returns to the saved list with its applied filters and page, and reloads current data. Back from the list returns to OT Dashboard. Home returns to the app dashboard. **New Register** reuses the existing creation form and returns to the same list context on Back. Creating through the OT Dashboard keeps its original Back behavior. Browser and desktop navigation do not change the renderer URL or use persistent browser storage.

**Edit** loads the full current record and reuses the six-field register header editor. Nullable values, Unicode and leading zeros are preserved. A period conflict keeps the draft open. An unconfirmed PATCH can be reviewed with **Refresh saved register and close editor**, which reads and displays the current record without resending the update.

**Delete** first opens a Cancel-first confirmation showing the employee and period. Confirming sends DELETE without cascade confirmation. If the backend reports saved duties, a second Cancel-first dialog requires explicit **Delete Register and Duties**. The existing transaction handles the cascade. Confirmed success refreshes the list. Modal and submission guards serialize conflicting changes. An uncertain DELETE offers **Check register** through a read-only GET. Absence does not establish which operation removed the register. The app does not replay the mutation.

The feature lives under `frontend/src/modules/ot/saved-registers/` in `saved-registers-page.tsx`, `saved-register-query.ts`, `register-delete-dialog.tsx`, and `saved-registers.test.ts`. It uses the existing Register adapter, persisted SQLite records and restricted Electron preload. The approved 14-column Duty Register is reused. See [Print Preview](print-preview.md) for the separate read-only selection flow.

## Step 3.7 owner acceptance

The owner approved the Saved OT Registers design with 37/37 checks passed, zero failed, blocked or pending, and no additional feedback. Cumulative owner-reported manual acceptance is **235/235**.

1. Saved OT Registers opens successfully — Passed.
2. Approved theme and readable layout — Passed.
3. DD/MM/YYYY date formatting — Passed.
4. Saved registers display actual information — Passed.
5. Latest duty period appears first — Passed.
6. Month-only filtering — Passed.
7. Year-only filtering — Passed.
8. Combined month and year filtering — Passed.
9. Cross-month register filtering — Passed.
10. Cross-year register filtering — Passed.
11. Inclusive date-range filtering — Passed.
12. From Date and To Date independently — Passed.
13. Invalid date-range validation — Passed.
14. Reset Filters — Passed.
15. Pagination and page navigation — Passed.
16. No matching registers state — Passed.
17. Open correct saved register — Passed.
18. Existing duty entries are preserved — Passed.
19. Continue adding or editing duties — Passed.
20. Back restores filters and page — Passed.
21. Edit Register Details — Passed.
22. Period-conflict protection — Passed.
23. New Register navigation — Passed.
24. Unsaved-changes protection — Passed.
25. Cancel initial deletion — Passed.
26. Confirm empty-register deletion — Passed.
27. Second confirmation for populated register — Passed.
28. Cancel populated-register deletion — Passed.
29. Confirm populated-register deletion — Passed.
30. Unrelated records remain unaffected — Passed.
31. Pagination recovery after deletion — Passed.
32. Refresh saved registers — Passed.
33. Loading, error and retry behavior — Passed.
34. Keyboard accessibility — Passed.
35. Responsive layout — Passed.
36. Offline Electron register management — Passed.
37. Persistence after reopening SQLite — Passed.

## Exact isolated owner acceptance

Use a fresh disposable copy for each browser or desktop run. These commands create only synthetic records in the new directory. Run them from the repository root. Choose `fixture_mode=native` for browser or `fixture_mode=desktop` for Electron.

```sh
project_dir="$PWD"
saved_test_dir="$(mktemp -d /tmp/otta-saved-acceptance.XXXXXX)"
cp -R frontend backend shared package.json tsconfig.json tsconfig.backend.json tsconfig.desktop.json vite.config.ts "$saved_test_dir/"
ln -s "$project_dir/node_modules" "$saved_test_dir/node_modules"
cd "$saved_test_dir"
fixture_mode=native
OTTA_FIXTURE_MODE="$fixture_mode" node --import tsx --input-type=module <<'JS'
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { initializeDatabase } from './backend/src/database/connection.ts';
import { createRegisterService } from './backend/src/modules/ot/register/register.service.ts';
import { createDutyService } from './backend/src/modules/ot/duty-entry/duty.service.ts';

const root = process.env.OTTA_FIXTURE_MODE === 'desktop' ? '.runtime/desktop/data' : '.runtime/native-db';
mkdirSync(root, { recursive: true });
const db = initializeDatabase(resolve(root, 'ot-ta.db'));
try {
  const register = createRegisterService(db);
  const fixtures = [
    ['Empty', '2026-12-01'], ['Populated', '2026-11-15'], ['Unrelated', '2026-11-01'],
    ['Cross Month', '2026-01-25'], ['Cross Year', '2026-12-20'], ['Draft', '2026-10-01'],
  ];
  for (const [label, periodFrom] of fixtures) {
    const saved = register.create({
      periodFrom,
      ...(label === 'Draft' ? {} : { employeeName: 'Synthetic ' + label }),
      ...(label === 'Populated' ? { pfNumber: '000123' } : {}),
    });
    console.log(label, 'register ID', saved.id);
    if (label === 'Populated') {
      const entry = createDutyService(db).create(saved.id, {
        dutyType: 'TRAIN_DUTY', dutyDate: '2026-11-15', trainNumber: '00042',
        rows: [{ dutyDate: '2026-11-15' }],
      });
      console.log('Populated duty ID', entry.id, 'row ID', entry.rows[0].id);
    }
  }
  for (let i = 1; i <= 16; i++) register.create({
    periodFrom: '2025-01-' + String(i).padStart(2, '0'), employeeName: 'Synthetic Filler ' + i,
  });
} finally { db.close(); }
JS
```

For browser mode run `FRONTEND_PORT=15173 BACKEND_PORT=14317 npm run dev` and open `http://127.0.0.1:15173/`. The database is `$saved_test_dir/.runtime/native-db/ot-ta.db`. Stop with Ctrl+C. For desktop mode choose `fixture_mode=desktop` **before** running the fixture command in a fresh copy, then run `npm run dev:desktop`. The database is `$saved_test_dir/.runtime/desktop/data/ot-ta.db`. Quit or close the app when finished. Record the actual IDs printed by the fixture. The cards and duty page can also identify a register by its date and name.

1. Open OT and choose **View Registers**. Verify that Synthetic Cross Year is first, the draft stays accessible, and Next shows page two. Open a filler on page two, then use Back to confirm page restoration.
2. Try February, 2027, and January with 2027. February finds Synthetic Cross Month. Both 2027 queries find Synthetic Cross Year. Apply **01/02/2026** as both date bounds to find Synthetic Cross Month. Try reversed dates to verify validation, and year **1999** for the filtered empty state. Reset.
3. Filter November 2026. Open Synthetic Populated and verify row **00042** and the 14-column register. Add train **00055** on **15/11/2026** if testing continued entry. That creates an additional synthetic duty. Back should retain November 2026.
4. Edit Synthetic Populated. Attempt **16/11/2026** and confirm the conflict. Restore **15/11/2026**, change the name to **Synthetic Edited**, and save. This updates the synthetic header and retains P.F. **000123**.
5. Reset filters. For Synthetic Empty, verify Cancel first and cancel once, then explicitly confirm to permanently delete that empty register. For Synthetic Populated confirm the initial prompt, cancel the stronger warning, and reopen it to confirm the duties remain. Repeat and explicitly select **Delete Register and Duties** to permanently delete that synthetic register, duties and associated rows. Verify Synthetic Unrelated remains.
6. Refresh, restart the isolated app or server and reopen the list. Confirm the remaining records persist. Tab to each action, observe keyboard focus, and repeat layout checks at 100%, 125% and 150% zoom. Repeat with the offline Electron copy. Physical Windows scaling verification remains Step 3.12.

## Verification results

Native and Docker each passed **277/277**, retaining all 265 baseline tests and adding 12. Database regression passed **15/15**. Chrome verified real server ordering and overlap filters, stale-response protection, two-page navigation and recovery from a deleted last-page item, filtered Back navigation, creation from Saved Registers, opening an externally deleted target, period conflicts, two-step deletion, lost-response reconciliation, and persistence after restarting Fastify. The layout passed four requested viewport sizes at 100%, 125% and 150% content zoom.

Real macOS Electron verified listing, server pagination, overlap filters, reopening, header editing, period conflict, empty and populated deletion, and SQLite reopening. The workflow passed with HTTP and HTTPS blocked, using the exact authorized renderer URL. All **20 business IPC operations**, health retry and renderer isolation passed. TypeScript, ESLint, Prettier, builds and Gitleaks passed. The production audit reported zero vulnerabilities. The six existing moderate development-tool findings and the non-blocking Vite chunk warning remain.
