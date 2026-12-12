# OT-TA hosted Web Edition preparation

The hosted edition has an isolated Fastify API, PostgreSQL register persistence,
private PDF history and a hosted-only Save PDF implementation. No Netlify site,
database, PDF store or secret has been provisioned. The hosted PDF runtime is
disabled in the environment template pending a protected platform test. Live
train lookup remains disabled.

## Build and site settings

Run `node hosting/netlify/build.mjs` from the repository root with the existing
lockfile dependencies installed and a supported Node 24 release. The only
publish directory is `dist/hosted-web`. The build compiles the existing frontend
with its own Vite settings, excludes the public directory by default, and copies
only the approved logo. It excludes source maps and checks the output shape.
The welcome text is part of the existing UI bundle, so keep even the UI-only
artifact private.

For a later authorized Netlify setup, use the repository root as **Base
directory** and `hosting/netlify` as **Package directory**. Use the existing root
package and lockfile. Review the build, functions and publish settings from
`netlify.toml` before any deploy. Do not link the private repository if it is
ineligible under the account's Free plan. A later private CLI deploy from a
reviewed checkout is an alternative to a Git-connected build.
[Netlify package directory](https://docs.netlify.com/build/configure-builds/monorepos/)
and [Netlify CLI](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/).

## Private access

Use Netlify **Private** visibility for production and previews before the first
upload. On the credit-based Free plan, only the Netlify Team Owner can open the
private deployment. This works without an OT-TA login page if the father is the
Netlify Team Owner and signs into Netlify himself. A Free team owned by someone
else cannot grant him private viewer access. Native shared-password protection
requires Pro. Keep the site undeployed if the owner-only arrangement is
unsuitable.
[Netlify project visibility](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/).

Before making any private data available, check signed-out and unauthorized
requests against the site, direct function URLs, production and preview aliases,
and PDF download routes. Inside hosted functions, use Netlify's trusted
`context.user` and check the configured sole-user identity before accessing data
or calling the gateway. Require the canonical HTTPS origin for mutations, use
non-cacheable responses for private data, and never accept identity from
browser-supplied headers. Keep preview data synthetic and credentials scoped to
production Functions. Set `OTTA_HOSTED_ORIGIN` and `OTTA_HOSTED_ALLOWED_NETLIFY_EMAIL` only after
Private visibility is configured. The Function rejects absent Netlify identity,
wrong email, aliases outside the canonical origin and cross-origin mutations.
Netlify CLI does not supply `context.user` locally. Tests inject a synthetic
platform identity into the handler directly.
[Netlify visitor identity](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/)
and [Functions API](https://docs.netlify.com/build/functions/api/).

## Compatibility and implementation boundary

| Area                       | Hosted design and remaining work                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React and Vite             | Publish the separate static bundle. Keep UI, navigation, themes and calculations shared. The hosted build aliases the web print and history transport for HTTPS. Existing local and desktop builds use their original adapter.                                                                                                                                                                                                     |
| Node and Fastify           | The same-origin Node 24 Netlify Function dispatches Fetch requests through Fastify injection without opening a socket. It reuses existing register and duty routes, schemas and services.                                                                                                                                                                                                                                          |
| Registers                  | Postgres stores a versioned JSONB snapshot. The hosted adapter runs existing services in a fresh in-memory SQLite database for each request. Writes reload under a Postgres row lock and commit one snapshot, including register, duty and row identities. No SQLite file is opened. This design fits one low-volume user. It loads the entire snapshot per request and needs a versioned conversion if the shared schema changes. |
| Automatic train lookup     | The authorized Function calls the existing fixed Cloudflare gateway using the shared bounded lookup client. The current Enter workflow, reported-timing validation, provisional rows and manual fallback remain in use. The RailCore key stays in Cloudflare.                                                                                                                                                                      |
| Print Preview and printing | Reuse the validated A4 landscape preview and browser print dialog on an authenticated HTTPS route. Verify provisional-journey gating, page geometry and exclusion of app chrome with synthetic data.                                                                                                                                                                                                                               |
| PDF generation             | The hosted Function renders a validated snapshot with the approved React print route, then stores and returns the PDF. A pinned Linux x64 Chrome Headless Shell archive is packaged separately from public assets. Browser printing remains available and can save a local PDF without adding it to history.                                                                                                                       |
| Document history           | The site-wide private Blobs adapter uses strong reads. PostgreSQL reserves and indexes opaque PDF IDs and verifies the saved snapshot before exposing a document. Downloads recheck size and SHA-256. Failed writes stay pending, appear in review, and cannot be downloaded. Before enabling generation, confirm pending-object cleanup procedures and persistence across deploys.                                                |

[Fastify serverless guide](https://fastify.dev/docs/latest/Guides/Serverless/) ·
[Netlify Lambda compatibility](https://docs.netlify.com/build/functions/lambda-compatibility/) ·
[Netlify Server and pricing](https://docs.netlify.com/build/server/) ·
[Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/) ·
[Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/).

## Local verification and later setup

Run `npm ci --prefix hosting/netlify`, then
`node --import tsx --test hosting/netlify/tests/hosted.test.ts`. This uses a
disposable PostgreSQL engine (PGlite), Fastify and a synthetic object store. It
tests SQL persistence across reopening, rollback, duty calculations and PDF
integrity. Netlify account authorization, managed database connectivity,
concurrent sessions, and real Blobs behavior still need a protected synthetic
deployment test.

After deployment approval and private project configuration, manually provision a
fresh Netlify Database and apply `migrations/001-hosted-storage.sql` once to that
database. The Function uses the managed `NETLIFY_DB_URL` with TLS peer verification.
It performs no schema creation at request time. No local database is migrated or
imported. The runtime dependencies live under `hosting/netlify` and the root
lockfile stays independent.

## Hosted train lookup

RailCore's current API Terms allow Free-plan personal projects and prohibit
commercial products and services for a business. They prohibit allowing another
person to call through the account holder's keys or proxy. Under the declared
arrangement, the father owns the RailCore account and is the sole user of his
private personal duty register. The terms support that arrangement and do not
prohibit server-side hosting itself. Keep the Netlify project private and
restricted to that same user. A shared gateway, business-operated service,
public access or a different account user would require reassessment. Saved
individual journey records and exports fall under the own-activity exception.
Do not keep raw historical feeds or build a railway dataset.
[RailCore API Terms, sections 2-6](https://railcore.tech/legal/api-terms) ·
[Free-plan quotas](https://railcore.tech/pricing).

After an authorized private deployment verifies Netlify identity on production,
previews and Function URLs, confirm the current RailCore account arrangement
and Free entitlement before enabling the feature. In the Netlify dashboard's
production runtime environment, use the exact gateway origin in the template
and set `OTTA_HOSTED_GATEWAY_TOKEN` as a private Functions-only value. Leave the
provider API key in Cloudflare. Never use a `VITE_` variable or copy either
credential into the build. Keep `OTTA_HOSTED_TRAIN_LOOKUP_ENABLED=false` until
both checks pass. No token was configured and no live request was made in this
step. There is no hosted response cache or additional automatic retry.

Local synthetic contract checks:
`node --import tsx --test hosting/netlify/tests/train-lookup.test.ts`.

## Hosted PDF runtime

The hosted build prepares official Chrome for Testing Headless Shell
**159.0.8154.59** for Linux x64 by verifying the upstream archive SHA-256 before
extracting or repacking it. It ships the compressed tar and the print assets
inside the Function. The Function extracts the executable into its own
temporary directory on first use and never downloads a browser at runtime.
Puppeteer 26.1.0 is the documented match for this version. The smaller
Sparticuz 158.0.1 npm package contains Chromium 158.0.8127.0 and was rejected
because it predates the applicable browser fixes.
[Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) ·
[Puppeteer browser support](https://pptr.dev/supported-browsers) ·
[Chrome security releases](https://chromereleases.googleblog.com/).

The browser gets no database or gateway secrets, login session or public
print URL. It reads packaged print assets and one request's validated snapshot
over intercepted HTTPS. Other browser requests are blocked. The Linux launch
uses the Lambda isolation boundary. The renderer does not turn off web
security or TLS validation. The PDF route checks the saved fingerprint before
rendering and before publishing, validates A4 landscape geometry and page
count, and downloads only after the Blob and metadata are ready. The renderer
keeps the existing 32-page layout ceiling and the 4.5 MB storage ceiling.

To test the real renderer locally, build the hosted frontend and set
`OTTA_TEST_CHROME` to a local Chrome or Chrome Headless Shell executable before
running the synthetic test above. `OTTA_TEST_PDF_OUTPUT` may name a disposable
output file outside the repository. A two-page pass on macOS verifies layout
and the Save PDF flow. It does not certify cold-start memory, Linux dynamic
libraries, fonts or Function runtime behavior.

The official stock AWS Lambda Node 24 Linux x64 base image fails the
browser loader check. It lacks, among others, NSS, ATK and X11 libraries.
Do not assume the Netlify runtime supplies them. The local bundle estimate is
121 MiB before the deployment ZIP, below the documented 250 MB unzipped
handler limit. The generated test PDF is approximately 253 kB. The final
deployment bundle has not been built by Netlify.
[Netlify function bundle size](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/legacy-runtime/troubleshooting/).

In a local, network-disabled Linux x64 Lambda test container with the
missing Amazon Linux libraries and Liberation Sans installed, a cold render
produced two A4 landscape pages in 4.19 seconds, peaking at 954.6 MiB under a
1,024 MiB cgroup cap with no out-of-memory events. The browser package is
not self-contained for stock Lambda. Linux used Liberation Sans, which
requires owner approval as a metric-compatible substitute for Arial. The
remaining memory margin should be verified with the actual Netlify Function,
including PostgreSQL and Blobs operations. The macOS end-to-end test checked
filename, page count, checksum and reopened Blob bytes using synthetic storage.

Only set `OTTA_HOSTED_PDF_ENABLED=true` for a later authorized private synthetic
test after checking Linux loader dependencies and the approved font. Before
real use, confirm the deployed Function packages the archive correctly and
measure actual cold-start time, memory, layout and storage against the Free
limits.

## Free-plan limits

- The credit-based Free plan has **300 monthly credits**, a hard stop and no
  auto-recharge. Production deploys cost **15 credits** each. Functions and
  database compute, requests, and web/download and database bandwidth share
  this allowance. Projects pause when credits run out.
- Netlify Database currently charges for compute and bandwidth. Storage is
  currently free. Free-plan scheduled backups are kept for **three days** and
  the on-publish backup covers the last published deploy only. Confirm the
  recovery approach before storing sole copies of real records.
- Synchronous Functions default to **1 GB** of memory with a **60-second**
  limit. The response limits are **6 MB buffered** and **20 MB streamed**.
  Measure cold-start PDF generation and representative multiday documents
  before relying on the quota for everyday use.

[Credit usage](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) ·
[Database limits and backups](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/) ·
[Functions limits](https://docs.netlify.com/build/functions/configuration/).

Use approved synthetic data for the first protected test. Review the proposed
source separately from the publish directory for credentials and private data
before any future Git publication or upload.
