# OT Dashboard

Choose **Open OT** from Home to open the OT Dashboard. It reuses the approved MUI theme, shared header and footer, module card styling, and current connection feedback. The grid uses two columns where space permits and stacks at narrow content widths. Each card has one labelled button with visible keyboard focus, plus a decorative local icon.

| Card               | Action          | Destination availability                                                                                                                               |
| ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New OT Register    | Create Register | The [fourteen-day register form](new-ot-register.md) is available.                                                                                     |
| OT Duty Register   | Open Register   | No register is selected. The [duty editor](ot-duty-register.md) is available for a selected register. Select an existing register from the saved list. |
| Saved OT Registers | View Registers  | The [Saved OT Registers screen](saved-ot-registers.md) supports listing, filtering and management.                                                     |
| Print Preview      | Open Preview    | Choose a saved register in [Print Preview](print-preview.md).                                                                                          |
| Printed Documents  | View Documents  | Open [Printed Documents](printed-documents.md) or continue to Print Preview.                                                                           |

At Step 3.4, the destinations were status-only foundations. Step 3.5 implements creation and a selected-register summary. The remaining dashboard destinations continue to open without a selected register. When a future screen needs one, it should carry an explicit validated register ID or an explicit absence in transient navigation state, with data retrieved through the existing adapters. SQLite remains authoritative. The dashboard never chooses a default record.

**Back** from a destination opens OT Dashboard. From OT Dashboard or Health verification, **Back** opens Home. **Home** always returns to the main dashboard. The screen ID stays in React state. Browser and Electron URLs stay fixed, including Electron's exact `otta://app/index.html`. The app-level health request serves Home, OT Dashboard and diagnostics. Opening a card causes no business request, health polling, or database write. Retry uses the existing transport.

## Source layout

- `frontend/src/modules/ot/dashboard/ot-dashboard-page.tsx` contains the dashboard and five foundations.
- `frontend/src/modules/ot/dashboard/ot-dashboard.test.ts` covers cards, status, foundations and Back targets.
- `frontend/src/components/common/module-card.tsx` is shared with Home. Home retains its approved presentation.
- `frontend/src/navigation/screens.ts` declares screen IDs and Back targets. `frontend/src/App.tsx` integrates the screens with the shared layout and health state.

## Owner acceptance for Step 3.4

1. Run `npm run dev` in a development copy with synthetic data. Open `http://127.0.0.1:5173/`, choose **Open OT**, and verify the heading, five cards, backend status and footer.
2. Tab to **Create Register**, **Open Register**, **View Registers**, **Open Preview**, and **View Documents** in turn. Press Enter for each. Check the destination heading and the availability explanation in the table above, then choose **Back** and verify that OT Dashboard returns.
3. From any destination choose **Home**. Open OT again and choose **Back** from OT Dashboard. Both routes should return to the main dashboard. Confirm TA remains unavailable and **Health verification** remains accessible.
4. Check 1024×768, 1280×720, 1366×768 and 1920×1080 at 100%, 125% and 150% browser zoom. Confirm visible focus, legible labels and reflow without horizontal scrolling. Vertical scrolling is normal.
5. With Fastify stopped, run `npm run dev:frontend` and check the backend error in OT Dashboard. Start `npm run dev:backend` in another terminal and use **Retry connection** to confirm recovery.
6. Stop both servers and run `npm run dev:desktop`. With the Electron runtime already installed, test offline where permitted. Confirm the cards, status and navigation work without a separate Fastify server.

No Postman checks or repeat of the prior 125 owner scenarios are required. Physical Windows USB and display-scaling acceptance remains scheduled for Step 3.12. The original register reference and authorized logo remain unavailable. The owner accepted the current Home design and deferred the logo and private welcome configuration.

## Automated and runtime verification

The 190 baseline tests were retained. Seven additional tests cover OT Dashboard presentation and status, each foundation, and Back targets. The desktop smoke verifies all five actual transitions and exact renderer URL preservation while retaining health retry, IPC isolation and 20-operation business checks. Real browser verification covers keyboard, responsive layout and requests. See the [Day 3 plan](day-3-development-plan.md) for the next milestones.

Native and Docker passed **197/197** each. Database regression passed **15/15**, and the macOS Electron smoke passed with HTTP and HTTPS blocked as well as in the standard run. Chrome verified all five destination buttons and Back targets by keyboard, access to Home and diagnostics, live health retry, and card reflow across the four viewport sizes at three content zoom levels. Network inspection showed only local GET health calls. TypeScript, ESLint, Prettier, both builds and Gitleaks passed. The production audit found zero vulnerabilities. The full audit retained six existing moderate development-tool findings. Both development databases and the initial migration matched their starting fingerprints.

## Recorded Step 3.4 owner acceptance

The owner reported **15/15 passed, 0 failed, 0 blocked and 0 pending**. The passed scenarios were Open OT Dashboard, appearance, navigation to New OT Register, OT Duty Register, Saved OT Registers, Print Preview and Printed Documents, Back, Home, backend connection error, retry, keyboard navigation, responsive layout, Electron OT Dashboard, and offline Electron navigation. The owner approved the OT Dashboard design. The cumulative owner-reported total is **140/140**.
