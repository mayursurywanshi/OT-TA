# Day 3 common theme and components

Step 3.2 applies a common Material UI foundation to the existing health verification screen. The owner approved the implemented theme, typography and complete color palette. The prior dashboard mockup, original register reference and authorized logo remain unavailable. The header's generic **OT** badge and **OT-TA** wordmark use local text. The badge can be replaced in `ApplicationBrand` once the authorized asset and its offline delivery are agreed.

## Project owner acceptance

The owner reported **9/9 passed, 0 failed, 0 blocked and 0 pending** for Step 3.2:

1. Browser application launch.
2. Theme and color verification.
3. Typography and layout verification.
4. Backend connection error.
5. Keyboard accessibility.
6. Retry connection.
7. Browser zoom and responsive layout.
8. Electron application theme.
9. Offline theme verification.

These are owner-reported manual results. Combined with Day 2, the owner reported 112/112 completed scenarios.

## Implemented tokens

| Token                      | Value     |
| -------------------------- | --------- |
| Primary blue               | `#174A8B` |
| Dark blue                  | `#103568` |
| Secondary blue             | `#2864B4` |
| Light blue                 | `#E8F0FC` |
| Application background     | `#F4F7FB` |
| Paper                      | `#FFFFFF` |
| Primary text               | `#1E293B` |
| Secondary text             | `#475569` |
| Divider and surface border | `#CBD5E1` |
| Input control border       | `#64748B` |
| Success                    | `#15803D` |
| Warning                    | `#A16207` |
| Error                      | `#B91C1C` |

All requested values are preserved. The added darker control border provides a visible outline against white fields. The existing root ThemeProvider and CssBaseline apply one theme. The offline font stack is Segoe UI, system-ui, Arial, sans-serif. At default zoom, the brand title is 32 px, the page heading 28 px, section headings 20 px, card headings 18 px, body 16 px, shrunken labels approximately 14 px, helper text 13 px, buttons 15 px and table cells 14 px. Date and time fields use tabular numerals. Printed typography is deferred to Day 6.

MUI supplies primary, secondary, outlined, destructive, icon, disabled and loading actions. Common styles add 44 px action targets, visible keyboard focus and a consistent radius. Outlined fields cover text, select and search usage, with clear required/error markers and different read-only/disabled backgrounds. Checkbox targets are 44 px. Table headers have a light-blue background. Functional button names and disabled/loading state stay with the caller. The theme uses local CSS and existing MUI/Emotion assets. It requires no remote fonts, icons or stylesheets.

## Implemented frontend structure

```text
frontend/src/
├── App.tsx, main.tsx
├── components/common/
│   ├── civil-fields.tsx
│   ├── common.test.ts
│   ├── confirmation-dialog.tsx
│   ├── feedback.tsx
│   └── page-heading.tsx
├── layouts/application-layout.tsx
├── modules/{ot,train}/             (existing feature adapters)
├── pages/verification/verification-page.tsx
├── services/                       (existing health and business transports)
└── styles/{application.css,colors.ts,theme.ts}
```

The layout supplies the header, brand, optional navigation actions and a flexible main region. The heading accepts optional supporting text and actions. Home/Back behavior and navigation cards belong to the later dashboard milestone. The layout does not change the application URL.

The civil date field uses the native calendar control. Its submitted value remains `YYYY-MM-DD` even if the OS localizes the visible date. The clock uses a labelled text input with an HTML validation pattern for zero-padded 24-hour `HH:MM`. A feature form can combine validated strings as `YYYY-MM-DDTHH:MM`, with no UTC conversion, and use existing Zod validation before submission. Both controls take value, change, blur and input ref props for form integration. Caller-supplied error text and read-only modes are supported. Register-specific date options and OT calculations belong to the feature.

Feedback components cover loading, empty state, error and retry, success and explicit save states. A screen should pass success only after acknowledgment. The confirmation dialog labels its title and message and initially focuses Cancel. Escape cancels, while MUI manages focus containment and restoration. There is no save or autosave implementation in the common components.

## Manual acceptance

Use a fresh development copy or synthetic-only development databases. The verification screen is the installed demonstration surface.

1. Run `npm run dev`. Open `http://127.0.0.1:5173/` with the default local ports. Check the blue header, generic badge, readable typography, page spacing, and **Backend connected.**
2. Stop the native processes you started. Run `npm run dev:frontend` and reload the same URL with the backend stopped. Check **Backend unavailable.** Press Tab and verify a visible focus ring on **Retry connection**. In a second terminal start `npm run dev:backend`, then activate Retry with Enter. Verify the checking state and return to **Backend connected.**
3. Stop those development servers. Run `npm run dev:desktop` to open Electron. Once the installed dependencies and runtime are available locally, disconnect networking where permitted and repeat the desktop launch. Check the same local fonts, colors, spacing and health feedback without a separate Fastify server.
4. In browser developer tools check 1024×768, 1280×720, 1366×768 and 1920×1080. Use the browser zoom control at 100%, 125% and 150%. Check that text remains readable, no content overlaps and keyboard focus is visible.
5. The common civil fields and confirmation dialog are ready for feature screens. A disposable synthetic fixture was used during development verification. Once the controls are wired into feature screens, check labels, acceptance of `00:05` and `23:59`, rejection of `24:00`, read-only date behavior, Cancel-first focus, Escape dismissal and focus restoration.

The changed renderer requires renewed physical Windows acceptance for the eventual Day 3 package. An intermediate Windows theme check is useful if a representative office computer is already available. Test offline startup from USB as a standard user, 100%, 125% and 150% scaling, keyboard/focus behavior, health and error states, and storage persistence after the integrated Day 3 flows land. Browser viewport or zoom emulation does not prove Windows display scaling. The 103 Day 2 scenarios need not be repeated for theme review.

## Verification and deferred work

The 185 baseline tests were retained. Three focused tests cover core contrast thresholds, civil date and clock values, and the accessible loading and save messages. Native and Docker passed 188/188 each. Database regression passed 15/15. TypeScript, ESLint, Prettier, web and desktop builds, and Gitleaks checks passed. The production audit reported zero findings and the full audit retained six existing moderate build-tool findings.

Chrome passed the four desktop viewports, 150% content zoom, keyboard retry with visible focus, and the loading and connected states. The isolated control fixture passed civil input validation and dialog keyboard dismissal, confirmation and focus restoration. Browser renderer requests remained local. Real macOS Electron passed the existing health retry, isolation and 20 business IPC smoke checks. A separate isolated run verified the computed theme with HTTP and HTTPS blocked. Both development databases and the initial migration matched their starting fingerprints.

At Step 3.2, health verification was the default screen. It remains available from the [main dashboard](main-dashboard.md). The existing desktop URL, security policy and preload continue to govern it. No dependency, backend contract, migration, welcome IPC, printing or calculation change is needed. Real private welcome configuration requires separate approval and remains outside the renderer bundle.

## Application-wide civil formatting

Use **DD/MM/YYYY** for every user-facing date and **HH:MM** for 24-hour clock time. Future Saved OT Registers, Print Preview and Printed Documents must use the same convention. Use the shared civil formatting utility and date field so presentation does not depend on browser or operating system locale. API and storage values retain ISO civil dates and datetimes, with integer minutes for elapsed duration. Zero renders as **00:00** and unset elapsed values remain blank.
