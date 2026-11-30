# Main application dashboard

Day 3 Step 3.3 makes Home the default screen in browser development and Electron. It uses the owner-approved theme, typography and palette from [Step 3.2](theme-and-components.md). The header retains the temporary top-left OT-TA wordmark and adds “Overtime & Travelling Allowance”. The welcome is generic. The authorized railway logo and original dashboard mockup are still unavailable, so comparison against the original design remains pending.

## Screens and local state

- `modules/home/home-page.tsx` displays Welcome, the module cards, application status and Health verification. `module-card.tsx` gives both cards consistent structure and accepts an optional action.
- **Open OT** opens the [OT Dashboard](ot-dashboard.md). **TA** displays **Coming Soon** and has no interactive control or business calls.
- `navigation/screens.ts` declares the available screen IDs. `App.tsx` holds the current screen in React state. **Home** returns to Home. **Back** follows the screen parent. Focus moves into the new content on navigation. The browser address stays unchanged, and Electron remains at `otta://app/index.html`.
- The existing diagnostics page opens via **Health verification**. Home and diagnostics share the single app-level health hook and common feedback. No check is repeated just by navigating. A new launch or explicit Retry checks the health service through browser REST or Electron IPC. The renderer does not query any business operation to draw Home.
- Cards are side by side where space permits. The grid stacks when content narrows. Action buttons are keyboard accessible, the icons are decorative, and TA availability is communicated in text. Fonts and icons are local.

The future welcome mechanism remains the [separately approved configuration proposal](architecture.md#private-welcome-text). No private configuration is bundled. The proposed USB-local configuration path remains outside Git and package inputs.

## Recorded Step 3.3 owner acceptance

The project owner reported **13/13 passed, 0 failed, 0 blocked and 0 pending**. The passed scenarios were main dashboard launch, appearance, Open OT, Home, Back, TA availability, Health verification navigation, backend connection error, retry, keyboard navigation, responsive layout, Electron desktop dashboard and offline desktop dashboard. The owner approved the dashboard design and deferred the official logo and personalized welcome. The cumulative owner-reported manual total is 125/125.

## Owner acceptance for Step 3.3

1. In a development copy with synthetic data, run `npm run dev` and open `http://127.0.0.1:5173/`. Confirm Welcome, the two cards, the generic brand and **Backend connected.**
2. Tab to **Open OT** and press Enter. Check the OT Dashboard and return via **Back**. Repeat using **Home**. Confirm that TA shows **Coming Soon** and receives no action focus.
3. Open **Health verification** and confirm the existing status, then return Home. The browser address should stay the same throughout.
4. With the backend stopped, launch `npm run dev:frontend` and reload the same URL. Wait for the backend error. Start `npm run dev:backend` in another terminal, then activate **Retry connection**. Check the loading and connected states.
5. Check 1024×768, 1280×720, 1366×768 and 1920×1080, and browser zoom at 100%, 125% and 150%. Confirm focus visibility and card reflow without horizontal scrolling.
6. Stop the servers and run `npm run dev:desktop`. With the runtime already installed, repeat Home, OT and diagnostics with networking disabled where permitted. Check that styles, icons and health still work. The app needs no separate Fastify process in desktop mode.

The 112 earlier owner scenarios do not need repetition. Physical Windows USB and display-scaling acceptance for the integrated Day 3 build stays scheduled for Step 3.12.

## Regression coverage

Native and Docker passed **190/190**. Database regression passed **15/15**. TypeScript, ESLint, Prettier, browser and desktop builds, and Git security checks passed. The production audit found zero vulnerabilities. The full audit retained six existing moderate development-tool findings. The existing Vitest baseline is retained. Two added tests check the initial dashboard, generic welcome, interactive OT and inert TA, diagnostics access and truthful health status rendering. The real Electron smoke now opens OT and diagnostics, verifies retry, returns Home and rechecks the exact renderer URL while retaining the existing business IPC and security assertions. Browser keyboard interaction and responsive layout are checked in real Chrome with isolated storage.
