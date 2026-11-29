import { describe, expect, it, vi } from "vitest";
import { getBackendHealth } from "./api.js";

describe("health API service", () => {
  it("sends a relative request and accepts the expected response", async () => {
    const health = { status: "ok", application: "OT-TA", version: "0.1.0" };
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(health));
    await expect(getBackendHealth(undefined, request)).resolves.toEqual(health);
    expect(request).toHaveBeenCalledWith("/api/health", {
      headers: { Accept: "application/json" },
      signal: undefined,
    });
  });

  it.each([
    { status: "bad", application: "OT-TA", version: "0.1.0" },
    { status: "ok", application: "OT-TA" },
    { status: "ok", application: "OT-TA", version: "invalid" },
  ])("rejects an invalid health payload %j", async (payload) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(payload));
    await expect(getBackendHealth(undefined, request)).rejects.toThrow(
      "Invalid backend health response.",
    );
  });

  it("rejects a non-JSON response", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("<html>"));
    await expect(getBackendHealth(undefined, request)).rejects.toThrow(
      SyntaxError,
    );
  });

  it("rejects an unavailable backend response", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    await expect(getBackendHealth(undefined, request)).rejects.toThrow(
      "Backend health check failed.",
    );
  });

  it("rejects a network failure", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Connection failed"));
    await expect(getBackendHealth(undefined, request)).rejects.toThrow(
      "Connection failed",
    );
  });
});

describe("desktop transport", () => {
  it("uses IPC and validates the response without invoking fetch", async () => {
    const health = {
      status: "ok",
      application: "OT-TA",
      version: "0.1.0",
    } as const;
    const request = vi.fn<typeof fetch>();
    const bridge = { getHealth: vi.fn().mockResolvedValue(health) };
    await expect(getBackendHealth(undefined, request, bridge)).resolves.toEqual(
      health,
    );
    expect(bridge.getHealth).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not fall back to HTTP when IPC fails and allows a subsequent retry", async () => {
    const request = vi.fn<typeof fetch>();
    const bridge = {
      getHealth: vi
        .fn()
        .mockRejectedValueOnce(new Error("Synthetic failure"))
        .mockResolvedValueOnce({
          status: "ok",
          application: "OT-TA",
          version: "0.1.0",
        }),
    };
    await expect(getBackendHealth(undefined, request, bridge)).rejects.toThrow(
      "Synthetic failure",
    );
    await expect(
      getBackendHealth(undefined, request, bridge),
    ).resolves.toMatchObject({ status: "ok" });
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects an invalid IPC response", async () => {
    const request = vi.fn<typeof fetch>();
    const bridge = {
      getHealth: vi.fn().mockResolvedValue({ status: "invalid" }),
    };
    await expect(getBackendHealth(undefined, request, bridge)).rejects.toThrow(
      "Invalid backend health response.",
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects missing preload on the desktop origin without falling back", async () => {
    vi.stubGlobal("location", { protocol: "otta:" });
    try {
      const request = vi.fn<typeof fetch>();
      await expect(getBackendHealth(undefined, request)).rejects.toThrow(
        "Desktop connection unavailable.",
      );
      expect(request).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aborts a pending IPC response without invoking fetch", async () => {
    const request = vi.fn<typeof fetch>();
    const controller = new AbortController();
    const bridge = {
      getHealth: vi.fn().mockImplementation(() => new Promise(() => {})),
    };
    const pending = getBackendHealth(controller.signal, request, bridge);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(request).not.toHaveBeenCalled();
  });
});
