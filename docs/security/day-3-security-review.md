# Day 3 security and code-quality review

Step 3.12 owner-reported physical Windows USB acceptance was **30/30**. Windows version was **Other or unknown**. Additional feedback was **None**. Cumulative owner-reported manual acceptance is **334/334**. Those results apply to the original Step 3.12 bundle. The review identified one frontend correction and produced a separate Windows candidate. The owner approved Step 3.13 and the corrected Windows build after **10/10** targeted physical retest checks passed, with no additional feedback. Day 3 owner-reported manual acceptance is **241/241**. Cumulative manual acceptance is **344/344**.

## Findings by severity

| Severity                           | Finding                                                                                                                                        | Disposition                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical and high                  | No findings in the npm audits, secret scans, or reviewed Day 3 changes                                                                         | Scoped result for these checks                                                                                                                                                     |
| Moderate, application integrity    | A Saved OT Registers detail response with a valid schema but a different ID could open an editor or reconciliation view for the wrong register | Corrected. The selected card's ID must match before the response is displayed or editing is enabled. Chrome regression exercises this through live REST and a synthetic IPC bridge |
| Moderate, development availability | One minimatch advisory accounts for six npm entries in Electron Builder and its transitive tooling                                             | Open. Separate owner approval is required for a dependency change                                                                                                                  |
| Release considerations             | Unsigned Windows executable, plaintext local SQLite by design, and an existing renderer chunk-size warning                                     | Use the approved USB and standard Windows account policy. Dependency remediation and renderer optimization remain separate decisions                                               |

The Saved-register regression supplied a schema-valid response belonging to another synthetic register. Before the change, the expected error was absent and the editor used the returned record as its save target. The fix reuses the existing generic error and Retry path. The regression checks that the editor is absent on mismatch, no write goes to the unrelated ID, and Retry opens the intended register.

## Secrets, exclusions and Git hooks

Gitleaks 8.30.1 passed local ref history, the tracked-path and staged gate, full contents of modified and Git-eligible untracked files, and extracted application content. The candidate review covered source, tests, fixtures, configuration and Markdown. Employee and identifier examples are synthetic. The candidate list contains reviewed source, tests, configuration and documentation.

Git ignores private environment files, tools, runtime data, employee records, original railway material, generated PDFs, printed output, SQLite and sidecars, logs, private local configuration, and packaging artifacts. Docker defaults to an empty context with source-file allowlists. Exactly three named files under `frontend/src/modules/ot/printed-documents/` are exceptions to the printed-output exclusions in Git and Docker. Other files there, including dummy database sidecar, PDF and local config paths, remain excluded. An offline inspection of the built Docker image confirmed the exact three files and the absence of sampled private or generated artifact categories. The Windows package separately uses a compiled runtime allowlist.

Both executable hooks are selected by repository-local `core.hooksPath=.githooks`. The isolated security script exercised a clean synthetic commit, a simulated clean outgoing ref, rejected paths and staged and outgoing secrets, missing scanner, invalid scanner configuration and formatting rejection. Fixtures used a separate temporary repository. No staging, commit or transport was performed in the project repository.

## Electron, packaged application and storage

- The BrowserWindow uses sandboxing, context isolation, disabled Node integration, web security, disabled DevTools and disabled insecure content. The preload exposes explicit business methods through the context bridge. IPC checks the exact WebContents, main frame and authorized renderer URL. Shared schemas validate input and success payloads. The renderer enforces the result discriminator and validates payloads and error envelopes.
- The protocol serves a small GET-only asset allowlist with resolved-path containment, CSP, no MIME sniffing and no cache. CSP limits scripts and supporting assets to the app and prevents connections, frames and form submission. Inline styles support the UI library. Navigation, child windows, redirects, permissions and downloads are blocked. The desktop transport fails closed when its bridge is absent or rejected.
- The Day 3 renderer uses escaped React content. The code review found no raw HTML insertion or persistent browser storage for records. Startup and application errors use bounded messages. The diagnostic output is restricted to synthetic smoke data and runtime metadata.
- Direct USB launch uses the executable location as storage root. The existing single-file launch path accepts the launcher-supplied portable directory. Storage validates the root, descendant paths and writability and rejects unsafe filesystem entries. SQLite lives beside the executable and is closed during normal shutdown. There is no recovery path that silently chooses host storage. Windows may retain its own operating-system traces.
- The original Windows archive and rebuilt candidate contain the Electron runtime and compiled application allowlist. Development tooling, development databases, secrets, original documents and project test sources are excluded. The standalone diagnostic smoke is intentional.

## Dependency audit

The full audit returned six moderate entries and the production audit returned zero. All six entries trace to [GHSA-g3hv-75wg-m249 / CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249). The affected minimatch range is `>=7.0.0 <11.0.1`. The advisory describes resource exhaustion if untrusted glob expressions reach the vulnerable preprocessing with optimization level 2 or higher. The project uses checked-in package file patterns. The inspected Windows file matcher uses `dot: true` without requesting that optimization level. The universal helper relates to macOS merge tooling. No employee, REST or IPC input reaches these build patterns.

| npm entry                         | Installed version | Dependency path and exposure                                                                                                                              |
| --------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| minimatch                         | 10.2.6 and 9.0.9  | `electron-builder → app-builder-lib → minimatch` and `electron-builder → app-builder-lib → @electron/universal → minimatch`. Two affected dev-only copies |
| app-builder-lib                   | 26.18.0           | Directly under Builder and reused by its target tools. Development-only file collection and packaging                                                     |
| @electron/universal               | 2.0.3             | Under app-builder-lib. Carries the 9.x copy. macOS universal packaging                                                                                    |
| dmg-builder                       | 26.18.0           | Builder's macOS target reuses app-builder-lib                                                                                                             |
| electron-builder-squirrel-windows | 26.18.0           | Under app-builder-lib and reuses it. Squirrel is outside the selected unpacked Windows target                                                             |
| electron-builder                  | 26.18.0           | Direct development dependency above both paths                                                                                                            |

The six entries are moderate and share the same advisory and conditions. None of the affected tools or their minimatch copies is present in the shipped Windows ASAR. The lint copy is 11.0.9 and the older 3.x and 5.x copies fall outside this advisory's affected range.

The upstream fix starts at [minimatch 11.0.1](https://github.com/isaacs/minimatch/releases/tag/v11.0.1). Prefer an owner-approved supported Electron Builder update that resolves both transitive paths. If an interim override is considered, scope it to the two affected edges and first evaluate it in a disposable copy. Both parents currently declare older minimatch majors, so the override could change glob behavior, the package allowlist, or cross-platform artifacts. npm's suggested Electron Builder 25.1.0 is a major downgrade from the installed baseline. Avoid the forced downgrade. With approval, re-run both audits, regression suites, Windows unpacked and portable package validation, and physical acceptance after any dependency change.

## Renderer bundle

The corrected candidate emits `index-D7gFJUHY.js` at **733,381 bytes** minified, **225,489 bytes** with Node's default gzip and **190,266 bytes** with default Brotli. Vite reports **227.45 kB gzip** using its own settings. The accompanying stylesheet is **74 bytes** raw, **87 bytes** with gzip and **68 bytes** with Brotli.

Rolldown's module attribution identifies React DOM (~537 kB), Material UI (~415 kB), Zod (~160 kB), OT-TA source (~153 kB), React Hook Form (~97 kB), and MUI System (~84 kB) as the largest groups. These are rendered module lengths measured before whole-chunk minification and should not be added to estimate delivered bytes. The largest individual inputs are React DOM's production client, React Hook Form, Zod's core schemas, and MUI autocomplete.

The renderer loads the entry locally from ASAR, so gzip and Brotli sizes describe compression potential. They are not the bytes executed by Electron. Larger eager code raises parse, initialization and memory costs, particularly on slower Windows hardware and USB media. This review measured build output and module attribution. It did not measure cold launch, parse timings or renderer memory on physical Windows.

Keep the warning visible. There is no measured startup requirement breach. If physical profiling shows a problem, compare a baseline with lazy loading of rarely used OT screens and advanced forms. Test local chunk resolution under `otta://app/`, CSP and the executable archive allowlist, and measure both first launch and first use of deferred screens. Do not raise the warning threshold or add bundle restructuring in this milestone.

## Regression and Windows candidate

| Verification         | Result                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| Native and Docker    | 289/289 each                                                                                                 |
| SQLite               | 15/15. Both owner database files and the initial migration matched their starting hashes                     |
| Frontend runtime     | Live REST and synthetic IPC renderer suites passed, including the new Saved register mismatch test           |
| Real macOS Electron  | 20/20 business IPC operations, renderer isolation, health retry and SQLite reopen                            |
| Quality and security | TypeScript, ESLint, Prettier, browser and desktop builds, Gitleaks, and isolated hook rejection tests passed |
| Windows package      | PE32+ x64, unsigned, 376,367,640 bytes total, and 151 verified ASAR entries                                  |

Rebuild from the repository root with `npm run package:win:dir -- --config.directories.output=packaging-output/day-3-step-3.13`. Use a new output directory for a subsequent build. The rebuilt executable is `packaging-output/day-3-step-3.13/win-unpacked/OT-TA.exe`. Its SHA-256 is `5d18f1492f4b317febd0a5114a0a03242edcf1cab605cdd8e869b3de24cf6c6e`. The sibling `SHA256SUMS.txt` verifies the complete shipped folder. The original Step 3.12 and new Step 3.13 file manifests both verified.

The targeted Windows retest instructions used a fresh USB folder and two synthetic registers. Open Saved OT Registers, edit the first card and confirm its header and displayed ID are the intended record. Save a distinctive designation and verify it appears on the first register only. Reopen both registers after restarting the candidate offline and verify their identities and values. The wrong-ID fault itself is covered by the automated synthetic renderer regression. The owner-approved Step 3.12 bundle remains available.

No other production code was changed during this review. TypeScript and ESLint checks passed. Review of request locks, read-only reconciliation, stale-result guards and resource cleanup identified no further correction for this milestone.

## Git eligibility inventory

Recommended candidates for Step 3.14 are listed below. The project index remains empty. Review this inventory again at staging approval, especially if the working tree changes.

### Modified source and tests

- `backend/src/electron/smoke.ts`
- `frontend/src/App.tsx`
- `frontend/src/pages/verification/verification-page.tsx`
- `frontend/src/services/business-transport.test.ts`
- `frontend/src/services/business-transport.ts`
- `frontend/src/styles/application.css`
- `frontend/src/styles/theme.ts`

### New application source, fixtures and tests

- `frontend/src/components/common/civil-fields.tsx`
- `frontend/src/components/common/common.test.ts`
- `frontend/src/components/common/confirmation-dialog.tsx`
- `frontend/src/components/common/connection-feedback.tsx`
- `frontend/src/components/common/feedback.tsx`
- `frontend/src/components/common/module-card.tsx`
- `frontend/src/components/common/page-heading.tsx`
- `frontend/src/layouts/application-layout.tsx`
- `frontend/src/modules/home/home-page.tsx`
- `frontend/src/modules/home/home.test.ts`
- `frontend/src/modules/ot/dashboard/ot-dashboard-page.tsx`
- `frontend/src/modules/ot/dashboard/ot-dashboard.test.ts`
- `frontend/src/modules/ot/duty-entry/daily-duty-data.ts`
- `frontend/src/modules/ot/duty-entry/daily-duty-dialog.tsx`
- `frontend/src/modules/ot/duty-entry/daily-duty.test.ts`
- `frontend/src/modules/ot/duty-entry/duty-entry-dialog.tsx`
- `frontend/src/modules/ot/duty-entry/duty-fields.tsx`
- `frontend/src/modules/ot/duty-entry/duty-form-data.ts`
- `frontend/src/modules/ot/duty-entry/duty-form.test.ts`
- `frontend/src/modules/ot/duty-entry/duty-table.tsx`
- `frontend/src/modules/ot/print-preview/preview-register-selector.tsx`
- `frontend/src/modules/ot/print-preview/print-preview-page.tsx`
- `frontend/src/modules/ot/print-preview/print-preview.test.ts`
- `frontend/src/modules/ot/print-preview/register-paper-preview.tsx`
- `frontend/src/modules/ot/printed-documents/document-filters.tsx`
- `frontend/src/modules/ot/printed-documents/printed-documents-page.tsx`
- `frontend/src/modules/ot/printed-documents/printed-documents.test.ts`
- `frontend/src/modules/ot/register/duty-register-page.tsx`
- `frontend/src/modules/ot/register/new-register-page.tsx`
- `frontend/src/modules/ot/register/register-details.tsx`
- `frontend/src/modules/ot/register/register-edit-dialog.tsx`
- `frontend/src/modules/ot/register/register-form-data.ts`
- `frontend/src/modules/ot/register/register-form.test.ts`
- `frontend/src/modules/ot/register/register-mutation.ts`
- `frontend/src/modules/ot/saved-registers/register-delete-dialog.tsx`
- `frontend/src/modules/ot/saved-registers/saved-register-query.ts`
- `frontend/src/modules/ot/saved-registers/saved-registers-page.tsx`
- `frontend/src/modules/ot/saved-registers/saved-registers.test.ts`
- `frontend/src/navigation/navigation-actions.tsx`
- `frontend/src/navigation/screens.ts`
- `frontend/src/services/use-backend-connection.ts`
- `frontend/src/styles/colors.ts`
- `frontend/src/utils/civil-format.test.ts`
- `frontend/src/utils/civil-format.ts`
- `scripts/testing/frontend-runtime.mjs`

### Documentation

- `README.md`
- `docs/architecture.md`
- `docs/frontend/architecture.md`
- `docs/frontend/day-3-development-plan.md`
- `docs/frontend/frontend-integration.md`
- `docs/frontend/main-dashboard.md`
- `docs/frontend/new-ot-register.md`
- `docs/frontend/ot-dashboard.md`
- `docs/frontend/ot-duty-register.md`
- `docs/frontend/print-preview.md`
- `docs/frontend/printed-documents.md`
- `docs/frontend/saved-ot-registers.md`
- `docs/frontend/theme-and-components.md`
- `docs/security/day-3-security-review.md`
- `docs/testing/day-3-frontend-testing.md`
- `docs/testing/day-3-windows-acceptance.md`

### Configuration

- `.dockerignore`
- `.gitignore`

Deleted files: none.

Total eligible files reviewed: **70**. Keep runtime, secrets, private records, original forms, generated files, local tools and Windows outputs excluded.

The starting and ending revision is `00f86a16d5920615edd0756305307dfeca4e8123`, matching local `origin/main`. Step 3.14 requires owner approval. The corrected Windows candidate passed its targeted physical retest. The development dependency advisory and renderer chunk-size warning remain deferred. Dependency changes need separate approval.
