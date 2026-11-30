import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createRegisterBody } from "../../../../../shared/validations/ot/register.js";
import { NewRegisterPage } from "./new-register-page.js";
import {
  definitiveSaveError,
  employeeFields,
  emptyRegister,
  previewPeriod,
  registerInput,
} from "./register-form-data.js";

describe("new register", () => {
  it("opens with empty employee fields, a required date and read-only derived fields", () => {
    const markup = renderToStaticMarkup(
      createElement(NewRegisterPage, { back() {}, home() {}, created() {} }),
    );
    for (const label of Object.values(employeeFields))
      expect(markup).toContain(label);
    expect(markup).toContain("Employee information is optional");
    expect(markup.match(/<input[^>]+name="periodFrom"[^>]*>/)?.[0]).toContain(
      "required",
    );
    expect(markup.match(/<input[^>]+readOnly/g)).toHaveLength(3);
    expect(markup).toContain("Save Register</button>");
  });

  it.each([
    ["2026-12-01", "2026-12-14", 12, 2026],
    ["2026-12-20", "2027-01-02", 12, 2026],
    ["2026-01-25", "2026-02-07", 1, 2026],
    ["2028-02-20", "2028-03-04", 2, 2028],
    ["2027-02-20", "2027-03-05", 2, 2027],
    ["9999-12-18", "9999-12-31", 12, 9999],
  ])(
    "previews %s through %s with the start month and year",
    (from, to, month, year) => {
      expect(previewPeriod(from)).toEqual({ to, month, year });
    },
  );

  it.each(["", "2027-02-29", "2026-13-01", "9999-12-19"])(
    "rejects invalid period %s",
    (periodFrom) => {
      expect(previewPeriod(periodFrom)).toBeNull();
      expect(
        createRegisterBody.safeParse(
          registerInput({ ...emptyRegister, periodFrom }),
        ).success,
      ).toBe(false);
    },
  );

  it("omits blank values and derived period fields from the draft body", () => {
    const input = registerInput({
      ...emptyRegister,
      periodFrom: "2026-12-01",
      employeeName: " ",
    });
    expect(JSON.parse(JSON.stringify(createRegisterBody.parse(input)))).toEqual(
      { periodFrom: "2026-12-01" },
    );
  });

  it("uses the shared length limits and preserves Unicode and leading zeros", () => {
    const form = {
      ...emptyRegister,
      periodFrom: "2026-12-01",
      employeeName: "  Élodie Synthetic  ",
      pfNumber: " 000123 ",
      accountOrTicketNumber: "000456",
    };
    expect(registerInput(form)).toMatchObject({
      employeeName: "Élodie Synthetic",
      pfNumber: "000123",
      accountOrTicketNumber: "000456",
    });
    expect(createRegisterBody.safeParse(registerInput(form)).success).toBe(
      true,
    );
    expect(
      createRegisterBody.safeParse(
        registerInput({ ...form, pfNumber: "0".repeat(65) }),
      ).success,
    ).toBe(false);
    expect(
      createRegisterBody.safeParse(
        registerInput({ ...form, headquarters: "a".repeat(121) }),
      ).success,
    ).toBe(false);
  });

  it("allows manual retry only for known rejections", () => {
    for (const code of [
      "REQUEST_ERROR",
      "INVALID_REGISTER_PERIOD",
      "REGISTER_CONSTRAINT",
      "DATABASE_BUSY",
    ]) {
      expect(definitiveSaveError(code)).toBeTruthy();
    }
    expect(definitiveSaveError("INTERNAL_ERROR")).toBeUndefined();
  });
});
