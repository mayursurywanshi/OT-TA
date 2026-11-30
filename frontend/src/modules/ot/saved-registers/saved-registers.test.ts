import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { registerListQuery } from "../../../../../shared/validations/ot/register.js";
import { parseCivilDate } from "../../../utils/civil-format.js";
import { RegisterDeleteDialog } from "./register-delete-dialog.js";
import { SavedRegistersPage } from "./saved-registers-page.js";
import {
  emptyFilters,
  initialSavedRegisterQuery,
  toRegisterQuery,
  validateFilters,
} from "./saved-register-query.js";

describe("saved register management", () => {
  it("loads the first unfiltered page using the server default limit", () => {
    const query = toRegisterQuery(
      initialSavedRegisterQuery.filters,
      initialSavedRegisterQuery.page,
    );
    expect(registerListQuery.parse(query)).toMatchObject({
      page: 1,
      limit: 20,
    });
    expect(query).not.toHaveProperty("limit");
  });

  it.each([
    [{ month: "2" }, { month: 2 }],
    [{ year: "2027" }, { year: 2027 }],
    [
      { year: "0001", month: "12" },
      { year: 1, month: 12 },
    ],
    [{ fromDate: parseCivilDate("01/02/2026")! }, { fromDate: "2026-02-01" }],
    [{ toDate: parseCivilDate("02/01/2027")! }, { toDate: "2027-01-02" }],
    [
      { fromDate: "2026-12-20", toDate: "2027-01-02" },
      { fromDate: "2026-12-20", toDate: "2027-01-02" },
    ],
  ])(
    "passes supported filters %j to the shared query schema",
    (selected, expected) => {
      const filters = { ...emptyFilters, ...selected };
      expect(validateFilters(filters)).toBe("");
      expect(
        registerListQuery.parse(toRegisterQuery(filters, 2)),
      ).toMatchObject({ page: 2, ...expected });
    },
  );

  it.each([
    [{ year: "10000" }, /1 to 9999/],
    [{ fromDate: "31/02/2027" }, /DD\/MM\/YYYY/],
    [{ fromDate: "2026-02-02", toDate: "2026-02-01" }, /on or before/],
  ])("rejects invalid filters %j", (selected, expected) => {
    expect(validateFilters({ ...emptyFilters, ...selected })).toMatch(expected);
  });

  it("shows loading and filter controls before receiving a list", () => {
    const markup = renderToStaticMarkup(
      createElement(SavedRegistersPage, {
        query: initialSavedRegisterQuery,
        changeQuery() {},
        open() {},
        create() {},
        connection: { status: "connected", retry() {} },
      }),
    );
    expect(markup).toContain("Loading saved registers");
    expect(markup).toContain("Apply Filters");
    expect(markup).not.toContain("Open Register");
  });

  it("renders a deletion prompt without sending a mutation on mount", () => {
    const markup = renderToStaticMarkup(
      createElement(RegisterDeleteDialog, {
        item: {
          id: 57,
          employeeName: null,
          period: {
            from: "2026-12-20",
            to: "2027-01-02",
            month: 12,
            year: 2026,
          },
          createdAt: "",
          updatedAt: "",
        },
        close() {},
        deleted() {
          throw Error("Unexpected deletion");
        },
        refresh() {},
      }),
    );
    expect(markup).not.toContain("Register deleted.");
  });
});
