import { describe, expect, it } from "vitest";
import { splitDurationMinutes } from "./civil-time.js";
import {
  calculateProgressiveHours,
  type ProgressiveDutyRow,
} from "./progressive.js";

const registerId = 12;
const row = (
  id: number,
  calculatedDutyMinutes: number | null,
  fields: Partial<ProgressiveDutyRow> = {},
): ProgressiveDutyRow => ({
  id,
  registerId,
  dutyEntryId: 100 + id,
  dutyDate: "2026-12-01",
  order: id,
  type: "TRAIN_DUTY",
  calculatedDutyMinutes,
  overrides: { dutyMinutes: null, progressiveMinutes: null },
  contribution: "resolved",
  ...fields,
});

function success(
  rows: readonly ProgressiveDutyRow[],
  openingBalanceMinutes?: number,
) {
  const result = calculateProgressiveHours({
    registerId,
    rows,
    openingBalanceMinutes,
  });
  if (!result.ok) throw new Error(result.code);
  return result;
}

describe("progressive duty minutes", () => {
  it("matches all nine owner-approved cumulative values without wrapping", () => {
    const result = success([
      row(1, 480),
      row(2, 240),
      row(3, 767),
      row(4, 510),
      row(5, 0, { type: "TR" }),
      row(6, 405),
      row(7, 0, { type: "LAP" }),
      row(8, 1440, { type: "IN_ROUTE" }),
      row(9, 480),
    ]);
    const clocks = result.rows.map(({ effectiveProgressiveMinutes }) => {
      const { hours, minutes } = splitDurationMinutes(
        effectiveProgressiveMinutes!,
      );
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    });
    expect(clocks).toEqual([
      "08:00",
      "12:00",
      "24:47",
      "33:17",
      "33:17",
      "40:02",
      "40:02",
      "64:02",
      "72:02",
    ]);
    expect(result.closingBalanceMinutes).toBe(4322);
  });

  it("defaults to zero and keeps an explicit opening balance for an empty register", () => {
    expect(success([])).toEqual({
      ok: true,
      rows: [],
      closingBalanceMinutes: 0,
    });
    expect(success([], 90)).toEqual({
      ok: true,
      rows: [],
      closingBalanceMinutes: 90,
    });
    expect(success([row(1, 30)], 90).closingBalanceMinutes).toBe(120);
  });

  it("orders same-date duties by physical order and row ID without mutating frozen input", () => {
    const rows = Object.freeze([
      Object.freeze(row(4, 40, { order: 0, dutyDate: "2026-12-02" })),
      Object.freeze(row(3, 30, { order: 1 })),
      Object.freeze(row(2, 20, { order: 0 })),
      Object.freeze(
        row(1, 10, {
          order: 0,
          overrides: Object.freeze({
            dutyMinutes: 0,
            progressiveMinutes: null,
          }),
        }),
      ),
    ]);
    const result = success(rows);
    expect(result.rows.map(({ row }) => row.id)).toEqual([1, 2, 3, 4]);
    expect(result.rows.map((row) => row.effectiveProgressiveMinutes)).toEqual([
      0, 20, 50, 90,
    ]);
    expect(success([...rows].reverse())).toEqual(result);
    expect(rows.map((row) => row.id)).toEqual([4, 3, 2, 1]);
    expect(result.rows[0]?.row.overrides).toEqual(rows[3]?.overrides);
    expect(result.rows[0]?.row.overrides).not.toBe(rows[3]?.overrides);
  });

  it("accumulates overnight fragments and full intervening transit days once", () => {
    const first = row(1, 180, { dutyEntryId: 3 });
    const last = row(3, 420, { dutyEntryId: 3, dutyDate: "2026-12-03" });
    expect(
      success([last, first]).rows.map((r) => r.effectiveProgressiveMinutes),
    ).toEqual([180, 600]);
    const transit = row(2, 1440, {
      type: "IN_ROUTE",
      dutyEntryId: 3,
      dutyDate: "2026-12-02",
    });
    expect(
      success([last, transit, first]).rows.map(
        (r) => r.effectiveProgressiveMinutes,
      ),
    ).toEqual([180, 1620, 2040]);
  });

  it("applies manual duty minutes, including zero, without changing stored calculated duty", () => {
    const rows = [
      row(1, 480, { overrides: { dutyMinutes: 60, progressiveMinutes: null } }),
      row(2, 240, { overrides: { dutyMinutes: 0, progressiveMinutes: null } }),
      row(3, null, {
        overrides: { dutyMinutes: 10, progressiveMinutes: null },
      }),
    ];
    const result = success(rows);
    expect(result.rows.map((r) => r.effectiveDutyMinutes)).toEqual([60, 0, 10]);
    expect(result.rows.map((r) => r.row.calculatedDutyMinutes)).toEqual([
      480,
      240,
      null,
    ]);
    expect(result.closingBalanceMinutes).toBe(70);
  });

  it("keeps pre-checkpoint values separate and restores normal calculation when cleared", () => {
    const before = row(1, 30);
    const fixed = row(2, 60, {
      overrides: { dutyMinutes: null, progressiveMinutes: 150 },
    });
    const reset = row(3, 10, {
      overrides: { dutyMinutes: null, progressiveMinutes: 0 },
    });
    const after = row(4, 20);
    const result = success([before, fixed, reset, after]);
    expect(result.rows.map((r) => r.calculatedProgressiveMinutes)).toEqual([
      30, 90, 160, 20,
    ]);
    expect(result.rows.map((r) => r.effectiveProgressiveMinutes)).toEqual([
      30, 150, 0, 20,
    ]);
    expect(
      success([before, row(2, 60), row(3, 10), after]).closingBalanceMinutes,
    ).toBe(120);
  });

  it("propagates unknown until a known checkpoint, including zero, restores the balance", () => {
    const known = row(1, 10);
    const unknown = row(2, null);
    const zeroDuty = row(3, null, { type: "TR" });
    const last = row(5, 25);
    expect(
      success([known, unknown, zeroDuty, last]).rows.map(
        (r) => r.effectiveProgressiveMinutes,
      ),
    ).toEqual([10, null, null, null]);
    for (const checkpoint of [0, 100]) {
      const marker = row(4, null, {
        overrides: { dutyMinutes: null, progressiveMinutes: checkpoint },
      });
      const result = success([known, unknown, zeroDuty, marker, last]);
      expect(result.rows[3]).toMatchObject({
        calculatedProgressiveMinutes: null,
        effectiveProgressiveMinutes: checkpoint,
      });
      expect(result.closingBalanceMinutes).toBe(checkpoint + 25);
    }
    expect(
      success([known, row(2, 15), zeroDuty, last]).closingBalanceMinutes,
    ).toBe(50);
  });

  it("recalculates after editing, adding, deleting or physically reordering a prior row", () => {
    const first = row(1, 20);
    const second = row(2, 30);
    const end = row(3, 40);
    expect(success([first, second, end]).closingBalanceMinutes).toBe(90);
    expect(success([row(1, 60), second, end]).closingBalanceMinutes).toBe(130);
    expect(success([first, end]).closingBalanceMinutes).toBe(60);
    expect(
      success([first, row(4, 10, { order: 1 }), second, end])
        .closingBalanceMinutes,
    ).toBe(100);
    const reordered = success([row(1, 20, { order: 4 }), second, end]);
    expect(
      reordered.rows.map((r) => [r.row.id, r.effectiveProgressiveMinutes]),
    ).toEqual([
      [2, 30],
      [3, 70],
      [1, 90],
    ]);
  });

  it("rejects duplicate row IDs and incorrect register or row identity data", () => {
    expect(
      calculateProgressiveHours({
        registerId,
        rows: [row(1, 10), row(2, 20, { dutyEntryId: 101 })],
      }),
    ).toEqual({ ok: false, code: "DUPLICATE_DUTY_DATE", rowId: 2 });

    expect(
      calculateProgressiveHours({ registerId, rows: [row(1, 10), row(1, 20)] }),
    ).toEqual({ ok: false, code: "DUPLICATE_ROW_ID", rowId: 1 });
    expect(
      calculateProgressiveHours({
        registerId,
        rows: [row(1, 10, { registerId: 13 })],
      }),
    ).toEqual({ ok: false, code: "REGISTER_MISMATCH", rowId: 1 });
    for (const fields of [
      { dutyDate: "2027-02-29" },
      { order: -1 },
      { dutyEntryId: 0 },
    ])
      expect(
        calculateProgressiveHours({ registerId, rows: [row(1, 10, fields)] }),
      ).toEqual({ ok: false, code: "INVALID_ROW_IDENTITY", rowId: 1 });
    expect(calculateProgressiveHours({ registerId: 0, rows: [] })).toEqual({
      ok: false,
      code: "INVALID_REGISTER_ID",
    });
  });

  it.each([
    ["unresolved", "UNRESOLVED_CONTRIBUTION"],
    ["overlapping", "OVERLAPPING_CONTRIBUTION"],
  ] as const)(
    "rejects a %s contribution even with a manual checkpoint",
    (contribution, code) => {
      const conflicted = row(2, 1440, {
        type: "IN_ROUTE",
        contribution,
        overrides: { dutyMinutes: 0, progressiveMinutes: 0 },
      });
      expect(
        calculateProgressiveHours({
          registerId,
          rows: [row(1, 60), conflicted],
        }),
      ).toEqual({ ok: false, code, rowId: 2 });
    },
  );

  it("rejects incompatible nonzero TR and LAP minutes", () => {
    for (const type of ["TR", "LAP"] as const) {
      expect(
        calculateProgressiveHours({ registerId, rows: [row(1, 1, { type })] }),
      ).toEqual({
        ok: false,
        code: "INCOMPATIBLE_ZERO_DUTY_MINUTES",
        rowId: 1,
      });
      expect(
        calculateProgressiveHours({
          registerId,
          rows: [
            row(1, 0, {
              type,
              overrides: { dutyMinutes: 1, progressiveMinutes: null },
            }),
          ],
        }),
      ).toEqual({
        ok: false,
        code: "INCOMPATIBLE_ZERO_DUTY_MINUTES",
        rowId: 1,
      });
    }
  });

  it("rejects invalid minutes and arithmetic overflow even before a checkpoint", () => {
    for (const minutes of [
      -1,
      0.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(
        calculateProgressiveHours({
          registerId,
          openingBalanceMinutes: minutes,
          rows: [],
        }),
      ).toEqual({ ok: false, code: "INVALID_OPENING_BALANCE" });
      for (const badRow of [
        row(1, minutes),
        row(1, 0, {
          overrides: { dutyMinutes: minutes, progressiveMinutes: null },
        }),
        row(1, 0, {
          overrides: { dutyMinutes: null, progressiveMinutes: minutes },
        }),
      ])
        expect(
          calculateProgressiveHours({ registerId, rows: [badRow] }),
        ).toEqual({ ok: false, code: "INVALID_ROW_MINUTES", rowId: 1 });
    }
    const max = Number.MAX_SAFE_INTEGER;
    expect(success([row(1, 1)], max - 1).closingBalanceMinutes).toBe(max);
    expect(
      calculateProgressiveHours({
        registerId,
        openingBalanceMinutes: max,
        rows: [
          row(1, 1, {
            overrides: { dutyMinutes: null, progressiveMinutes: 0 },
          }),
        ],
      }),
    ).toEqual({ ok: false, code: "PROGRESSIVE_OVERFLOW", rowId: 1 });
  });
});
