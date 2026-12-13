import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nineRowEntries } from "../../../../../backend/tests/modules/ot/duty-entry/nine-row-fixture.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  changeDailyCreate,
  dailyChangeNotice,
  needsArrivalDate,
  dailyDefaults,
  dailyDraft,
  dailyTimes,
  omitUnsetCreateFields,
  visibleTimes,
} from "./daily-duty-data.js";
import { registerApi } from "../register/register-api.js";
import { RegisterPaperPreview } from "../print-preview/register-paper-preview.js";
import { dutyApi } from "./duty-api.js";
import { DutyTable } from "./duty-table.js";
import {
  calculationConflictMessages,
  createRegisterReadGate,
  useRegisterMutation,
} from "../register/register-mutation.js";
import { initializeDatabase } from "../../../../../backend/src/database/connection.js";
import { createRegisterService } from "../../../../../backend/src/modules/ot/register/register.service.js";
import { createApp } from "../../../../../backend/src/app.js";
import { parseEnvironment } from "../../../../../backend/src/config/environment.js";
import {
  createBusinessHandlers,
  dispatchBusiness,
} from "../../../../../backend/src/electron/ipc/business.js";
import { DailyDutyFields } from "./daily-duty-dialog.js";
import { dateOptions, dutyPayload, makeDraft } from "./duty-form-data.js";
import type { DutyType, Entry } from "./duty-form-data.js";

const date = "2026-12-20";
const saved: Entry = {
  id: 4,
  registerId: 9,
  order: 0,
  type: "TRAIN_DUTY",
  dutyDate: date,
  journeyDate: date,
  description: "Synthetic",
  createdAt: "",
  updatedAt: "",
  train: {
    number: "00042",
    name: "Synthetic Express",
    from: { code: "TSTA", name: "Test Station A" },
    to: { code: "TSTB", name: "Test Station B" },
    source: "Synthetic",
    retrievedAt: null,
  },
  timings: {
    scheduledDepartureAt: "2026-12-20T23:00",
    scheduledArrivalAt: "2026-12-21T00:30",
    actualDepartureAt: "2026-12-20T23:10",
    actualArrivalAt: "2026-12-21T00:40",
    recordedDepartureAt: null,
    recordedArrivalAt: null,
    calculatedSignOnAt: null,
    calculatedSignOffAt: null,
    departureDelayMinutes: null,
    arrivalDelayMinutes: null,
  },
  overrides: { signOnAt: "2026-12-20T22:00", signOffAt: "2026-12-21T01:00" },
  rows: [date, "2026-12-21"].map((dutyDate, index) => ({
    id: 20 + index,
    registerId: 9,
    dutyEntryId: 4,
    dutyDate,
    order: index,
    createdAt: "",
    updatedAt: "",
    runningMinutes: null,
    calculatedDutyMinutes: null,
    lateMemo: false,
    overrides: { dutyMinutes: 90, progressiveMinutes: 0 },
    rest: {
      outStationMinutes: 0,
      homeStationMinutes: null,
      periodicMinutes: 60,
      nightInBed: false,
      periodicNote: "Synthetic",
    },
  })),
};

describe("daily duty form", () => {
  it.each([
    [
      "TRAIN_DUTY",
      [
        "actualDepartureAt",
        "actualArrivalAt",
        "manualSignOnAt",
        "manualSignOffAt",
      ],
    ],
    ["MAINTENANCE", ["manualSignOnAt", "manualSignOffAt"]],
    ["TR", []],
    ["LAP", []],
    ["IN_ROUTE", []],
  ] as const)("shows only the daily fields for %s", (type, expected) => {
    const input = { ...dailyDefaults(date), type };
    const markup = renderToStaticMarkup(
      createElement(DailyDutyFields, {
        input,
        dates: dateOptions(date, "2027-01-02"),
        change() {},
      }),
    );
    expect(markup).toContain("Train No. / Duty");
    expect(visibleTimes(type, false)).toEqual(expected);
    for (const key of Object.keys(dailyTimes) as (keyof typeof dailyTimes)[]) {
      expect(markup.includes(dailyTimes[key])).toBe(
        expected.some((field) => field === key),
      );
    }
    expect(markup).not.toMatch(
      /Journey Date|From station code|Duty rows|Night in Bed|Progressive override|Train name/,
    );
  });

  it("uses the selected date and preserves leading zeros in a minimal create payload", () => {
    const input = dailyDefaults(date);
    input.number = "00042";
    input.clocks.actualDepartureAt = "08:00";
    input.clocks.actualArrivalAt = "09:30";
    const payload = dutyPayload(dailyDraft(input));
    expect(payload.parsed.data).toMatchObject({
      dutyType: "TRAIN_DUTY",
      dutyDate: date,
      journeyDate: date,
      trainNumber: "00042",
      actualDepartureAt: date + "T08:00",
      actualArrivalAt: date + "T09:30",
      scheduledDepartureAt: null,
      rows: [{ dutyDate: date }],
    });
  });

  it("keeps entered overnight dates and rejects an invalid clock", () => {
    const input = dailyDefaults(date);
    input.number = "00042";
    input.clocks.actualArrivalAt = "00:15";
    input.dates.actualArrivalAt = "2026-12-21";
    expect(dutyPayload(dailyDraft(input)).parsed.data).toMatchObject({
      actualArrivalAt: "2026-12-21T00:15",
    });
    input.clocks.actualArrivalAt = "24:30";
    expect(dutyPayload(dailyDraft(input)).parsed.success).toBe(false);
  });

  it.each(["TR", "LAP", "MAINTENANCE", "IN_ROUTE"] as DutyType[])(
    "creates one selected-date row for %s",
    (type) => {
      const input = { ...dailyDefaults(date), type };
      const payload = dutyPayload(dailyDraft(input));
      expect(payload.parsed.data).toMatchObject({
        dutyType: type,
        rows: [{ dutyDate: date }],
        trainNumber: null,
        manualSignOnAt: null,
      });
      if (payload.kind !== "create" || !payload.parsed.success)
        throw Error("Expected valid create");
      const create = omitUnsetCreateFields(payload.parsed.data);
      expect(create).not.toHaveProperty("trainNumber");
      expect(create).not.toHaveProperty("manualSignOnAt");
    },
  );

  it("sends only the intended edit and preserves the hidden snapshot and row IDs", () => {
    const input = dailyDefaults(date, saved);
    input.clocks.manualSignOffAt = "01:15";
    expect(dutyPayload(dailyDraft(input, saved), saved).parsed.data).toEqual({
      manualSignOffAt: "2026-12-21T01:15",
    });
  });

  it("retains In Route journey values when adding optional signing times", () => {
    const entry = { ...saved, type: "IN_ROUTE" } satisfies Entry;
    const input = dailyDefaults(date, entry);
    input.clocks.manualSignOnAt = "22:15";
    expect(dutyPayload(dailyDraft(input, entry), entry).parsed.data).toEqual({
      manualSignOnAt: date + "T22:15",
    });
  });

  it("requires an explanation for train replacement and preserves scheduled times", () => {
    const input = dailyDefaults(date, saved);
    input.number = "00123";
    input.cached = { number: "00123", name: "New Synthetic", fromCode: "TSTC" };
    expect(dailyChangeNotice(input, saved)).toContain(
      "Scheduled times are kept",
    );
    expect(dutyPayload(dailyDraft(input, saved), saved).parsed.data).toEqual({
      trainNumber: "00123",
      trainName: "New Synthetic",
      fromStationCode: "TSTC",
      toStationCode: null,
      fromStationName: null,
      toStationName: null,
      trainSource: null,
    });
  });

  it("explains destructive type changes and clears only incompatible fields", () => {
    const input = { ...dailyDefaults(date, saved), type: "TR" as const };
    expect(dailyChangeNotice(input, saved)).toContain("incompatible");
    const payload = dutyPayload(dailyDraft(input, saved), saved);
    expect(payload.parsed.data).toMatchObject({
      dutyType: "TR",
      trainNumber: null,
      manualSignOnAt: null,
      manualSignOffAt: null,
      rows: {
        update: [
          { id: 20, manualDutyMinutes: null },
          { id: 21, manualDutyMinutes: null },
        ],
      },
    });
  });
});

function createPayload(draft: ReturnType<typeof dailyDraft>) {
  const payload = dutyPayload(draft);
  if (payload.kind !== "create" || !payload.parsed.success)
    throw new Error("Expected valid create");
  return omitUnsetCreateFields(payload.parsed.data);
}

it("requires explicit arrival date for simple create and keeps the 14-day dropdown", () => {
  const input = dailyDefaults(date);
  input.number = "00042";
  input.clocks.actualArrivalAt = "06:00";
  expect(needsArrivalDate(input)).toBe(true);
  const markup = renderToStaticMarkup(
    createElement(DailyDutyFields, {
      input,
      dates: dateOptions(date, "2027-01-02"),
      explicitArrivalDate: true,
      change() {},
    }),
  );
  expect(markup).toContain("Arrival Time date");
  input.dates.actualArrivalAt = "2026-12-22";
  expect(needsArrivalDate(input)).toBe(false);
  expect(createPayload(dailyDraft(input))).toMatchObject({
    trainNumber: "00042",
    actualArrivalAt: "2026-12-22T06:00",
  });
  input.clocks.actualArrivalAt = "";
  expect(createPayload(dailyDraft(input))).not.toHaveProperty(
    "actualArrivalAt",
  );
});

it("drops stale train inputs when switching special duty and preserves explicit zero and false", () => {
  const input = dailyDefaults(date);
  input.number = "00042";
  input.clocks.actualArrivalAt = "06:00";
  input.dates.actualArrivalAt = "2026-12-22";
  input.clocks.manualSignOnAt = "21:00";
  const tr = changeDailyCreate(input, { type: "TR" });
  const trainAgain = changeDailyCreate(tr, {
    type: "TRAIN_DUTY",
    number: "00007",
  });
  expect(trainAgain.clocks.actualArrivalAt).toBe("");
  expect(trainAgain.dates.actualArrivalAt).toBeUndefined();
  expect(trainAgain.clocks.manualSignOnAt).toBe("");
  const draft = dailyDraft(tr);
  Object.assign(draft.rows[0]!, {
    manualDutyMinutes: "00:00",
    progressiveOverrideMinutes: "00:00",
    outStationRestMinutes: "00:00",
    nightInBed: "no",
  });
  expect(createPayload(draft)).toEqual({
    dutyType: "TR",
    dutyDate: date,
    rows: [
      {
        dutyDate: date,
        manualDutyMinutes: 0,
        progressiveOverrideMinutes: 0,
        outStationRestMinutes: 0,
        nightInBed: false,
      },
    ],
  });
});

const submitFromForm = () => {
  let mutation: ReturnType<typeof useRegisterMutation> | undefined;
  function FormHarness() {
    mutation = useRegisterMutation(true);
    return null;
  }
  renderToStaticMarkup(createElement(FormHarness));
  return mutation!;
};

it("blocks concurrent and uncertain retries, while permitting a corrected confirmed rejection", async () => {
  const draft = dailyDraft(dailyDefaults(date));
  const before = structuredClone(draft);
  const mutation = submitFromForm();
  const saved = vi.fn();
  const uncertain = vi.fn().mockResolvedValue({
    ok: false,
    error: { code: "INTERNAL_ERROR", message: "Unavailable" },
  });
  const pending = mutation.submit(uncertain, saved);
  await mutation.submit(uncertain, saved);
  await pending;
  await mutation.submit(uncertain, saved);
  expect(uncertain).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
  expect(draft).toEqual(before);

  const confirmed = submitFromForm();
  const create = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      error: {
        code: "DUTY_CALCULATION_CONFLICT",
        message: "Resolve conflict",
        issues: [],
      },
    })
    .mockResolvedValueOnce({ ok: true, data: savedRecord() });
  await confirmed.submit(create, saved);
  expect(draft).toEqual(before);
  await confirmed.submit(create, saved);
  expect(create).toHaveBeenCalledTimes(2);
  expect(saved).toHaveBeenCalledWith(savedRecord());
});

function savedRecord() {
  return { id: 42 };
}

function stubDutyTransport(
  transport: "REST" | "IPC",
  app: ReturnType<typeof createApp>,
  handlers: ReturnType<typeof createBusinessHandlers>,
) {
  if (transport === "REST") {
    vi.stubGlobal(
      "fetch",
      async (
        url: string,
        init: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: string },
      ) => {
        const response = await app.inject({
          url,
          method: init.method,
          headers: init.body ? { "Content-Type": "application/json" } : {},
          payload: init.body,
        });
        return new Response(
          response.statusCode === 204 ? null : response.body,
          { status: response.statusCode },
        );
      },
    );
  } else {
    vi.stubGlobal("window", {
      otTa: {
        ot: {
          register: {
            create: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:register:create", args),
            list: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:register:list", args),
            get: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:register:get", args),
            update: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:register:update", args),
            delete: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:register:delete", args),
          },
          dutyEntry: {
            create: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:create", args),
            update: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:update", args),
            delete: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:delete", args),
            list: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:list", args),
          },
        },
      },
    });
  }
}

it.each(["REST", "IPC"] as const)(
  "%s creates form payloads and reads authoritative results",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    const registers = createRegisterService(db);
    const handlers = createBusinessHandlers(db);
    try {
      stubDutyTransport(transport, app, handlers);
      for (const [arrival, expected, memo] of [
        ["12:15", 360, "not-required"],
        ["12:16", 376, "required"],
      ] as const) {
        const register = registers.create({ periodFrom: date });
        const draft = dailyDraft(dailyDefaults(date));
        Object.assign(draft, {
          trainNumber: "00042",
          manualLateMemo: memo === "required" ? "yes" : "no",
          fromStationCode: "SYN-A",
          toStationCode: "SYN-B",
          scheduledDepartureAt: date + "T08:00",
          actualDepartureAt: date + "T08:00",
          scheduledArrivalAt: date + "T12:00",
          actualArrivalAt: date + "T" + arrival,
        });
        expect(createPayload(draft)).not.toHaveProperty("manualSignOffAt");
        const result = await dutyApi.create(register.id, createPayload(draft));
        expect(result).toMatchObject({
          ok: true,
          data: {
            train: { number: "00042" },
            calculation: {
              effectiveSignOnAt: date + "T07:00",
              closingProgressiveMinutes: expected,
            },
            rows: [{ lateMemoState: memo, calculatedDutyMinutes: expected }],
          },
        });
        expect(await dutyApi.list(register.id)).toMatchObject({
          ok: true,
          data: {
            items: [
              expect.objectContaining({
                calculation: expect.objectContaining({
                  closingProgressiveMinutes: expected,
                }),
              }),
            ],
          },
        });
      }
      const overnightRegister = registers.create({ periodFrom: date });
      const overnight = dailyDefaults(date);
      overnight.number = "00042";
      overnight.onlineDetails = { scheduledDepartureAt: date + "T22:00" };
      overnight.clocks.actualDepartureAt = "22:00";
      overnight.clocks.actualArrivalAt = "06:00";
      overnight.dates.actualArrivalAt = "2026-12-22";
      const manual = dailyDraft(overnight);
      manual.manualSignOnAt = date + "T20:30";
      expect(
        await dutyApi.create(overnightRegister.id, createPayload(manual)),
      ).toMatchObject({
        ok: true,
        data: {
          calculation: {
            effectiveSignOnAt: date + "T20:30",
            effectiveSignOffAt: "2026-12-22T07:00",
            closingProgressiveMinutes: 2070,
          },
          rows: [
            { calculatedDutyMinutes: 210 },
            { generated: true, calculatedDutyMinutes: 1440 },
            { generated: true, calculatedDutyMinutes: 420 },
          ],
        },
      });
      const refreshed = await dutyApi.list(overnightRegister.id);
      if (!refreshed.ok) throw new Error("Expected saved register rows");
      const display = renderToStaticMarkup(
        createElement(DutyTable, {
          entries: refreshed.data.items,
          select() {},
        }),
      );
      for (const value of ["20:30", "07:00", "24:00", "34:30", "In Route"]) {
        expect(display).toContain(value);
      }

      const overrideRegister = registers.create({ periodFrom: date });
      const offOnly = {
        ...manual,
        actualArrivalAt: "2026-12-21T06:00",
        manualSignOnAt: "",
        manualSignOffAt: "2026-12-21T07:30",
      };
      offOnly.rows = offOnly.rows.map((row) => ({
        ...row,
        manualDutyMinutes: "00:00",
        progressiveOverrideMinutes: "00:00",
        nightInBed: "no" as const,
      }));
      expect(
        await dutyApi.create(overrideRegister.id, createPayload(offOnly)),
      ).toMatchObject({
        ok: true,
        data: {
          calculation: {
            effectiveSignOnAt: date + "T21:00",
            effectiveSignOffAt: "2026-12-21T07:30",
            closingProgressiveMinutes: 450,
          },
          rows: [
            {
              calculatedDutyMinutes: 180,
              calculation: {
                effectiveDutyMinutes: 0,
                effectiveProgressiveMinutes: 0,
              },
              rest: { nightInBed: false },
            },
            { generated: true },
          ],
        },
      });

      const short = registers.create({ periodFrom: date });
      const cleared = {
        ...manual,
        actualArrivalAt: "2026-12-21T06:00",
        manualSignOnAt: "",
      };
      expect(createPayload(cleared)).not.toHaveProperty("manualSignOnAt");
      expect(
        await dutyApi.create(short.id, createPayload(cleared)),
      ).toMatchObject({
        ok: true,
        data: {
          overrides: { signOnAt: null },
          calculation: { effectiveSignOnAt: date + "T21:00" },
          rows: [
            { calculatedDutyMinutes: 180 },
            { generated: true, calculatedDutyMinutes: 420 },
          ],
        },
      });
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it("creates all supported special types and leaves unclassified In Route as an incomplete draft", () => {
  const db = initializeDatabase(":memory:");
  try {
    const handlers = createBusinessHandlers(db);
    const registers = createRegisterService(db);
    for (const [type, minutes] of [
      ["MAINTENANCE", 480],
      ["TR", 0],
      ["LAP", 0],
      ["OTHER", 90],
      ["IN_ROUTE", null],
    ] as const) {
      const id = registers.create({ periodFrom: date }).id;
      const draft = dailyDraft({ ...dailyDefaults(date), type });
      if (type === "MAINTENANCE" || type === "OTHER")
        draft.manualSignOnAt = date + "T08:00";
      if (type === "OTHER") {
        draft.manualSignOffAt = date + "T09:30";
        draft.description = "Synthetic";
      }
      const payload = createPayload(draft);
      if (type === "IN_ROUTE")
        expect(payload.inRouteClassification).toBe("unknown");
      else expect(payload).not.toHaveProperty("inRouteClassification");
      expect(
        dispatchBusiness(true, handlers, "ot:duty:create", [id, payload]),
      ).toMatchObject({
        ok: true,
        data: {
          type,
          calculation: {
            status: minutes === null ? "incomplete" : "completed",
          },
          rows: [{ calculatedDutyMinutes: minutes }],
        },
      });
    }
  } finally {
    db.close();
  }
});

it("invalidates stale reads on a newer refresh or register switch", async () => {
  const gate = createRegisterReadGate();
  const old = gate.start();
  const recent = gate.start();
  expect(await Promise.resolve().then(recent)).toBe(true);
  expect(await Promise.resolve().then(old)).toBe(false);
  gate.invalidate();
  expect(recent()).toBe(false);
  expect(createRegisterReadGate().start()()).toBe(true);
});

it("retries a failed retrieval without repeating an acknowledged write", async () => {
  const mutation = submitFromForm();
  const results = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true });
  const write = vi.fn().mockResolvedValue({ ok: true, data: { id: 42 } });
  const acknowledged = vi.fn(() => {
    void results();
  });
  await mutation.submit(write, acknowledged);
  await mutation.submit(write, acknowledged);
  expect(await results()).toEqual({ ok: true });
  expect(write).toHaveBeenCalledTimes(1);
  expect(results).toHaveBeenCalledTimes(2);
});

it.each(["REST", "IPC"] as const)(
  "%s edits, clears, reorders and deletes then reads the full register",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      stubDutyTransport(transport, app, createBusinessHandlers(db));
      const register = createRegisterService(db).create({ periodFrom: date });
      async function list() {
        const result = await dutyApi.list(register.id);
        if (!result.ok) throw new Error(result.error.code);
        return result.data.items;
      }
      async function add(start: string, end: string) {
        const input = dailyDefaults(date);
        input.number = "00042";
        input.onlineDetails = { scheduledDepartureAt: date + "T" + start };
        input.clocks.actualDepartureAt = start;
        input.clocks.actualArrivalAt = end;
        input.dates.actualArrivalAt = date;
        const result = await dutyApi.create(
          register.id,
          createPayload(dailyDraft(input)),
        );
        if (!result.ok) throw new Error(result.error.code);
        return result.data;
      }
      const first = await add("08:00", "10:00");
      const second = await add("16:00", "18:00");
      expect((await list())[1]?.calculation?.closingProgressiveMinutes).toBe(
        480,
      );
      const row = first.rows[0]!;
      const edited = await dutyApi.update(first.id, {
        manualSignOnAt: date + "T06:30",
        rows: {
          update: [
            {
              id: row.id,
              manualDutyMinutes: 0,
              progressiveOverrideMinutes: 0,
              outStationRestMinutes: 0,
              nightInBed: false,
            },
          ],
        },
      });
      expect(edited).toMatchObject({ ok: true });
      expect((await list())[1]?.calculation?.closingProgressiveMinutes).toBe(
        240,
      );
      const moved = await dutyApi.update(first.id, {
        rows: { update: [{ id: row.id, order: second.rows[0]!.order }] },
      });
      expect(moved).toMatchObject({ ok: true });
      const movedEntries = await list();
      expect(movedEntries[0]?.rows[0]).toMatchObject({
        id: row.id,
        order: 1,
        overrides: { progressiveMinutes: 0 },
        rest: { outStationMinutes: 0, nightInBed: false },
      });
      expect(movedEntries[1]?.rows[0]).toMatchObject({
        id: second.rows[0]?.id,
        order: 0,
      });
      expect(movedEntries[1]?.calculation?.closingProgressiveMinutes).toBe(0);
      const table = renderToStaticMarkup(
        createElement(DutyTable, { entries: movedEntries, select() {} }),
      );
      expect(table.indexOf(`entry ${second.id}, row`)).toBeLessThan(
        table.indexOf(`entry ${first.id}, row`),
      );

      const draft = makeDraft(date, movedEntries[0]);
      draft.manualSignOnAt = "";
      draft.rows[0]!.manualDutyMinutes = "";
      draft.rows[0]!.progressiveOverrideMinutes = "";
      const payload = dutyPayload(draft, movedEntries[0]);
      if (payload.kind !== "update" || !payload.parsed.success)
        throw new Error("Expected valid clear patch");
      expect(payload.parsed.data).toEqual({
        manualSignOnAt: null,
        rows: {
          add: [],
          remove: [],
          update: [
            {
              id: row.id,
              manualDutyMinutes: null,
              progressiveOverrideMinutes: null,
            },
          ],
        },
      });
      expect(await dutyApi.update(first.id, payload.parsed.data)).toMatchObject(
        { ok: true },
      );
      expect((await list())[0]?.calculation?.closingProgressiveMinutes).toBe(
        480,
      );
      expect(await dutyApi.delete(first.id)).toEqual({ ok: true, data: null });
      expect((await list())[0]).toMatchObject({
        id: second.id,
        calculation: { closingProgressiveMinutes: 240 },
        rows: [{ id: second.rows[0]?.id }],
      });
      expect(await dutyApi.delete(second.id)).toEqual({ ok: true, data: null });
      const empty = await list();
      expect(empty).toEqual([]);
      expect(
        renderToStaticMarkup(
          createElement(DutyTable, { entries: empty, select() {} }),
        ),
      ).toContain("No duty rows have been recorded.");
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it.each(["REST", "IPC"] as const)(
  "%s guards manual data and refreshes shortened multi-day projections",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      stubDutyTransport(transport, app, createBusinessHandlers(db));
      const register = createRegisterService(db).create({ periodFrom: date });
      const input = dailyDefaults(date);
      input.number = "00042";
      input.onlineDetails = { scheduledDepartureAt: date + "T22:00" };
      input.clocks.actualDepartureAt = "22:00";
      input.clocks.actualArrivalAt = "06:00";
      input.dates.actualArrivalAt = "2026-12-22";
      const created = await dutyApi.create(
        register.id,
        createPayload(dailyDraft(input)),
      );
      if (!created.ok) throw new Error(created.error.code);
      const entry = created.data;
      const generated = entry.rows[1]!;
      expect(
        await dutyApi.update(entry.id, {
          rows: { update: [{ id: generated.id, nightInBed: false }] },
        }),
      ).toMatchObject({ ok: true });
      const shorten = { actualArrivalAt: date + "T22:30" };
      const protectedResult = await dutyApi.update(entry.id, shorten);
      expect(protectedResult).toMatchObject({
        ok: false,
        error: { code: "DUTY_CALCULATION_CONFLICT" },
      });
      if (protectedResult.ok)
        throw new Error("Expected protected row rejection");
      const protection = calculationConflictMessages(
        protectedResult.error.issues,
      ).join(" ");
      expect(protection).toContain("Correct or explicitly clear");
      expect(protection).toContain(`Row IDs ${generated.id}`);
      expect(await dutyApi.list(register.id)).toMatchObject({
        ok: true,
        data: {
          items: [
            {
              rows: [
                { id: entry.rows[0]?.id },
                { id: generated.id, rest: { nightInBed: false } },
                { id: entry.rows[2]?.id },
              ],
            },
          ],
        },
      });
      expect(
        await dutyApi.update(entry.id, {
          rows: { update: [{ id: generated.id, nightInBed: null }] },
        }),
      ).toMatchObject({ ok: true });
      expect(await dutyApi.update(entry.id, shorten)).toMatchObject({
        ok: true,
      });
      expect(await dutyApi.list(register.id)).toMatchObject({
        ok: true,
        data: {
          items: [
            {
              calculation: { closingProgressiveMinutes: 150 },
              rows: [
                {
                  id: entry.rows[0]?.id,
                  calculation: {
                    journeyProjection: { arrival: { value: date + "T22:30" } },
                  },
                },
              ],
            },
          ],
        },
      });
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it("shows and preserves the explicit In Route classification without binding generated train fragments", () => {
  const entry: Entry = {
    ...saved,
    type: "IN_ROUTE",
    inRouteClassification: "partial-day",
  };
  const input = dailyDefaults(date, entry);
  expect(input.inRouteClassification).toBe("partial-day");
  const markup = (daily: typeof input) =>
    renderToStaticMarkup(
      createElement(DailyDutyFields, {
        input: daily,
        dates: [date],
        change() {},
      }),
    );
  expect(markup(input)).toContain("In Route classification");
  expect(markup(input)).toContain("Partial Day");
  const trainInput = changeDailyCreate(input, { type: "TRAIN_DUTY" });
  expect(markup(trainInput)).not.toContain("In Route classification");
  expect(createPayload(dailyDraft(trainInput))).not.toHaveProperty(
    "inRouteClassification",
  );
  expect(
    changeDailyCreate(trainInput, { type: "IN_ROUTE" }).inRouteClassification,
  ).toBe("unknown");

  const edit = makeDraft(date, entry);
  edit.inRouteClassification = "full-transit-day";
  expect(dutyPayload(edit, entry).parsed.data).toEqual({
    inRouteClassification: "full-transit-day",
  });
  edit.dutyType = "TRAIN_DUTY";
  expect(dutyPayload(edit, entry).parsed.data).toEqual({
    dutyType: "TRAIN_DUTY",
    inRouteClassification: "unknown",
  });
});

it("uses safe fallbacks and does not show malformed diagnostics", () => {
  const messages = calculationConflictMessages([
    {
      stage: "allocation",
      entryId: null,
      detail: {
        code: "UNSUPPORTED_SYNTHETIC",
        date: "Synthetic private detail",
        rowId: "Synthetic private ID",
      },
    },
    {
      stage: "signing",
      entryId: 13,
      detail: { code: "BACKWARDS_EFFECTIVE_SIGNING_INTERVAL", rowId: 71 },
    },
  ]);
  expect(messages).toHaveLength(2);
  expect(messages[0]).toBe(
    "Review the entered duty dates, times and overrides before retrying.",
  );
  expect(messages[1]).toContain("Effective sign-off");
  expect(messages[1]).toContain("Entry 13");
  expect(messages[1]).toContain("Row IDs 71");
  expect(messages.join(" ")).not.toContain("Synthetic");
  expect(calculationConflictMessages(undefined)).toEqual([]);
});

it.each(["REST", "IPC"] as const)(
  "%s classifies In Route duties and allows explicit correction and retry",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      stubDutyTransport(transport, app, createBusinessHandlers(db));
      const register = createRegisterService(db).create({ periodFrom: date });
      const base = { ...dailyDefaults(date), type: "IN_ROUTE" as const };
      const full = await dutyApi.create(
        register.id,
        createPayload(
          dailyDraft({ ...base, inRouteClassification: "full-transit-day" }),
        ),
      );
      expect(full).toMatchObject({
        ok: true,
        data: {
          inRouteClassification: "full-transit-day",
          rows: [{ calculatedDutyMinutes: 1440 }],
        },
      });
      if (!full.ok) throw new Error(full.error.code);
      expect(
        renderToStaticMarkup(
          createElement(DutyTable, { entries: [full.data], select() {} }),
        ),
      ).toContain(">24:00<");

      const second = dailyDraft({ ...base, date: "2026-12-21" });
      const unknown = await dutyApi.create(register.id, createPayload(second));
      expect(unknown).toMatchObject({
        ok: true,
        data: {
          inRouteClassification: "unknown",
          calculation: { status: "incomplete" },
        },
      });
      if (!unknown.ok) throw new Error(unknown.error.code);
      const draft = makeDraft(unknown.data.dutyDate, unknown.data);
      draft.manualSignOnAt = "2026-12-21T08:00";
      draft.manualSignOffAt = "2026-12-21T11:00";
      const before = structuredClone(draft);
      const reject = dutyPayload(draft, unknown.data);
      if (reject.kind !== "update" || !reject.parsed.success)
        throw new Error("Expected signing patch");
      const rejected = await dutyApi.update(
        unknown.data.id,
        reject.parsed.data,
      );
      if (rejected.ok) throw new Error("Expected In Route conflict");
      expect(rejected.error.code).toBe("DUTY_CALCULATION_CONFLICT");
      expect(
        calculationConflictMessages(rejected.error.issues).join(" "),
      ).toContain("Review the In Route classification");
      expect(draft).toEqual(before);
      const stillUnknown = await dutyApi.list(register.id);
      expect(stillUnknown).toMatchObject({
        ok: true,
        data: {
          items: [
            expect.anything(),
            expect.objectContaining({
              overrides: { signOnAt: null, signOffAt: null },
            }),
          ],
        },
      });
      draft.inRouteClassification = "partial-day";
      const corrected = dutyPayload(draft, unknown.data);
      if (corrected.kind !== "update" || !corrected.parsed.success)
        throw new Error("Expected corrected patch");
      expect(
        await dutyApi.update(unknown.data.id, corrected.parsed.data),
      ).toMatchObject({
        ok: true,
        data: {
          inRouteClassification: "partial-day",
          calculation: { status: "completed" },
          rows: [{ id: unknown.data.rows[0]?.id, calculatedDutyMinutes: 180 }],
        },
      });
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it.each(["REST", "IPC"] as const)(
  "%s presents multiple real conflict issues and leaves the saved register intact",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      stubDutyTransport(transport, app, createBusinessHandlers(db));
      const register = createRegisterService(db).create({ periodFrom: date });
      const payload = {
        dutyType: "TRAIN_DUTY" as const,
        dutyDate: date,
        trainNumber: "00042",
        scheduledDepartureAt: date + "T08:00",
        actualDepartureAt: date + "T08:00",
        actualArrivalAt: date + "T12:00",
      };
      const first = await dutyApi.create(register.id, payload);
      if (!first.ok) throw new Error(first.error.code);
      const duplicate = await dutyApi.create(register.id, payload);
      if (duplicate.ok) throw new Error("Expected duplicate rejection");
      const messages = calculationConflictMessages(duplicate.error.issues);
      expect(messages.length).toBeGreaterThan(1);
      expect(messages.join(" ")).toContain("already contributes duty");
      expect(messages.join(" ")).toContain("overlaps another duty");
      const outside = await dutyApi.create(register.id, {
        ...payload,
        dutyDate: "2027-01-02",
        scheduledDepartureAt: "2027-01-02T22:00",
        actualDepartureAt: "2027-01-02T22:00",
        actualArrivalAt: "2027-01-03T06:00",
      });
      if (outside.ok) throw new Error("Expected out-of-period rejection");
      expect(
        calculationConflictMessages(outside.error.issues).join(" "),
      ).toContain("outside the register period");
      const backwards = await dutyApi.update(first.data.id, {
        manualSignOnAt: date + "T20:00",
      });
      if (backwards.ok) throw new Error("Expected signing rejection");
      expect(
        calculationConflictMessages(backwards.error.issues).join(" "),
      ).toContain("Effective sign-off must be at or after sign-on");
      expect(await dutyApi.list(register.id)).toEqual({
        ok: true,
        data: { items: [first.data] },
      });
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it("saves and rereads manually sourced train data through IPC with HTTP unavailable", async () => {
  const db = initializeDatabase(":memory:");
  const fetch = vi
    .fn()
    .mockRejectedValue(new Error("External network unavailable"));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", { protocol: "otta:" });
  try {
    const handlers = createBusinessHandlers(db);
    vi.stubGlobal("window", {
      otTa: {
        ot: {
          dutyEntry: {
            create: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:create", args),
            update: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:update", args),
            list: (...args: unknown[]) =>
              dispatchBusiness(true, handlers, "ot:duty:list", args),
          },
        },
      },
    });
    const register = createRegisterService(db).create({ periodFrom: date });
    const draft = makeDraft(date);
    Object.assign(draft, {
      trainNumber: "00042",
      journeyDate: date,
      fromStationCode: "SYN-A",
      toStationCode: "SYN-B",
      scheduledDepartureAt: date + "T08:00",
      scheduledArrivalAt: date + "T12:00",
      actualDepartureAt: date + "T08:00",
    });
    const incomplete = await dutyApi.create(register.id, createPayload(draft));
    if (!incomplete.ok) throw new Error(incomplete.error.code);
    expect(incomplete.data.calculation?.status).toBe("incomplete");
    const edit = makeDraft(date, incomplete.data);
    Object.assign(edit, {
      manualLateMemo: "yes",
      fromStationCode: "SYN-C",
      actualArrivalAt: date + "T12:16",
      manualSignOnAt: date + "T06:30",
    });
    Object.assign(edit.rows[0]!, {
      manualDutyMinutes: "00:00",
      progressiveOverrideMinutes: "00:00",
      outStationRestMinutes: "00:00",
      nightInBed: "no",
    });
    const patch = dutyPayload(edit, incomplete.data);
    if (patch.kind !== "update" || !patch.parsed.success)
      throw new Error("Expected manual patch");
    expect(
      await dutyApi.update(incomplete.data.id, patch.parsed.data),
    ).toMatchObject({
      ok: true,
      data: {
        train: {
          number: "00042",
          from: { code: "SYN-C" },
          to: { code: "SYN-B" },
        },
        timings: {
          scheduledArrivalAt: date + "T12:00",
          recordedArrivalAt: date + "T12:16",
        },
        calculation: {
          status: "completed",
          effectiveSignOnAt: date + "T06:30",
          effectiveSignOffAt: date + "T13:16",
        },
      },
    });
    expect(await dutyApi.list(register.id)).toMatchObject({
      ok: true,
      data: {
        items: [
          {
            rows: [
              {
                id: incomplete.data.rows[0]?.id,
                lateMemoState: "required",
                rest: { outStationMinutes: 0, nightInBed: false },
                calculation: {
                  effectiveDutyMinutes: 0,
                  effectiveProgressiveMinutes: 0,
                },
              },
            ],
          },
        ],
      },
    });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    db.close();
  }
});

it.each(["REST", "IPC"] as const)(
  "%s rereads saved summaries and paper calculations after register and duty mutations",
  async (transport) => {
    const db = initializeDatabase(":memory:");
    const app = createApp(parseEnvironment({ NODE_ENV: "test" }), {
      connection: db,
    });
    try {
      stubDutyTransport(transport, app, createBusinessHandlers(db));
      const register = await registerApi.create({
        periodFrom: date,
        employeeName: "Synthetic Before",
      });
      if (!register.ok) throw new Error(register.error.code);
      const id = register.data.id;
      expect(await registerApi.list()).toMatchObject({
        ok: true,
        data: {
          items: [{ id, employeeName: "Synthetic Before" }],
          pagination: { total: 1 },
        },
      });
      const added = await dutyApi.create(id, {
        dutyType: "TRAIN_DUTY",
        dutyDate: date,
        trainNumber: "00042",
        scheduledDepartureAt: date + "T22:00",
        actualDepartureAt: date + "T22:00",
        scheduledArrivalAt: "2026-12-22T06:00",
        actualArrivalAt: "2026-12-22T06:16",
      });
      if (!added.ok) throw new Error(added.error.code);
      const row = added.data.rows.at(-1)!;
      expect(
        await dutyApi.update(added.data.id, {
          rows: {
            update: [
              {
                id: row.id,
                manualDutyMinutes: 0,
                progressiveOverrideMinutes: 0,
                nightInBed: false,
              },
            ],
          },
        }),
      ).toMatchObject({ ok: true });
      expect(
        await registerApi.update(id, { employeeName: "Synthetic After" }),
      ).toMatchObject({ ok: true });
      const [header, duties, list] = await Promise.all([
        registerApi.get(id),
        dutyApi.list(id),
        registerApi.list(),
      ]);
      expect(list).toMatchObject({
        ok: true,
        data: {
          items: [{ id, employeeName: "Synthetic After" }],
          pagination: { total: 1 },
        },
      });
      if (!header.ok || !duties.ok) throw new Error("Expected saved snapshot");
      const markup = renderToStaticMarkup(
        createElement(RegisterPaperPreview, {
          record: header.data,
          entries: duties.data.items,
          zoom: 100,
        }),
      );
      for (const value of [
        "Synthetic After",
        "00042",
        "In Route",
        "Late Memo",
        ">00:00<",
      ])
        expect(markup).toContain(value);
      expect(markup).not.toContain("Night in Bed");
      expect(markup).not.toContain("Synthetic Before");
      expect(await registerApi.delete(id, { confirm: true })).toEqual({
        ok: true,
        data: null,
      });
      expect(await registerApi.list()).toMatchObject({
        ok: true,
        data: { items: [], pagination: { total: 0 } },
      });
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      db.close();
    }
  },
);

it.each(["REST", "IPC"] as const)(
  "%s reopens the persisted nine-row fixture and renders 63:32 in both views",
  async (transport) => {
    const directory = mkdtempSync(join(tmpdir(), "otta-nine-row-"));
    const file = join(directory, "synthetic.db");
    const config = parseEnvironment({ NODE_ENV: "test" });
    async function session<T>(run: () => Promise<T>) {
      const db = initializeDatabase(file);
      const app = createApp(config, { connection: db });
      try {
        stubDutyTransport(transport, app, createBusinessHandlers(db));
        return await run();
      } finally {
        vi.unstubAllGlobals();
        await app.close();
        db.close();
      }
    }
    try {
      const { id, snapshot } = await session(async () => {
        const register = await registerApi.create({
          periodFrom: "2026-12-01",
          employeeName: "Synthetic Restart",
        });
        if (!register.ok) throw new Error(register.error.code);
        const id = register.data.id;
        for (const payload of nineRowEntries)
          expect(await dutyApi.create(id, payload)).toMatchObject({ ok: true });
        return { id, snapshot: await dutyApi.list(id) };
      });
      await session(async () => {
        const [saved, register, duties] = await Promise.all([
          registerApi.list(),
          registerApi.get(id),
          dutyApi.list(id),
        ]);
        expect(saved).toMatchObject({
          ok: true,
          data: { items: [{ id, employeeName: "Synthetic Restart" }] },
        });
        expect(duties).toEqual(snapshot);
        if (!register.ok || !duties.ok)
          throw new Error("Expected reopened register");
        expect(
          duties.data.items.flatMap((entry) =>
            entry.rows.map(
              (row) => row.calculation?.effectiveProgressiveMinutes,
            ),
          ),
        ).toEqual([480, 720, 1487, 1487, 1487, 1667, 2117, 3557, 3812]);
        const views = [
          renderToStaticMarkup(
            createElement(DutyTable, {
              entries: duties.data.items,
              select() {},
            }),
          ),
          renderToStaticMarkup(
            createElement(RegisterPaperPreview, {
              record: register.data,
              entries: duties.data.items,
              zoom: 100,
            }),
          ),
        ];
        const visible = (markup: string) =>
          Array.from(
            markup
              .split(/<tbody\b[^>]*>/)[1]!
              .replace(/<tr data-print-row="[^"]+">[\s\S]*?<\/tr>/g, "")
              .matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g),
            ([, cell]) =>
              cell
                ?.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "")
                .replace(/<[^>]*>/g, ""),
          );
        const withoutAnnotations = (markup: string) =>
          visible(markup).map((cell) =>
            cell?.replace(/^(Maintenance Duty|TR|LAP|In Route)/, ""),
          );
        expect(withoutAnnotations(views[0]!)).toEqual(
          withoutAnnotations(views[1]!),
        );
        for (const label of ["Maintenance Duty", "TR", "LAP", "In Route"])
          expect(views[1]).toContain(`<span>${label}</span>`);
        for (const view of views) {
          expect(view.match(/scope="col"/g)).toHaveLength(14);
          expect(view.match(/scope="row"/g)).toHaveLength(9);
          expect(view).toContain(">63:32</span>");
          expect(
            visible(view).filter((value) => value === "Late Memo"),
          ).toHaveLength(0);
        }
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
