# Frontend architecture

This is the Day 3 design baseline. Requirements in **Approved UI** come from the written project requirements. Navigation, component boundaries, form state and save behavior below are implementation proposals for the listed milestones.

## Current implementation and dependencies

`main.tsx` mounts React Strict Mode and the MUI theme with CssBaseline. `App.tsx` opens the [main dashboard](main-dashboard.md), which shares health loading, success, error and retry with the verification page. Keep it available as a diagnostic and preserve the existing desktop smoke entry. The feature adapters and their normalization logic are ready for screen integration. Existing frontend Vitest files exercise health and business transport. The shared layout and common controls are in use. The app-level connection hook serves Home and diagnostics.

React and React DOM 19.3.1, Material UI 9.6.0, Emotion 11.14.x, React Hook Form 7.92.0 and Zod 4.6.7 cover the proposed UI. TypeScript 6.0.3, Vite 8.4.0 and Vitest 5.1.2 are already pinned. Electron 45.5.0 provides the desktop bridge. The root package and lockfile remain the sole dependency manifests. No router, Redux, form resolver, DOM testing library or Playwright runner is currently declared. Use installed tools first.

Existing frontend layout, omitting placeholder files:

```text
frontend/
├── index.html
├── public/                         (empty)
└── src/
    ├── App.tsx, main.tsx
    ├── components/common/
    ├── layouts/
    ├── modules/home/
    ├── modules/ot/{dashboard,register,duty-entry}/
    ├── modules/train/{common,train,station}/
    ├── navigation/
    ├── pages/verification/
    ├── services/                   (health and business transport with tests)
    └── styles/                     (theme and global CSS)
```

The empty assets, context, hooks, utils and TA folders currently contain only placeholders. Proposed target, with directories introduced when they have an implementation:

```text
frontend/src/
├── App.tsx, main.tsx
├── assets/                         (approved bundled assets)
├── components/common/
├── layouts/
├── navigation/
├── styles/                         (central theme and global CSS)
├── modules/
│   ├── home/
│   ├── ot/{dashboard,register,duty-entry,saved-registers,print-preview,printed-documents,common}/
│   └── train/{common,train,station}/
├── pages/verification/
└── services/
```

Keep the existing styles entry and feature adapter paths. A TA navigation destination can live with Home until Phase 2 has real TA code. Shared hooks and utilities earn a folder when reused. Keep backend features, shared schemas and root TypeScript configuration in place.

## Approved UI

Use railway-inspired blues and white, large readable text, English labels, a top-left authorized blue Indian Railways logo, a personalized welcome, and prominent Home and Back controls. Home contains OT and TA cards. OT has six dedicated screens. Register editing follows the documented 14-column layout, uses a 24-hour clock, supports manual correction and works offline. OT-TA is independent of Indian Railways.

The [database guide](../database.md) records the approved headings, special-row borders and Late Memo placement. The written requirements were available. No approved dashboard mockup, original register reference image, authorized logo asset were located in the workspace or local Git history. Keep layout decisions that depend on those references open, including exact print spacing and any special-row alignment beyond the written requirements. Use the owner-approved Step 3.2 palette. Request the authorized logo and private visual references separately before claiming visual fidelity. Keep original documents and private references outside Git and packaging.

## Screens and navigation

| Screen ID            | Parent and transitions                                                                                | Existing adapter operations                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `home`               | Root. OT opens the OT Dashboard. TA is reserved and inert.                                            | No business calls                                                                         |
| `ot.dashboard`       | Home → OT. Offers New, Saved and Printed Documents.                                                   | None required                                                                             |
| `ot.register.new`    | OT Dashboard → New. Confirmed create opens that register in Duty Register.                            | Register `create`                                                                         |
| `ot.register.duty`   | New or Saved → Duty Register. Header editing stays in the selected register. Preview opens from here. | Register `get/update`; Duty `list/get/create/update/delete`; Train and Station `list/get` |
| `ot.register.saved`  | OT Dashboard → Saved. Open/edit and Preview preserve the filtered list as the Back destination.       | Register `list/get/delete`; edit delegates to Duty Register and its `update`              |
| `ot.print.preview`   | OT Dashboard, Duty Register or Printed Documents → Preview. Back returns to its origin.               | Register `get`, Duty `list`                                                               |
| `ot.print.documents` | OT Dashboard → Printed Documents → Preview.                                                           | No history API                                                                            |
| `ta.reserved`        | Home → TA. Return Home.                                                                               | No business calls                                                                         |
| `diagnostics`        | Internal verification entry remains available.                                                        | Existing health adapter                                                                   |

The remaining six business operations are Train and Station `create/update/delete`. Retain their adapters for a later lookup-management surface. Autocomplete never writes to the lookup cache. All 20 operations remain covered by the existing integration baseline.

The implemented [OT Dashboard](ot-dashboard.md) adds five foundations and deterministic Back targets to the typed React screen state in both modes. Extend to an in-memory stack and context when deeper navigation needs them. Screens requiring a selected register carry its numeric ID in the stack entry. Keep screen-specific filters with the Saved entry so Back restores them. Home clears the stack after the unsaved-changes check. Back at Home has no action. Reload starts at Home. Restore focus to the initiating control or page heading after transitions. A missing register prompts recovery to Saved, preserving its filters. If a refresh discovers a deleted register while edits are dirty, explain the conflict and preserve the local draft until the user chooses to discard it.

Electron requires the exact `otta://app/index.html` sender URL and main-frame identity. History routing changes the path or query, and hash routing changes the exact URL even when it avoids reloading. Keep the address unchanged. Browser mode uses the same stack and Vite's relative API proxy. Deep links and browser-native Back integration are outside this plan. Do not change sender validation, navigation guards, CSP or protocol restrictions.

## Theme, components and accessibility

The [Step 3.2 theme and component foundation](theme-and-components.md) extends `styles/theme.ts` under the existing ThemeProvider and CssBaseline. It records the owner-approved palette, local system fonts, input and button styles, and verification instructions. Use readable base text, strong headings, medium-size fields and buttons, visible focus rings, restrained loading indicators and disabled styling that stays legible. Pair state colors with text and verify contrast. Keep dialogs keyboard accessible, focus the least destructive choice for destructive actions, and restore focus on close. Respect reduced motion and avoid external fonts, CDNs and runtime network assets.

Share the app shell, logo slot, welcome area, page header, Home and Back buttons, navigation cards, ordinary action controls, loading, empty and error states, success announcements, pagination and confirmation dialogs as reuse emerges. Begin with MUI and semantic HTML for fields and controls. OT owns its period selector, 24-hour inputs, lookup editors, save status and table. Share register column definitions and a read-only table presentation between edit and Preview when their actual needs overlap.

Prefer static table semantics with scoped headers and labelled interactive cells. Use natural Tab order, Combobox keyboard handling, descriptive names that include row and column context, and live status for saves and errors. Preserve focus on the edited cell across saves. Use a horizontally scrollable table with a discoverable scroll region and visible headers. Test common Windows scaling at 100%, 125% and 150%, office-window sizes, zoom and keyboard-only flows.

The desktop protocol and Windows allowlist currently serve compiled HTML, CSS and JavaScript. An approved image should be bundled into an approved renderer entry where feasible, such as reviewed inline markup for an approved SVG. Any need for a separate asset type requires explicit protocol/CSP and packaging review first. Keep the offline build and Docker allowlist aligned when future source files are introduced.

## Private welcome text

There is no current welcome configuration reader or preload method. Use generic synthetic text during development and when private configuration is absent. Proposal for separate approval: read a size-limited strict config file from a fixed location such as `local-config/welcome.local.json` under the approved app root on USB, using the existing path containment and storage checks. A narrow read-only IPC method would return only the validated display text to the authorized frame. Render it as plain text. Omit paths and values from logs and errors. Missing, invalid or inaccessible configuration falls back to the generic welcome. Keep the actual file ignored and outside Docker and portable distribution inputs. Browser development uses generic text. No general file chooser, file reader or environment access is needed.

## State, transport and errors

React context holds transient navigation only. Keep form input and dirty fields in React Hook Form, selected table row and dialogs in the feature, and filters, pagination and fetch state with their screen. Use shared schemas at submission boundaries via explicit `safeParse` and map validation issues to field labels. Keep raw editing text until valid and preserve explicit `null` clears, omitted PATCH fields and numeric zero. SQLite is authoritative. Use the latest confirmed response as the baseline and overlay dirty inputs, then refresh affected lists after writes. Keep private data out of localStorage, sessionStorage, URLs, telemetry and logs.

Browser React calls the existing feature adapters through Vite's relative proxy and Fastify. Electron React calls the same adapters, centralized `businessRequest` and typed `window.otTa` methods. Electron fails closed if the bridge is unavailable. No direct SQLite, generic IPC, desktop HTTP fallback or external service is needed. Handle the normalized result envelope consistently. Show inline validation, actionable text for known conflicts, a retry for failed reads, and a generic message for unexpected failures. Treat busy storage as recoverable and recheck ambiguous writes before retry. Suppress stale responses when the screen, record or query changes.

## New OT Register and Saved Registers

The [implemented New OT Register form](new-ot-register.md) uses explicit saves, in-app dirty protection and the backend-confirmed selected ID. The [Saved OT Registers screen](saved-ot-registers.md) uses server pagination and retains its applied query in memory when returning from a register. It reuses the selected-register screen and header editor.

Use one header form for creation and editing. Map Employee name → `employeeName`, Designation → `designation`, P.F. number → `pfNumber`, Account or ticket number → `accountOrTicketNumber`, Headquarters → `headquarters`, Shed or yard → `shedOrYard`, and start date → `periodFrom`. The six employee fields may be omitted for drafts or cleared with null on update. Keep identifiers as text to preserve leading zeroes. Show end date, reporting month and year as read-only. A local civil-date preview may show start plus 13 days, then defer to the returned `period.to/month/year`. Preserve nullable reporting labels and show errors for invalid or protected dates. Only a confirmed create response assigns the register ID.

Saved shows employee name, inclusive period, month and year with explicit loading, empty and failure states. Use the supported `year`, `month`, `fromDate`, `toDate`, `page` and `limit` filters. The date and calendar filters select overlapping periods. Reset pagination on filter changes and step back a page if deletion leaves it empty. There is no employee-name search endpoint. Require confirmation before deleting any register. If the backend reports that it contains entries, explicitly describe the cascading deletion and require confirmation before retrying with `confirm: true`.

## OT Duty Register

The [implemented register and manual duty workflow](ot-duty-register.md) uses the existing adapters with a compact daily dialog, a separate advanced editor, and a focused row editor.

Use direct cell editing over a semantic 14-column table with a separate action toolbar. Repeat the date on each applicable row, retain stable entry and row identities and allow several duties per day. The physical columns are:

| Column | Heading                                                        |
| ------ | -------------------------------------------------------------- |
| Date   | Date                                                           |
| 1      | Train No.                                                      |
| 2      | Station From                                                   |
| 3      | Station To                                                     |
| 4      | Actual time of departure                                       |
| 5      | Actual time of Arrival                                         |
| 6      | Time of signing on                                             |
| 7      | Time of signing off                                            |
| 8      | Duty Hours from departure to arrival                           |
| 9      | Duty Hours from signing on to signing off                      |
| 10     | Progressive hours of duty                                      |
| 11     | Out station rest                                               |
| 12     | Home station rest                                              |
| 13     | Periodic rests — Actual hours and night in Bed to be indicated |

For Maintenance Duty, TR, LAP and In Route, use the approved descriptions and lines on both sides while preserving vertical borders and unmerged cells. Keep Column 8's heading and reserve the documented arrival-day position for Late Memo within that column. Leave null fields blank or mark them unavailable accessibly. Show real zero values. Day 3 renders server data and manual overrides without generating calculations or Late Memo flags.

Support `TRAIN_DUTY`, `MAINTENANCE`, `IN_ROUTE`, `TR`, `LAP`, and `OTHER`. Derive allowed row dates from the authoritative 14-day register period. Multiple entries may share a date. An entry can have one row per date. Allow complete civil date/time input for overnight and multi-day journeys, preserving dates and 24-hour values without implicit timezone conversion. Journey timestamps may cross register boundaries, while persisted row dates remain within the selected period. Keep duration editing separate from clock input so long durations can exceed 24 hours. Respect the type-specific schema for signing times, duty duration, progression, station rest and periodic rest. Support manual overrides and clear incompatible fields when switching types.

Load the register and its entries, edit a single entry draft with row buffers, create through Duty `create`, and commit edits as one Duty `update` with explicit row add/update/remove operations. Confirm duty deletion before calling Duty `delete`. Keep drafts on constraint and validation errors. Automatic calendar splitting and allocation across registers remain deferred.

Use free-text train and station inputs with debounced, bounded local queries and stale-result protection. Show loading, empty and error feedback while preserving manual input. Selecting a suggestion copies its code or number and display name into the journey draft. Editing existing duty displays its stored snapshot even if the lookup was renamed or deleted. Autocomplete never rewrites historical snapshots or silently adds a lookup record.

## Explicit save and autosave

Start with explicit Create and Save. Disable repeat submission while pending and require a successful response before marking saved. On an ambiguous create failure, reconcile against existing records before offering another create. The API has no idempotency key. Introduce debounced autosave for valid edits to persisted records after explicit saves are reliable. Pause autosave for invalid or incomplete drafts, destructive operations, and structural or incompatible type changes. Validate the intended PATCH and serialize writes per entity. Track local edit revisions and apply responses only to confirmed data and the matching edit revision. Never make an older response replace newer inputs.

Distinguish dirty, pending, saving, saved and failed. Preserve failed drafts in memory and provide retry after reconciliation, especially for busy storage. Leaving with unsettled edits offers Save, Discard or Stay. Wait for an acknowledged save before navigating. If a write is in flight, resolve it before offering discard. Keep closure guidance clear: abrupt USB removal or unexpected shutdown can lose unconfirmed edits. A close-confirmation flow requiring Electron lifecycle coordination is a future separately reviewed change. Do not store private drafts in renderer persistence.

## Preview and Printed Documents

Preview uses Register `get` and Duty `list` to render a read-only A4 landscape layout with register header, period and all 14 columns. Plan future repeated headings and a carry-forward row that displays the preceding cumulative value without counting it as a duty. Defer pagination calculations. [Printed Documents](printed-documents.md) provides disabled filters and a generated-document empty state. It uses shared health status and performs no business requests. Printing, PDF generation, USB persistence and history require Day 6 backend capabilities and review. Keep print and save actions unavailable, with no success simulation.

## Application-wide civil formatting

Use **DD/MM/YYYY** for every user-facing date and **HH:MM** for 24-hour clock time. Saved OT Registers and Print Preview use the same convention, which also applies to future Printed Documents. Use the shared civil formatting utility and date field so presentation does not depend on browser or operating system locale. API and storage values retain ISO civil dates and datetimes, with integer minutes for elapsed duration. Zero renders as **00:00** and unset elapsed values remain blank.

## Print Preview

The [Print Preview](print-preview.md) feature lives in `frontend/src/modules/ot/print-preview/`. It reads through the existing REST and Electron adapters and shares the duty grid and civil formatting.

## Integrated frontend

The [frontend integration guide](frontend-integration.md) records the screen inventory, REST and IPC operation mapping, the in-memory route trail, and isolated browser and desktop acceptance.
