# Day 2 security and code quality review

Step 2.10 reviewed the working tree and local Git history, the development and desktop runtimes, and the owner-accepted Windows package. Native and Docker regression passed. No private data or credentials were found in the reviewed candidate files. The six moderate npm findings remain open in development tooling. The project owner confirmed private repository visibility during Step 2.11.2.

## Dependency audit and proposed remediation

The production npm audit reported zero findings. The full audit reported six moderate entries associated with one availability advisory, [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249). It affects `minimatch` versions `>=7.0.0 <11.0.1`. Version 11.0.1 is the first patched release. npm reports five affected parent packages in addition to the vulnerable package.

| Package                           | Installed        | Relationship                  | npm audit range                                       |
| --------------------------------- | ---------------- | ----------------------------- | ----------------------------------------------------- |
| electron-builder                  | 26.18.0          | Direct development dependency | `19.25.0 \|\| 24.13.4-alpha.0 - 25.0.6 \|\| >=25.1.2` |
| app-builder-lib                   | 26.18.0          | Transitive                    | `>=24.13.4-alpha.0`                                   |
| dmg-builder                       | 26.18.0          | Transitive                    | `24.13.4-alpha.0 - 25.0.6 \|\| >=25.1.2`              |
| electron-builder-squirrel-windows | 26.18.0          | Transitive                    | `24.13.4-alpha.0 - 25.0.6 \|\| >=25.1.2`              |
| @electron/universal               | 2.0.3            | Transitive                    | `1.5.0 \|\| 2.0.0 - 3.0.3`                            |
| minimatch                         | 10.2.6 and 9.0.9 | Two transitive copies         | `>=7.0.0 <11.0.1`                                     |

The installed paths are `ot-ta → electron-builder → app-builder-lib → minimatch@10.2.6` and `ot-ta → electron-builder → app-builder-lib → @electron/universal → minimatch@9.0.9`. Both paths are also reached through `electron-builder → dmg-builder → app-builder-lib`. The deduplicated tree adds back-edges from `app-builder-lib → dmg-builder → app-builder-lib` and `app-builder-lib → electron-builder-squirrel-windows → app-builder-lib`. The lint toolchain's minimatch 11.0.9 and the older 3.x and 5.x copies are outside this advisory range.

Electron Builder is installed for local builds and GitHub Actions. Its matcher consumes repository packaging patterns and uses `dot: true`. The inspected macOS universal merge code passes `matchBase: true` and is outside the Windows target path. Neither call site requests the optimization level cited by the advisory. The project provides checked-in packaging patterns and has no path from employee records or runtime requests to those patterns. The potential exposure is build availability if affected tooling processes untrusted patterns. The packaging verifier confirmed that the distributed app contains neither the affected tooling nor its minimatch copies.

The npm registry's latest Electron Builder was 26.18.0. The 26.18.1 v26 release still uses `app-builder-lib` with `minimatch ^10.2.5` and `@electron/universal 2.0.3`. The 27.0.0-alpha.15 branch changes the universal dependency to `^3.0.6` but still declares `minimatch ^10.2.5` in app-builder-lib. No reviewed supported upgrade resolves both copies. Prefer a supported upstream fix when available. The forced npm suggestion targets Electron Builder 25.1.0 and would regress the packaging baseline.

If an interim fix is approved, evaluate this narrowly scoped override in an isolated copy and regenerate only the lockfile changes needed for the two edges:

```json
{
  "overrides": {
    "app-builder-lib": {
      "minimatch": "11.0.9",
      "@electron/universal": {
        "minimatch": "11.0.9"
      }
    }
  }
}
```

The installed 11.0.9 copy supports the pinned Node major. Its CommonJS API, matcher classification and matching results agreed with the two installed versions on representative benign packaging patterns. Both overrides cross the parent's declared major range. That check establishes call-site compatibility for the sampled patterns, and install, audit and packaging compatibility remain to be verified after approval. Re-run clean npm install, dependency tree and both audits, lint and tests, Windows x64 unpacked and portable payload builds, artifact allowlist and private-data scans, manifest checks, and packaged smoke on Windows. Repeat physical USB acceptance for any rebuilt release before distribution.

## Git, privacy, and secrets

Reviewed tracked source and eligible untracked changes, including docs, config, fixtures and transport code. Employee-name and identifier examples were synthetic, and the example env contains public development defaults. Private records, originals, credentials, local config, runtime databases and sidecars, PDFs, logs, tools and package outputs were excluded. Added narrow Git ignore coverage for standalone EXE/MSI files and SQL dumps while preserving migrations. The Docker build keeps its existing explicit allowlist.

Gitleaks 8.30.1 passed the tracked-path/staged gate and all local ref history. A separate redacted scan covered Git-eligible regular files, including modified and untracked candidates and ignored build inputs selected for packaging verification. Ignored private runtime directories were excluded. The local setup verifies the published archive checksum and the hook checks the active scanner version. The executable pre-commit and pre-push hooks are selected through repository-local `core.hooksPath=.githooks`. Direct hook execution verified the staged gate and simulated outgoing ref without a commit or push. The staged and outgoing paths run Git ignore checks with `--no-index` so force-adding does not bypass path restrictions. Scanner absence, wrong version, scan failure and findings fail closed by implementation review.

## REST, Electron and storage

Reviewed health and the 20 business endpoints. Native Fastify binds to loopback. The development API is unauthenticated and trusts local clients on the same host. Keep real employee data out of development on shared or untrusted hosts. Docker listens on its bridge internally and publishes only to host loopback. The API uses strict applicable body, ID and query schemas, calendar validators and bounded pagination. Repositories bind SQL parameters, escape literal search wildcards, enforce register period and deletion protection and roll back failed multi-row writes. Lookup changes preserve duty snapshots. Request logging is disabled and unexpected errors return generic messages without raw SQL or filesystem paths. No external train service is active.

Electron uses context isolation, a sandbox, disabled Node integration, a fixed preload bridge, a sender/window/main-frame/URL guard and main-process schema validation. CSP, protocol asset restrictions, renderer network blocking and navigation/window denial limit the renderer. The bridge exposes health and 20 business operations, with no generic channel, SQL, filesystem, shell, environment or database connection API. Browser mode uses REST through the development proxy. Desktop mode fails closed if IPC is unavailable and runs without a Fastify listener.

SQLite enables foreign keys, uses DELETE journaling and EXTRA synchronization for file-backed writes, verifies migration checksums and manages connection closure. The path resolver fails on unsafe or unavailable storage. Native development uses `.runtime/native-db/ot-ta.db`, Electron development uses `.runtime/desktop/data/ot-ta.db`, and the unpacked Windows app uses `data/ot-ta.db` relative to its approved root. No fixed drive letters or host database fallback are used. Before-and-after read-only hashes matched both development database files and existing migrations. The starting native baseline contained synthetic register 1. Disposable tests and Electron smoke kept the development files intact.

The application database is **unencrypted at rest**. A person with physical access to a lost or stolen USB drive may be able to read employee and duty data. Use organization-approved physical custody and removable-media controls for live records. Windows may retain operating-system-managed execution traces.

## Docker, Windows package and GitHub

The Docker image ran successfully as UID 1000 with capabilities dropped and no privilege escalation. Compose specifies no privileged mode, host bind mounts or Docker socket. The build context allowlist and inspected image source trees excluded private env files, database files, tool folders and generated documents. The image test used an ephemeral container and isolated databases.

The existing Windows unpacked x64 package matched fresh compiled inputs. The package verifier checked expected Electron runtime entries and 151 ASAR entries, including main and preload, IPC handlers, services, runtime schemas and migration. TypeScript types are erased during compilation. The allowlist excluded private data, configuration, test fixtures and development tooling. PE inspection confirmed `asInvoker`. The executable is unsigned and its SHA-256 is `3a23664fee1b8d5008e44b07a343004f756c1a4ac586beee0cd808e1ae86fdd9`. No new package was built.

The configured origin matches the intended credential-free GitHub HTTPS URL. The project owner confirmed the repository is private. Independent verification through authorized GitHub metadata was unavailable. The workflow is manually dispatched, grants only `contents: read`, pins all three actions by full commit SHA, disables checkout credential persistence and retains artifacts for five days. It verifies compiled inputs, confines smoke output to runner temporary directories and uploads only the unpacked package and portable launcher. GitHub Actions was not run in this step.

## Quality gates and dispositions

TypeScript, ESLint, Prettier, frontend/backend and desktop builds passed. Native and Docker each passed 185/185, including REST/IPC parity. Database regression passed 15/15. An isolated real Electron run passed 20/20 business IPC operations, health retry, renderer isolation, SQLite reopening and snapshot preservation. The [regression report](../testing/day-2-regression.md) and [owner acceptance report](../testing/day-2-manual-acceptance.md) record the broader evidence.

| Severity      | Finding and exposure                                                   | Disposition                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Moderate      | Six npm entries from one development build-tool availability advisory  | Review a supported update or approve an isolated override evaluation. No runtime package affected. Carry the open finding into release review and requalify packaging after remediation. |
| Moderate      | Unencrypted portable SQLite in production storage                      | Obtain owner approval for the organization’s live-data handling and physical custody requirements before release. Storage changes require separate authorization and retesting.          |
| Low           | Development REST trusts local callers                                  | Keep listening scope and development-data restrictions. Any trust-policy change requires approval and REST retesting.                                                                    |
| Low           | Standalone binaries and dumps previously lacked general Git exclusions | Corrected and checked with synthetic paths. No further manual acceptance needed for the ignore change.                                                                                   |
| Informational | Unsigned Windows package and OS-managed traces                         | Retain the documented limits. Signing or packaging changes require approval and new Windows verification.                                                                                |
| Informational | GitHub private visibility lacks authorized metadata verification       | The owner confirmed private visibility. Repository settings were left unchanged.                                                                                                         |

No critical or high findings were identified in the reviewed scope. Step 2.10 is complete. For the Day 2 checkpoint, the owner directed that the tested dependencies be retained and that the six moderate development-tool findings be addressed separately before final release. Fresh physical Windows testing is unnecessary for this step and required when executable inputs change.
