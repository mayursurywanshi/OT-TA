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
