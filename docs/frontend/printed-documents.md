# Printed Documents

Open **OT Dashboard → View Documents** in the desktop app. Saved PDFs are listed newest first. Search by filename, register ID or duty period, and filter by overlapping duty dates. The list shows the historical register ID and dates, UTC generation time, page count, size and current integrity status. Refresh checks those statuses again.

**View** is available for verified PDFs. It opens the original saved bytes in a restricted offline viewer. **Review Unindexed Files** lists unindexed output and temporary files for inspection. Recovery review is read-only. Reprint is disabled pending validation of native printing from the original PDF. Saved PDF history is desktop-only. **Go to Print Preview**, **Back** and **Home** retain their existing navigation.

## Historical Step 3.9 design and acceptance

The following describes the placeholder before saved PDF history was introduced.

Open **OT Dashboard → View Documents**. The screen uses the approved application shell and theme. It shows **Filter Documents**, **Saved Documents**, and the shared connection status. Month and Year display **All months** and **All years**. The date fields display **DD/MM/YYYY**. All four fields and both filter buttons are disabled and skipped by keyboard Tab navigation. The explanation next to the controls describes when filtering becomes available.

**No printed documents yet** describes the document collection in this release. The page does not inspect connected drives or display saved registers as documents. **Go to Print Preview** opens the existing selector without choosing a register. From that preview, **Back** returns to Printed Documents. From Printed Documents, **Back** returns to the OT Dashboard and **Home** returns to the main dashboard. Preview routes from the OT Dashboard and an open register retain their existing behavior.

The three files in `frontend/src/modules/ot/printed-documents/` are `printed-documents-page.tsx`, `document-filters.tsx`, and `printed-documents.test.ts`. Navigation state stays in memory. Printed Documents uses the shared health status and performs no business requests. Print Preview uses its existing read-only REST and Electron IPC operations. The page is available offline in Electron at `otta://app/index.html`.

Day 6 will address PDF generation, storage, retrieval, opening and reprinting. Metadata, filenames, filtering by duty period or generation date, and deletion policy remain pending. Original Image 2 comparison and final print layout also remain pending.

### Step 3.9 owner acceptance

The owner approved the design with **18/18** checks passed, zero failed, blocked or pending, and no additional feedback. Cumulative owner-reported manual acceptance is **285/285**. Actual document operations remain deferred until Day 6.

1. Printed Documents opens successfully — Passed.
2. Approved theme and readable layout — Passed.
3. All six document filter controls remain disabled — Passed.
4. DD/MM/YYYY date placeholders — Passed.
5. Correct empty documents state without fabricated records — Passed.
6. Day 6 availability notice and connection status — Passed.
7. Go to Print Preview works — Passed.
8. No arbitrary register is preselected — Passed.
9. Select and preview an existing register — Passed.
10. Print and Save PDF remain disabled — Passed.
11. Back returns from Print Preview to Printed Documents — Passed.
12. Back to OT Dashboard and Home navigation work — Passed.
13. Existing Dashboard and Duty Register preview routes work — Passed.
14. Keyboard accessibility — Passed.
15. Responsive layout without unintended horizontal scrolling — Passed.
16. Offline Electron Printed Documents workflow — Passed.
17. No PDF or document output is created — Passed.
18. Existing saved register information remains unchanged — Passed.

### Step 3.9 verification

Native and Docker each passed **284/284**, including both new page-rendering tests and all 282 existing tests. Database regression passed **15/15**. Real Chrome verified navigation from the dashboard, keyboard focus, the disabled controls and the saved-register preview. It also checked four viewport sizes at 100%, 125% and 150% simulated browser content zoom. Physical Windows scaling remains scheduled for Step 3.12.

Real macOS Electron verified the same Printed Documents to Print Preview workflow while HTTP and HTTPS were blocked. The existing business IPC smoke passed **20/20**. The browser made no business requests on Printed Documents, and Print Preview used GET requests only. The isolated SQLite file in Chrome and the synthetic business records in Electron were unchanged by the workflow. No PDFs were generated. Owner database and migration fingerprints matched their starting values.

Git and Docker exclude printed output directories. The three explicitly named files under the feature source directory are eligible for Git and the Docker test build.

### Historical isolated owner acceptance

Use a fresh disposable copy for each mode. The existing dependencies in the project are linked into the copy. Run from the project root. Set `fixture_mode=native` for Chrome or `fixture_mode=desktop` for Electron.

```sh
project_dir="$PWD"
documents_dir="$(mktemp -d /tmp/otta-documents-acceptance.XXXXXX)"
cp -R frontend backend shared package.json tsconfig*.json vite.config.ts "$documents_dir/"
ln -s "$project_dir/node_modules" "$documents_dir/node_modules"
cd "$documents_dir"
fixture_mode=native
OTTA_FIXTURE_MODE="$fixture_mode" node --import tsx --input-type=module <<'JS'
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { initializeDatabase } from './backend/src/database/connection.ts';
import { createRegisterService } from './backend/src/modules/ot/register/register.service.ts';

const dir = process.env.OTTA_FIXTURE_MODE === 'desktop'
  ? '.runtime/desktop/data' : '.runtime/native-db';
mkdirSync(dir, { recursive: true });
const file = resolve(dir, 'ot-ta.db');
const db = initializeDatabase(file);
try {
  const record = createRegisterService(db).create({
    periodFrom: '2026-12-01',
    employeeName: 'TEST Printed Documents',
  });
  console.log('Synthetic database', file, 'returned register ID', record.id);
} finally {
  db.close();
}
JS
find .runtime -name 'ot-ta.db' -exec shasum -a 256 {} +
```

For Chrome, start `BACKEND_PORT=14317 FRONTEND_PORT=15173 npm run dev` and open [local OT-TA](http://127.0.0.1:15173). The isolated database is `.runtime/native-db/ot-ta.db`. For Electron, disconnect network access and run `npm run dev:desktop` from the desktop fixture copy. Its isolated database is `.runtime/desktop/data/ot-ta.db`.

1. Choose **Open OT → View Documents**. Check the heading, empty-state icon and text, health status, and Day 6 notice. Confirm that the fixture register does not appear as a document.
2. Use Tab to move through **Back**, **Home**, and **Go to Print Preview**. Confirm visible focus and that all six filter controls are skipped. Confirm the disabled date fields display **DD/MM/YYYY**.
3. Press Enter on **Go to Print Preview**. Confirm that the selector starts empty. Choose **01/12/2026 – 14/12/2026 · TEST Printed Documents** and select **Load Preview**. Verify the paper shows the synthetic employee, and **Print** and **Save PDF** are disabled. The setup command above printed the actual returned register ID for checking the corresponding REST GET in Chrome.
4. Use **Back** twice to return to Printed Documents and then the OT Dashboard. Reopen Printed Documents and use **Home** to return to the main dashboard. Repeat the flow offline in Electron.
5. In Chrome, check 100%, 125% and 150% zoom. At narrow widths, the filters wrap within their panel and the page may scroll vertically. Tab to each active control and confirm the page stays within the window horizontally.
6. In Chrome's Network panel, confirm there are no business requests on Printed Documents and that the preview calls use GET. Close Electron or press Ctrl+C for the browser services. Compare the database hash with the initial hash and confirm no PDFs were created. Electron may initialize its existing empty runtime directories at startup. Leave the disposable copy and reconnect the network after the offline run.

```sh
find .runtime -name 'ot-ta.db' -exec shasum -a 256 {} +
find .runtime -iname '*.pdf' -print
cd "$project_dir"
```
