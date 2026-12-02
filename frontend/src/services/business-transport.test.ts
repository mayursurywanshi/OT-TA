import { afterEach, expect, it, vi } from "vitest";
import { trainApi } from "../modules/train/train/train-api.js";
import { registerApi } from "../modules/ot/register/register-api.js";
import { dutyApi } from "../modules/ot/duty-entry/duty-api.js";
import { stationApi } from "../modules/train/station/station-api.js";

afterEach(() => vi.unstubAllGlobals());

it("sends a browser list to the local Vite proxy including query encoding", async () => {
  const response = {
    items: [],
    pagination: { page: 1, limit: 1, total: 0, totalPages: 0 },
  };
  const fetch = vi.fn().mockResolvedValue(Response.json(response));
  vi.stubGlobal("fetch", fetch);
  expect(await trainApi.list({ search: "%_", limit: "1" })).toEqual({
    ok: true,
    data: response,
  });
  expect(fetch).toHaveBeenCalledWith(
    "/api/trains?search=%25_&limit=1",
    expect.objectContaining({ method: "GET" }),
  );
});

it("normalizes HTTP domain errors and 204 success", async () => {
  const failure = {
    code: "DUTY_ENTRY_NOT_FOUND",
    message: "Duty entry not found.",
  };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: failure }, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })),
  );
  expect(await dutyApi.get(1)).toEqual({ ok: false, error: failure });
  expect(await dutyApi.delete(1)).toEqual({ ok: true, data: null });
});

it("uses the narrow desktop method and retains domain errors", async () => {
  const failure = {
    code: "REGISTER_DELETE_CONFIRMATION_REQUIRED",
    message: "Confirmation required.",
  };
  const remove = vi.fn().mockResolvedValue({ ok: false, error: failure });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("window", { otTa: { ot: { register: { delete: remove } } } });
  expect(await registerApi.delete(1, { confirm: false })).toEqual({
    ok: false,
    error: failure,
  });
  expect(remove).toHaveBeenCalledWith(1, { confirm: false });
  expect(fetch).not.toHaveBeenCalled();
});

it("fails closed on a missing or rejecting preload without ever trying HTTP", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", { protocol: "otta:" });
  expect(await stationApi.get("SYN")).toMatchObject({
    error: { code: "INTERNAL_ERROR" },
  });
  vi.stubGlobal("window", {
    otTa: {
      station: {
        get: vi.fn().mockRejectedValue(new Error("Synthetic private detail")),
      },
    },
  });
  const failed = await stationApi.get("SYN");
  expect(failed).toEqual({
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "Application service unavailable.",
    },
  });
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["REST", "IPC"] as const)(
  "%s exposes the same lookup outcomes for valid, malformed and interrupted responses",
  async (transport) => {
    const data = {
      items: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    };
    const error = { code: "DATABASE_BUSY", message: "Try again." };
    const invalid = { ...data, items: [{ unexpected: true }] };
    const interrupted = new DOMException(
      "Synthetic cancellation",
      "AbortError",
    );
    const fetch = vi.fn();
    const list = vi.fn();
    vi.stubGlobal("fetch", fetch);
    if (transport === "REST") {
      fetch
        .mockResolvedValueOnce(Response.json(data))
        .mockResolvedValueOnce(Response.json({ error }, { status: 503 }))
        .mockResolvedValueOnce(Response.json(invalid))
        .mockResolvedValueOnce(
          new Response("<html>synthetic</html>", { status: 502 }),
        )
        .mockRejectedValueOnce(interrupted);
    } else {
      vi.stubGlobal("location", { protocol: "otta:" });
      vi.stubGlobal("window", { otTa: { station: { list } } });
      list
        .mockResolvedValueOnce({ ok: true, data })
        .mockResolvedValueOnce({ ok: false, error })
        .mockResolvedValueOnce({ ok: true, data: invalid })
        .mockResolvedValueOnce({ ok: false, error: { code: 0 } })
        .mockRejectedValueOnce(interrupted);
    }
    const search = () => stationApi.list({ search: "TEST", limit: "10" });
    expect(await search()).toEqual({ ok: true, data });
    expect(await search()).toEqual({ ok: false, error });
    for (let failure = 0; failure < 3; failure++) {
      expect(await search()).toEqual({
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Application service unavailable.",
        },
      });
    }
    const selected = transport === "REST" ? fetch : list;
    expect(selected).toHaveBeenCalledTimes(5);
    expect(transport === "REST" ? list : fetch).not.toHaveBeenCalled();
  },
);

it("requires a null delete payload from IPC and forwards the exact confirmed register ID", async () => {
  const fetch = vi.fn();
  const remove = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, data: null })
    .mockResolvedValueOnce({ ok: true });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("window", { otTa: { ot: { register: { delete: remove } } } });

  expect(await registerApi.delete(41, { confirm: true })).toEqual({
    ok: true,
    data: null,
  });
  expect(await registerApi.delete(41, { confirm: true })).toMatchObject({
    ok: false,
    error: { code: "INTERNAL_ERROR" },
  });
  expect(remove.mock.calls).toEqual([
    [41, { confirm: true }],
    [41, { confirm: true }],
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects a non-boolean IPC result discriminator even with a valid payload", async () => {
  const data = {
    items: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
  };
  const list = vi.fn().mockResolvedValue({ ok: "success", data });
  const fetch = vi.fn();
  vi.stubGlobal("window", { otTa: { ot: { register: { list } } } });
  vi.stubGlobal("fetch", fetch);

  expect(await registerApi.list()).toMatchObject({
    ok: false,
    error: { code: "INTERNAL_ERROR" },
  });
  expect(fetch).not.toHaveBeenCalled();
});

const departure = "2026-12-01T22:00";
const arrival = "2026-12-02T06:16";
const signOn = "2026-12-01T21:00";
const signOff = "2026-12-02T07:16";
const audit = {
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-02T00:00:00Z",
};
const station = { code: "SYN", name: null };
const value = <T>(data: T) => ({ state: "value", value: data });
const dash = { state: "not-applicable", value: null };
const unknown = { state: "unknown", value: null };
const unresolved = { state: "unresolved", value: null };
const row = {
  ...audit,
  id: 71,
  registerId: 40,
  dutyEntryId: 13,
  dutyDate: "2026-12-02",
  order: 0,
  runningMinutes: null,
  calculatedDutyMinutes: 436,
  lateMemo: true,
  lateMemoState: "required",
  generated: true,
  overrides: { dutyMinutes: 0, progressiveMinutes: 0 },
  rest: {
    outStationMinutes: 0,
    homeStationMinutes: null,
    periodicMinutes: null,
    nightInBed: false,
    periodicNote: "Synthetic",
  },
  calculation: {
    dutyState: "allocated",
    effectiveDutyMinutes: 0,
    calculatedProgressiveMinutes: 180,
    effectiveProgressiveMinutes: 0,
    column8Marker: "Late Memo",
    journeyProjection: {
      representation: "train-duty",
      trainNumber: value("00042"),
      fromStation: dash,
      toStation: value(station),
      departure: dash,
      arrival: value(arrival),
      signOn: dash,
      signOff: value(signOff),
    },
  },
};
const entry = {
  ...audit,
  id: 13,
  registerId: 40,
  order: 0,
  type: "TRAIN_DUTY",
  dutyDate: "2026-12-01",
  journeyDate: "2026-12-01",
  description: null,
  train: {
    number: "00042",
    name: null,
    from: station,
    to: station,
    source: null,
    retrievedAt: null,
  },
  timings: {
    scheduledDepartureAt: departure,
    actualDepartureAt: departure,
    recordedDepartureAt: departure,
    scheduledArrivalAt: "2026-12-02T06:00",
    actualArrivalAt: arrival,
    recordedArrivalAt: arrival,
    calculatedSignOnAt: signOn,
    calculatedSignOffAt: signOff,
    departureDelayMinutes: 0,
    arrivalDelayMinutes: 16,
  },
  overrides: { signOnAt: "2026-12-01T20:45", signOffAt: null },
  calculation: {
    status: "completed",
    issues: [],
    calculatedSignOnAt: signOn,
    calculatedSignOffAt: signOff,
    effectiveSignOnAt: "2026-12-01T20:45",
    effectiveSignOffAt: signOff,
    closingProgressiveMinutes: 0,
  },
  rows: [
    {
      ...row,
      id: 70,
      dutyDate: "2026-12-01",
      lateMemo: false,
      lateMemoState: "not-required",
      generated: false,
      calculation: { ...row.calculation, column8Marker: null },
    },
    row,
  ],
};
const incompleteIssue = {
  stage: "allocation",
  entryId: 13,
  detail: { code: "INCOMPLETE_DUTY" },
};

function mockDutyTransport(
  transport: "REST" | "IPC",
  method: "update" | "get",
  response: { ok: true; data: unknown } | { ok: false; error: unknown },
) {
  const fetch = vi.fn();
  const invoke = vi.fn();
  vi.stubGlobal("fetch", fetch);
  if (transport === "IPC") {
    vi.stubGlobal("location", { protocol: "otta:" });
    vi.stubGlobal("window", {
      otTa: { ot: { dutyEntry: { [method]: invoke } } },
    });
    invoke.mockResolvedValue(response);
  } else {
    fetch.mockResolvedValue(
      response.ok
        ? Response.json(response.data)
        : Response.json({ error: response.error }, { status: 409 }),
    );
  }
  return { fetch, invoke };
}

for (const transport of ["REST", "IPC"] as const) {
  it(`${transport} preserves the full authoritative calculation response`, async () => {
    mockDutyTransport(transport, "get", { ok: true, data: entry });
    expect(await dutyApi.get(13)).toEqual({ ok: true, data: entry });
  });

  it(`${transport} retains incomplete projections, nulls and explicit override clearing`, async () => {
    const incomplete = {
      ...entry,
      type: "IN_ROUTE",
      inRouteClassification: "unknown",
      overrides: { signOnAt: null, signOffAt: null },
      calculation: {
        ...entry.calculation,
        status: "incomplete",
        issues: [incompleteIssue],
        effectiveSignOnAt: null,
        closingProgressiveMinutes: null,
      },
      rows: [
        {
          ...row,
          lateMemo: false,
          lateMemoState: "unknown",
          calculatedDutyMinutes: null,
          overrides: { dutyMinutes: null, progressiveMinutes: null },
          calculation: {
            ...row.calculation,
            dutyState: "unknown",
            effectiveDutyMinutes: null,
            calculatedProgressiveMinutes: null,
            effectiveProgressiveMinutes: null,
            column8Marker: null,
            journeyProjection: {
              ...row.calculation.journeyProjection,
              representation: "in-route",
              arrival: unresolved,
              signOn: unknown,
            },
          },
        },
      ],
    };
    const patch = {
      manualSignOnAt: null,
      rows: {
        update: [
          {
            id: 71,
            manualDutyMinutes: null,
            progressiveOverrideMinutes: null,
            nightInBed: false,
            outStationRestMinutes: 0,
          },
        ],
      },
    };
    const { fetch, invoke } = mockDutyTransport(transport, "update", {
      ok: true,
      data: incomplete,
    });
    expect(await dutyApi.update(13, patch)).toEqual({
      ok: true,
      data: incomplete,
    });
    if (transport === "IPC") {
      expect(invoke).toHaveBeenCalledWith(13, patch);
      expect(fetch).not.toHaveBeenCalled();
    } else {
      expect(fetch).toHaveBeenCalledWith(
        "/api/ot/entries/13",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify(patch),
        }),
      );
    }
  });

  it(`${transport} preserves safe conflict details and filters malformed or unknown data`, async () => {
    const error = {
      code: "DUTY_CALCULATION_CONFLICT",
      message: "Resolve the duty calculation conflicts before saving.",
    };
    const overlap = {
      stage: "allocation",
      entryId: 13,
      detail: { code: "OVERLAPPING_DUTY_INTERVAL", journeyId: 15, minutes: 0 },
    };
    const rowConflict = {
      stage: "allocation",
      entryId: 13,
      detail: {
        code: "AMBIGUOUS_EXISTING_ROW",
        rowIds: [70, 71],
        date: "2026-12-02",
      },
    };
    const memo = {
      stage: "memo",
      entryId: null,
      detail: { code: "AMBIGUOUS_MEMO_ROW", rowId: 71 },
    };
    mockDutyTransport(transport, "get", {
      ok: false,
      error: {
        ...error,
        issues: [
          {
            ...overlap,
            detail: { ...overlap.detail, stack: "Synthetic private detail" },
          },
          rowConflict,
          { ...memo, detail: { ...memo.detail, date: "invalid" } },
          { stage: "invalid", entryId: 13, detail: { code: "INVALID" } },
          null,
        ],
      },
    });
    expect(await dutyApi.get(13)).toEqual({
      ok: false,
      error: { ...error, issues: [overlap, rowConflict, memo] },
    });
  });

  it.each([undefined, { rowId: 71 }, [{ detail: { code: 1 } }]])(
    `${transport} keeps the base validation error with absent or invalid issues (%j)`,
    async (issues) => {
      const error = {
        code: "REQUEST_ERROR",
        message: "The request could not be processed.",
      };
      mockDutyTransport(transport, "get", {
        ok: false,
        error: { ...error, issues },
      });
      expect(await dutyApi.get(13)).toEqual({ ok: false, error });
    },
  );
}
