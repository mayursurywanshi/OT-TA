import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { backScreen, initialScreen } from "../../../navigation/screens.js";
import type { OtDestination } from "../../../navigation/screens.js";
import { OtDashboardPage, OtDestinationPage } from "./ot-dashboard-page.js";

const destinations = [
  ["ot.register.new", "New OT Register", "Create Register", "Step 3.5"],
  [
    "ot.register.duty",
    "OT Duty Register",
    "Open Register",
    "Create or select a register",
  ],
  ["ot.register.saved", "Saved OT Registers", "View Registers", "Step 3.7"],
  ["ot.print.preview", "Print Preview", "Open Preview", "Select a register"],
  ["ot.print.documents", "Printed Documents", "View Documents", "Day 6"],
] as const satisfies readonly (readonly [
  OtDestination,
  string,
  string,
  string,
])[];

describe("OT dashboard", () => {
  it("renders five available navigation buttons and the current connection state", () => {
    const markup = renderToStaticMarkup(
      createElement(OtDashboardPage, {
        connection: { status: "unavailable", retry() {} },
        open() {},
      }),
    );
    expect(markup).toContain(">OT Dashboard</h1>");
    expect(markup.match(/<article\b/g)).toHaveLength(5);
    expect(markup).toContain("Backend unavailable.");
    expect(markup).toContain(">Retry connection</button>");
    for (const [, title, action] of destinations) {
      expect(markup).toContain(`>${title}</h2>`);
      expect(markup).toContain(`>${action}</button>`);
    }
  });

  it.each(destinations)(
    "renders the %s foundation and returns Back to OT",
    (screen, title, _action, availability) => {
      const markup = renderToStaticMarkup(
        createElement(OtDestinationPage, { screen }),
      );
      expect(markup).toContain(`>${title}</h1>`);
      expect(markup).toContain(availability);
      expect(markup).not.toMatch(/<(form|input|table)\b/);
      expect(backScreen(screen)).toBe("ot.dashboard");
    },
  );

  it("returns to Home from OT Dashboard and diagnostics", () => {
    expect(backScreen("ot.dashboard")).toBe(initialScreen);
    expect(backScreen("diagnostics")).toBe(initialScreen);
  });
});
