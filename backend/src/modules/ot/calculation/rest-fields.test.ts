import { describe, expect, it } from "vitest";
import {
  preserveRestFields,
  validateRestFields,
  type SavedRestRow,
} from "./rest-fields.js";

const blank = Object.freeze({
  outStationMinutes: null,
  homeStationMinutes: null,
  periodicMinutes: null,
  nightInBed: null,
  periodicNote: null,
});
const identity = {
  id: 6,
  registerId: 3,
  dutyEntryId: 8,
  dutyDate: "2026-12-02",
};

describe("manual rest", () => {
  it.each([true, false, null])(
    "preserves null, zero, durations beyond 24 hours, note and Night in Bed %s",
    (nightInBed) => {
      const rest = Object.freeze({
        ...blank,
        outStationMinutes: 0,
        periodicMinutes: 1650,
        nightInBed,
        periodicNote: "  TEST special rest note  ",
      });
      const result = validateRestFields(rest);
      expect(result).toEqual({ ok: true, rest });
      if (result.ok) expect(result.rest).not.toBe(rest);
    },
  );

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid minutes %s on every rest field",
    (minutes) => {
      for (const field of [
        "outStationMinutes",
        "homeStationMinutes",
        "periodicMinutes",
      ] as const)
        expect(validateRestFields({ ...blank, [field]: minutes })).toEqual({
          ok: false,
          code: "INVALID_REST_FIELD",
          field,
        });
    },
  );

  it("validates manual note length and tri-state Night in Bed", () => {
    expect(
      validateRestFields({ ...blank, periodicNote: "a".repeat(241) }),
    ).toEqual({ ok: false, code: "INVALID_REST_FIELD", field: "periodicNote" });
    expect(
      validateRestFields({ ...blank, nightInBed: "false" } as never),
    ).toEqual({ ok: false, code: "INVALID_REST_FIELD", field: "nightInBed" });
  });

  it("preserves a rest snapshot under the same physical identity after recalculation and reordering", () => {
    const rest = Object.freeze({
      ...blank,
      homeStationMinutes: 0,
      nightInBed: false,
    });
    const saved: SavedRestRow = Object.freeze({ ...identity, rest });
    const fresh = { ...identity, id: 9, dutyEntryId: 10 };
    const updated = { ...identity, calculatedDutyMinutes: 450 };
    expect(
      preserveRestFields({
        registerId: 3,
        existingRows: Object.freeze([saved]),
        recalculatedRows: [fresh, updated],
      }),
    ).toEqual({
      ok: true,
      rows: [
        { ...fresh, rest: null },
        { ...updated, rest },
      ],
      unmatched: [],
      issues: [],
    });
    expect(saved.rest).toEqual(rest);
  });

  it.each([{ dutyDate: "2026-12-03" }, { registerId: 4 }, { dutyEntryId: 9 }])(
    "flags changed identity %o without moving or dropping the manual data",
    (change) => {
      const saved = { ...identity, rest: { ...blank, periodicMinutes: 300 } };
      const result = preserveRestFields({
        registerId: 3,
        existingRows: [saved],
        recalculatedRows: [{ ...identity, ...change }],
      });
      expect(result).toMatchObject({
        ok: true,
        rows: [{ rest: null }],
        unmatched: [saved],
        issues: [{ code: "AMBIGUOUS_ROW_ASSOCIATION", rowId: 6 }],
      });
    },
  );

  it("keeps duplicate, deleted and unmatched rest snapshots available for review", () => {
    const a = { ...identity, rest: { ...blank, periodicMinutes: 10 } };
    const b = { ...identity, id: 9, rest: { ...blank, periodicMinutes: 20 } };
    const c = { ...identity, id: 10, dutyEntryId: 11, rest: blank };
    const result = preserveRestFields({
      registerId: 3,
      existingRows: [a, b, c],
      recalculatedRows: [identity, identity],
    });
    expect(result).toMatchObject({
      ok: true,
      rows: [{ rest: null }, { rest: null }],
      unmatched: [a, b, c],
      issues: [
        { code: "AMBIGUOUS_ROW_ASSOCIATION", rowId: 6 },
        { code: "AMBIGUOUS_ROW_ASSOCIATION", rowId: 9 },
        { code: "UNMATCHED_REST_ROW", rowId: 10 },
      ],
    });
  });
});
