# OT-TA

OT-TA is an offline-first desktop application for digitizing railway employee duty registers and overtime claims. Phase 1 covers Overtime (OT). Phase 2 will add Travelling Allowance (TA). The deployment goal is to let a standard Windows user run the application from a writable pen drive without installing software or developer runtimes.

## Phase 1 scope

- Staff enter employee details manually. Each OT register covers 14 days.
- The application calculates duty hours and progressive duty hours automatically. Maintenance duty is fixed at eight hours. Staff select TR and LAP manually.
- Staff enter train identifiers, stations and timings manually. The local train catalogue can supply identifiers and station details offline. Automatic online train timing retrieval is outside the approved scope.
- Printed registers use A4 landscape paper and English headings. The application automatically saves each printed document to the pen drive. The first row on each subsequent page carries forward progressive duty hours.
- The actual OT calculation rules will be supplied later. OT payment calculation, login, and backup and restore are outside the current scope.

## Technology stack

| Area                         | Tools                                         |
| ---------------------------- | --------------------------------------------- |
| Desktop and packaging        | Electron, Electron Builder                    |
| Backend and storage          | Node.js, TypeScript, Fastify, SQLite          |
| Frontend                     | React, TypeScript, Vite, Material UI          |
| State, forms, and validation | React Context and Hooks, React Hook Form, Zod |
| Testing                      | Postman, Vitest, Playwright                   |
| Development and quality      | npm, Docker, ESLint, Prettier                 |
| Version control and security | Git, private GitHub repository, Gitleaks      |

## Project structure

| Location                                                 | Contents at this step                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `frontend/index.html`, `frontend/src`                    | React entry point, verification page, shared health API service, and styles                                  |
| `backend/src`, `backend/tests`                           | Fastify and Electron entry points, database infrastructure, OT features, and tests grouped by area           |
| `shared/constants`, `shared/types`, `shared/validations` | Public application identity, desktop and OT types, and validation schemas                                    |
| `scripts/security`, `.githooks`                          | Local Gitleaks setup, verification scripts, and Git hooks                                                    |
| `.github/workflows`                                      | Reserved for future CI workflows                                                                             |
| Repository root                                          | One npm manifest and lockfile, one local environment file, and shared build, test, and quality configuration |

The empty OT, TA, database, Electron, train, and print directories are reserved for later steps.

See the [feature-based architecture and complete source tree](docs/architecture.md) for code placement and import conventions.

## Offline operation and Windows deployment

Electron will bundle the desktop runtime. The React UI, local backend, SQLite storage, and print workflow must be usable offline. The local train and station catalogues and manual timing fields remain available offline. Bundle all assets required by the offline workflow.

Keep permanent application data on the pen drive, including the SQLite database and its transaction sidecars, saved print output, and persistent Electron profile data. Resolve the data location from the pen-drive application location and account for drive-letter changes. The Electron Builder portable launcher may extract runtime files to Windows temporary storage. Verify the packaging format against workstation policy and confirm that permanent application data stays on the pen drive.

The owner accepted the Day 2 unpacked Windows x64 build on USB. Final release compatibility still requires confirmation of the target Windows versions and architectures. Test from a writable USB drive under a standard user account with networking disabled and no separately installed developer runtimes.

## Security and privacy

See the [Day 2 security and code quality review](docs/security/day-2-security-review.md) for audit findings, data-handling limits, and release verification.

Keep the common local `.env` backend-only. Never expose backend settings or credentials through Vite client variables, renderer bundles, or generated artifacts. Commit only sanitized environment examples and synthetic fixtures. Keep actual employee details, railway duty records, original register images and documents, credentials, databases, and generated PDFs out of Git, GitHub, and Docker build contexts. Store private and generated material outside the source tree or within the dedicated ignored directories. Exclusion rules match names and paths, so inspect staged changes and run Gitleaks before pushing.

## Development workflow

Use Node.js 24.22.0 from `.nvmrc` and npm 11.19.1 or a compatible npm 11 release. From the repository root, run `npm ci` to install from the root lockfile. Copy `.env.example` to `.env` if the local file is absent. Complete the [local Git security setup](#local-git-security) for each checkout.

| Command                                   | Purpose                                                                                        |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`                             | Start both development servers. Stop both with Ctrl+C.                                         |
| `npm run dev:frontend`                    | Start Vite at `http://127.0.0.1:5173`.                                                         |
| `npm run dev:backend`                     | Start Fastify in TypeScript watch mode at `http://127.0.0.1:4317`.                             |
| `npm run build`                           | Bundle the frontend and compile the backend.                                                   |
| `npm run build:frontend`                  | Write the static frontend bundle to `dist/frontend`.                                           |
| `npm run build:backend`                   | Compile the backend and its shared imports to `dist/backend`.                                  |
| `npm run start:backend`                   | Run the compiled backend from the repository root.                                             |
| `npm run test` / `npm run test:watch`     | Run Vitest once or in watch mode.                                                              |
| `npm run typecheck`                       | Check strict TypeScript across the project and under Node's module resolution for the backend. |
| `npm run lint`                            | Lint the application, tests, and TypeScript tool configuration.                                |
| `npm run format` / `npm run format:check` | Format or check application code, root tool configuration, and this README.                    |

### Local Web Edition

Run `npm run dev` and open [http://127.0.0.1:5173](http://127.0.0.1:5173). It starts Vite and Fastify and creates a Git-ignored `.otta-dev/` workspace on first use. The native development database is stored at `.otta-dev/.runtime/native-db/ot-ta.db` and reused across launches. `npm run dev:backend` uses the same workspace.

To use a separate disposable workspace, launch with `OTTA_NATIVE_WORKSPACE` set to an existing absolute directory. The direct compiled command `npm run start:backend` still requires this explicit setting. The native server rejects the project root as a storage workspace.

The root `.env` holds application identity and development defaults. During native development, Fastify and Vite both bind to `127.0.0.1`. Ports can be overridden in the common environment and must be distinct. Vite reads the validated ports in its server configuration and proxies relative `/api` requests during development. The renderer receives public application name and version from shared constants, and Vite's environment-file loading and prefix-based client exposure are disabled. Fastify uses no CORS plugin and omits request details from logs and unexpected error responses.

The browser uses the existing same-origin `/api` routes for register and duty entry operations, local station and train suggestions, and Print Preview. Use synthetic records in the Web Edition workspace. The development server serves renderer source and shared calculations from scoped directories. SQLite files, portable packages and private configuration are outside the browser's file access. There is no USB database sync.

To enable Web Edition train lookup, place the gateway client access token in `.otta-dev/web-lookup.key` as a single line of text. Use your private file editor and set mode `600` on macOS or Linux. Restart `npm run dev` after provisioning the file. This is the Cloudflare gateway access token. The RailCore API key belongs exclusively on the gateway. Leave the file absent to use manual entry only.

Open the localhost URL printed by Vite, select a duty date, type the train number, and press Enter. Fastify uses the configured token server-side to call the existing private gateway. Use only within the approved personal-use entitlement. The browser supports manual entry and the same Print Preview. **Print** opens the register alone in a new tab and invokes the browser print dialog. If the browser adds its own headers and footers, turn those off in the dialog. **Save PDF** uses a local Chrome or Chromium installation and downloads a copy of the A4 landscape PDF. The server saves new copies in `.otta-dev/printed-documents/OT/` with the same filenames as Desktop Edition. Refresh the preview if the saved register changes before output. **Printed Documents** lists new PDFs by duty period and checks their recorded checksum before opening or downloading. Earlier web PDFs remain available under their original names and have no historical checksum or duty-period metadata. The web history updates after saving and is kept outside Git and Vite file access. USB document history and native Electron printing remain in Desktop Edition.

### API reference and manual Postman acceptance

With the backend running on its default port, send the following requests individually in Postman. Leave Authorization set to **No Auth** and the body empty. A project-specific header is unnecessary. `Accept: application/json` is optional. Both requests have no path parameters, query parameters, or body fields, and the application applies no request schema for these GET requests.

| API                   | Method and local URL                    | Purpose                                                                              | Expected status |
| --------------------- | --------------------------------------- | ------------------------------------------------------------------------------------ | --------------- |
| Health check          | `GET http://127.0.0.1:4317/api/health`  | Confirm the local HTTP application is responding and return its configured identity. | `200 OK`        |
| Unknown route example | `GET http://127.0.0.1:4317/api/unknown` | Verify consistent behavior for an unregistered route.                                | `404 Not Found` |

Expected health response with default configuration:

```json
{
  "status": "ok",
  "application": "OT-TA",
  "version": "0.1.0"
}
```

An unknown route returns:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Route not found."
  }
}
```

An unexpected server failure handled by the application returns HTTP 500:

```json
{
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "An unexpected error occurred."
  }
}
```

Fastify request errors routed through the central handler preserve their 4xx status and use the following JSON. There is no endpoint-specific validation error for the documented bodyless GET request.

```json
{
  "error": {
    "code": "REQUEST_ERROR",
    "message": "The request could not be processed."
  }
}
```

A stopped server results in a connection failure when contacted directly. The health check confirms HTTP availability only. This step has no database or business services to probe.

Codex runs automated frontend service tests and Fastify injection tests. ChatGPT prepares manual API test cases and request data based on this contract. The project owner performs manual Postman testing and acceptance. The project owner completed native and Docker Postman acceptance in the earlier steps. **Step 7 manual Postman regression status: Pending — To be performed by the project owner.**

### Desktop architecture and current limits

The Electron main process creates the application window, controls lifecycle and portable storage, serves compiled assets through `otta://app/index.html`, and handles health plus the 20 allowlisted business IPC channels. The sandboxed CommonJS preload exposes typed methods under `window.otTa`. The React dashboard shares its health status with the Health verification screen. Both use the bridge in desktop mode and the Vite proxy in browser development. See the [main dashboard guide](docs/frontend/main-dashboard.md) and the [OT Dashboard guide](docs/frontend/ot-dashboard.md) and [New OT Register guide](docs/frontend/new-ot-register.md) and [OT Duty Register guide](docs/frontend/ot-duty-register.md) and [Saved OT Registers guide](docs/frontend/saved-ot-registers.md) for local acceptance. Both transports use the same health logic and response schema. Desktop mode runs without an HTTP listener, Vite, a browser, Docker, or internet access once Electron is installed.

| Command                               | Purpose                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx --no install-electron`           | Download the pinned official native Electron binary after `npm ci`, if needed. The first download requires internet access.                       |
| `npm run dev:desktop`                 | Build and launch the desktop app.                                                                                                                 |
| `npm run build:desktop`               | Bundle React and compile Electron's ESM main process and CommonJS preload.                                                                        |
| `npm run start:desktop`               | Launch the already built application.                                                                                                             |
| `npm run dev:desktop -- --otta-smoke` | Open a real window, verify failure and retry through IPC, exercise all 20 business methods against disposable SQLite, verify reopening, and exit. |
| `npm run dev`                         | Run the independent native Vite and Fastify workflow.                                                                                             |

The renderer uses context isolation and sandboxing with Node integration disabled. The main process checks the sender, active main frame, exact application URL, and argument count on each health request. The custom protocol reads only the compiled entry point and approved JavaScript and CSS build assets. The Content Security Policy blocks external resources and inline scripts. Inline styles support Material UI and Emotion. Permissions, downloads, navigation, new windows, and renderer network requests outside the local protocol are denied. The renderer uses a nonpersistent session with caching disabled. There is no application updater, telemetry, or crash-report upload.

### Portable storage and desktop acceptance

Local desktop development stores SQLite under the Git- and Docker-ignored `.runtime/desktop` directory. The unpacked Windows app resolves its storage from the executable directory regardless of the USB drive letter. It checks writability and stops on unsafe or unavailable storage. Windows may retain operating-system-managed execution traces. Close OT-TA before safely ejecting the pen drive.

The project owner passed all 103 Day 2 manual acceptance scenarios across Postman, macOS, and Windows USB. See the [Day 2 manual acceptance report](docs/testing/day-2-manual-acceptance.md) for the accepted scope, portable SQLite checks, and retest conditions. Postman exercises the Fastify REST interface. Desktop mode reaches the same feature services through Electron IPC without an HTTP listener.

## Docker development and testing

Docker is optional for native development and serves only as a development and automated testing environment. The future portable Windows release must run from the pen drive without Docker, Node.js, npm, or administrator privileges on an office computer. Windows packaging and compatibility have yet to be verified.

Start Docker Desktop on macOS and verify that `docker info` can reach the daemon and `docker compose version` reports the Compose plugin. The official Debian Bookworm slim image supplies Node.js 24.22.0 and supports Linux ARM64, so Apple Silicon can build natively. The build uses `npm ci` with the root lockfile and installs Linux dependencies separately from native macOS dependencies. The first build needs registry access.

| Command                 | Purpose                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `npm run docker:build`  | Build the OT-TA development image.                                                        |
| `npm run docker:up`     | Rebuild after source changes and start the service, waiting for the backend health check. |
| `npm run docker:down`   | Stop and remove the OT-TA Compose containers and network.                                 |
| `npm run docker:logs`   | View application logs.                                                                    |
| `npm run docker:status` | View application container and health status.                                             |
| `npm run docker:test`   | Run Vitest in a temporary container without publishing ports.                             |

One non-root service runs Vite and Fastify on a project bridge network. Compose supplies an explicit set of safe values and a Docker-only setting that enables IPv4 listeners inside the container. The Vite proxy still reaches Fastify over container loopback. Docker publishes only these host loopback ports:

| Service  | Host URL                | Container port |
| -------- | ----------------------- | -------------- |
| Frontend | `http://127.0.0.1:5173` | 5173           |
| Backend  | `http://127.0.0.1:4317` | 4317           |

The project scripts give Compose the sanitized `.env.example` for CLI interpolation so the actual root `.env` stays out of Compose and the image. The service has no host mounts. Keep real records, original documents, credentials, generated files, and runtime data outside the build context and image. Only the files listed in `.dockerignore` can enter the build context. Review new application or test files before adding their paths to that list. Rebuild the image after edits. Test with synthetic data.

For manual Docker API acceptance, wait until `npm run docker:status` reports healthy and use the two Postman requests in [the API reference](#api-reference-and-manual-postman-acceptance). The direct health and unknown-route URLs, authorization, request inputs, and JSON responses are identical to native development. While the service is stopped, the host ports are unavailable and Postman should report a connection failure if no other process is bound to them. After restart and a healthy status, the expected responses return to HTTP 200 and HTTP 404 respectively.

If the daemon is unavailable, check whether Docker Desktop is running and inspect the active context using `docker context show`. If either host port is in use, stop the native OT-TA development command before starting Docker or resolve the conflicting listener separately. For an unhealthy service, inspect `npm run docker:logs` and confirm the backend starts. If a file is missing in Docker after an edit, check whether its path is included in `.dockerignore` and rebuild. Use `npm run dev` when developing without Docker.

## Eight-day roadmap

| Day | Planned work                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------- |
| 1   | Establish the scaffold, local Git security, private GitHub connection, and frontend/backend health flow. |
| 2   | Scaffold the Electron desktop shell. Verify SQLite inside Electron and try a Windows package early.      |
| 3   | Build the OT frontend, connect existing REST and IPC adapters, and prepare preview foundations.          |
| 4   | Plan and implement confirmed OT calculations and duty rules.                                             |
| 5   | Integrate and verify confirmed rules, offline operation and manual train timing entry.                   |
| 6   | Add A4 landscape printing, PDF saving on USB, carry-forward and document history.                        |
| 7   | Run automated checks and test the offline workflow and portable package on Windows.                      |
| 8   | Address acceptance findings and prepare the Phase 1 release. Record Phase 2 TA requirements separately.  |

See the [frontend architecture](docs/frontend/architecture.md) and [Day 3 implementation plan](docs/frontend/day-3-development-plan.md) for screen scope, dependencies and acceptance criteria. Later-day sequencing remains subject to owner confirmation.

## Pending decisions

- Confirm OT calculation rules, including edge cases and how TR and LAP affect totals.
- Confirm the required register fields, print layout, and output file naming using sanitized references.
- Select the SQLite integration after testing it inside the bundled Electron runtime.
- Confirm the Windows version and CPU architecture, USB execution policy, packaging format, and access to a representative test computer.
- Define the business requirements for Phase 2 TA.

## Local Git security

The version-controlled pre-commit hook checks staged paths, checks patch whitespace, and scans the staged Git patch with Gitleaks. The pre-push hook checks paths in each outgoing commit tree and scans outgoing history. For an initial push, or when the remote base is unavailable locally, it checks all commit history reachable from the outgoing tip. A ref deletion sends no new commits. A prohibited path, secret finding, missing scanner, or failed required check blocks the operation. The hooks leave the index untouched.

### Setup

On macOS, run `npm run security:setup` from the project root. The script downloads the pinned Gitleaks 8.30.1 release for the Mac's architecture from the official Gitleaks GitHub release, verifies the archive against the published SHA-256 checksum, and installs the binary at `.tools/gitleaks`. It sets the repository-local `core.hooksPath` to `.githooks`. Homebrew and system-wide installation are unnecessary. The setup requires Git, Node.js, npm, curl, shasum, tar, and access to the release assets. For another development platform, obtain the matching binary and published checksum from the official release, verify the download, place the executable at `.tools/gitleaks` in a compatible shell environment, and run `git config --local core.hooksPath .githooks`. The hooks also need Node.js on their PATH.

| Command                       | Purpose                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run security:setup`      | Install the verified scanner locally and activate the hooks for this checkout.                                   |
| `npm run security:check`      | Check all indexed paths and run the staged checks.                                                               |
| `npm run security:staged`     | Check staged paths and patch whitespace, then scan the staged patch.                                             |
| `npm run security:scan`       | Check paths and scan history reachable from local refs.                                                          |
| `sh scripts/security/test.sh` | Exercise clean and unsafe cases with synthetic data in an isolated temporary repository that is removed on exit. |

### Commit and push workflow

1. Keep environment files, keys, tokens, certificates, employee details and identifiers including P.F. numbers, real duty records, original railway documents, SQLite files and sidecars, printed output, runtime data, local profiles and machine settings, logs, dependencies, builds, and scanner binaries and reports outside tracked source.
2. Review the files you intend to stage. Stage explicit paths, then inspect `git diff --cached --name-status` and `git diff --cached` locally. Confirm that every staged file and change is appropriate for the private repository. Keep `.env.example` sanitized with placeholders only.
3. Run `npm run security:check` and resolve any findings before committing. Review the intended outgoing commits and run `npm run security:scan` before pushing. Use the configured private GitHub origin for approved pushes.
4. Review changes to the hooks, ignore rules, and Gitleaks configuration with the same care as application code. Run the isolated test suite when those controls change.

The scanner extends the standard Gitleaks rules and scan output uses redacted summaries without publishing findings or reports. Path exclusions depend on naming and placement. Git patch scanning has limited visibility into binary files and cannot reliably recognize personal details, employee identifiers, original records, or all secrets. Manual review of staged content is mandatory. Git hooks are local to each checkout, so run setup in each clone. Docker exclusion rules apply to build context, and the Docker daemon is needed to verify a live build.

## Windows x64 portable proof of concept

The root Electron Builder configuration packages the existing desktop app as an ASAR with the compiled renderer, Electron entry point and preload, health service, shared modules, and the Zod JavaScript used by the desktop runtime. The verifier checks the actual package against an explicit allowlist and compares packaged application files with the inputs. It rejects unexpected files and verifies the PE architecture, application metadata, and renderer entries. The package contains the Windows Electron runtime. Office computers do not need Node.js, npm, Docker, SQLite, a browser installation, or administrator privileges for OT-TA.

| Command                        | Output in the ignored `packaging-output/` directory    |
| ------------------------------ | ------------------------------------------------------ |
| `npm run package:win`          | Both Windows x64 delivery formats                      |
| `npm run package:win:dir`      | `win-unpacked/OT-TA.exe` with the accompanying runtime |
| `npm run package:win:portable` | `OT-TA-0.1.0-win-x64-portable.exe`                     |

The **unpacked folder is the primary USB format**. Copy the complete folder and retain its `resources`, `locales`, and runtime files. The single-file launcher is an alternative that extracts its runtime into Windows temporary storage before starting the x64 app. Electron Builder uses a 32-bit NSIS launcher around the x64 runtime and adds its standard elevation helper to that payload. OT-TA does not invoke the helper, and the independently built primary unpacked folder excludes it. Permanent application storage uses the unpacked executable folder or the portable launcher folder. The proof of concept creates the `.runtime` infrastructure. `data` and `printed-documents/OT` and `printed-documents/TA` are reserved for future features.

The build targets user-level execution, with signing and automatic publishing disabled for this proof of concept. Office IT may require code signing or allowlisting. Follow SmartScreen, antivirus, application-control policy, and IT instructions. Windows may retain OS-managed history, caches, or security logs for either format.

A build on macOS can verify artifact contents and PE architecture. Windows startup and physical USB acceptance require separate verification. Cross-building may depend on host-compatible Electron Builder tools. Use a native Windows x64 build host or the prepared Windows runner if those tools fail on Apple Silicon.

### Manual Windows acceptance and SQLite smoke test

1. Confirm the Windows version and x64 architecture in **Settings → System → About** and confirm with office IT that the package is permitted.
2. Copy the complete verified unpacked folder onto a writable USB drive. Connect it to the Windows workstation and sign in as a standard user.
3. Launch `OT-TA.exe`. Confirm there is no installer or elevation request, and that OT-TA displays **Backend connected** without developer tools or extra runtimes.
4. Disconnect networking where permitted. Close and relaunch the app and confirm the same screen works offline.
5. Close OT-TA before running the synthetic SQLite smoke check. In PowerShell, change to the application folder on the pen drive and run:

   ```powershell
   if (Test-Path .runtime/session/otta-smoke.json) {
     Remove-Item .runtime/session/otta-smoke.json
   }
   $app = Start-Process -FilePath (Join-Path (Get-Location) 'OT-TA.exe') -ArgumentList '--otta-smoke' -Wait -PassThru
   if ($app.ExitCode -ne 0) { throw "OT-TA smoke failed with exit code $($app.ExitCode)" }
   Get-Content .runtime/session/otta-smoke.json -Raw
   ```

   For the single-file format, substitute its actual launcher filename for `OT-TA.exe`. Expect `arch` to be `x64`, a nonempty `sqlite` version, `rendererIsolated: true`, `retry: "passed"`, and the health response from the API reference. This uses synthetic data, an in-memory SQLite probe, and a disposable business database. The JSON marker is written to the pen drive and can be removed after checking.

6. Inspect the pen-drive `.runtime` directory for application-owned runtime files. Confirm that app-owned permanent storage stays on that drive. Verify that the application exits cleanly, then use Windows **Safely Remove Hardware** before unplugging.
7. Reconnect the drive, launch again, and repeat on a different drive letter or supported computer if available.

Use `Get-FileHash -Algorithm SHA256 -LiteralPath .\OT-TA.exe` to verify the executable against the distributed checksum. For the alternative launcher, hash that executable by its actual filename. An executable checksum covers that file, so keep the complete verified unpacked folder together.

The [Day 2 manual acceptance report](docs/testing/day-2-manual-acceptance.md) records the owner’s completed Windows USB checks for the unpacked x64 application. The HTTP contract is unchanged. Postman tests the separately running Fastify server at `http://127.0.0.1:4317/api/health` and `http://127.0.0.1:4317/api/unknown`. A desktop-only launch uses IPC and leaves those URLs unreachable when Fastify is stopped.

### GitHub Actions Windows build

After an explicitly approved secure commit and push, open **Actions → Windows portable proof of concept → Run workflow**. The workflow uses a Windows x64 hosted runner, the Node.js version from `.nvmrc`, and `npm ci`. It runs quality checks, verifies Gitleaks against its official checksum, scans desktop inputs, inspects the unpacked and extracted portable payloads, and runs both packages on temporary copies. It uploads verified packages as workflow artifacts with five-day retention. It has read-only repository permissions and no release publishing or deployment step.

Private-repository hosted runner time and artifact storage count against the owner's GitHub plan limits and may incur charges. Check the account's usage and budget before dispatching. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## OT database foundation

See the [OT database design and migration guide](docs/database.md) for the complete schema, storage and migration commands, and finalized register and future screen requirements. The existing HTTP and IPC health checks remain independent of SQLite.

## OT register REST API

See the [OT register API contract and Postman examples](docs/ot-register-api.md). The Fastify development server initializes its isolated SQLite database before accepting requests. The desktop executable uses the same register service through secure IPC.

### OT duty entry REST API

See the [duty API contract and synthetic Postman sequence](docs/ot-duty-api.md) for manual duty entry, calendar-day rows, and register protection cases.

### Offline train and station lookup REST APIs

See the [train API](docs/train-api.md) and [station API](docs/station-api.md) for CRUD, paginated search, and synthetic Postman examples. Manual duty entry remains available with an empty lookup cache. Historical duty snapshots retain their recorded names and codes when lookup records change.

### Secure desktop business IPC

The [Electron IPC guide](docs/electron-ipc.md) lists the channels, storage paths, and macOS and Windows acceptance steps.

## OT Register Print Preview

Review saved registers in the read-only A4 landscape preview from the OT Dashboard or an open Duty Register. See the [preview and isolated acceptance guide](docs/frontend/print-preview.md). Printing and PDF generation are pending.

**Printed Documents** shows the document availability notice, disabled filters, and a shortcut to Print Preview. See the [Printed Documents guide](docs/frontend/printed-documents.md).

See the [frontend integration guide](docs/frontend/frontend-integration.md) for the REST and IPC coverage matrix and isolated end-to-end acceptance.
