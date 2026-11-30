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
