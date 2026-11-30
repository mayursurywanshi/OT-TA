import { clockPattern } from "../../utils/civil-format.js";
import { getContrastRatio } from "@mui/material/styles";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { colors } from "../../styles/colors.js";
import { theme } from "../../styles/theme.js";
import { ClockField, DateField } from "./civil-fields.js";
import { LoadingState, SaveStatus } from "./feedback.js";

describe("common frontend foundation", () => {
  it("provides sufficient contrast for core text, actions and controls", () => {
    for (const color of [
      colors.primary,
      colors.secondary,
      colors.text,
      colors.textSecondary,
      colors.error,
      colors.warning,
      colors.success,
    ]) {
      expect(getContrastRatio(color, colors.paper)).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      getContrastRatio(colors.textSecondary, colors.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      getContrastRatio(colors.controlBorder, colors.paper),
    ).toBeGreaterThanOrEqual(3);
    expect(
      getContrastRatio(colors.primaryDark, colors.background),
    ).toBeGreaterThanOrEqual(3);
    expect(theme.typography.fontFamily).toContain("Segoe UI");
  });

  it("renders local civil date and 24-hour time values without conversion", () => {
    const date = renderToStaticMarkup(
      createElement(DateField, {
        label: "Date",
        value: "2028-02-29",
        readOnly: true,
      }),
    );
    const time = renderToStaticMarkup(
      createElement(ClockField, {
        label: "Time",
        value: "00:05",
        readOnly: true,
      }),
    );
    expect(date).toContain('type="text"');
    expect(date).toContain('value="29/02/2028"');
    expect(time).toContain('type="text"');
    expect(time).toContain('value="00:05"');
    expect(time).toContain("24-hour time (HH:MM)");
    const isTime = new RegExp(`^${clockPattern}$`);
    expect(
      ["00:00", "09:05", "23:59"].every((value) => isTime.test(value)),
    ).toBe(true);
    expect(
      ["24:00", "12:60", "9:30", "1:05 PM"].some((value) => isTime.test(value)),
    ).toBe(false);
  });

  it("announces pending and failed saves without announcing success", () => {
    const loading = renderToStaticMarkup(
      createElement(LoadingState, { message: "Checking backend connection…" }),
    );
    expect(loading).toContain('role="status"');
    for (const state of ["dirty", "saving", "failed"] as const) {
      const output = renderToStaticMarkup(createElement(SaveStatus, { state }));
      expect(output).toContain('role="status"');
      expect(output).not.toContain("Changes saved");
    }
    expect(
      renderToStaticMarkup(createElement(SaveStatus, { state: "saved" })),
    ).toContain("Changes saved");
  });
});
