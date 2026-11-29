import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnvironment } from "../src/config/environment.js";

describe("Fastify application", () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    app = createApp(parseEnvironment({ NODE_ENV: "test" }));
  });

  afterEach(async () => {
    await app.close();
  });

  it("initializes without listening on a network port", async () => {
    await app.ready();
    expect(app.server.listening).toBe(false);
  });

  it("returns the health response with HTTP 200", async () => {
    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ok",
      application: "OT-TA",
      version: "0.1.0",
    });
  });

  it("returns a consistent HTTP 404 for unknown routes", async () => {
    const response = await app.inject({ method: "GET", url: "/api/unknown" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route not found." },
    });
  });

  it("returns a generic HTTP 500 without internal details", async () => {
    app.get("/synthetic-error", () => {
      throw new Error("Synthetic internal details");
    });
    const response = await app.inject({
      method: "GET",
      url: "/synthetic-error",
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  it("normalizes framework request errors", async () => {
    app.post("/synthetic-json", () => ({}));
    const response = await app.inject({
      method: "POST",
      url: "/synthetic-json",
      headers: { "content-type": "application/json" },
      payload: "{",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: "REQUEST_ERROR",
        message: "The request could not be processed.",
      },
    });
  });
});

describe("environment configuration", () => {
  it("defaults to loopback and distinct development ports", () => {
    expect(parseEnvironment({})).toMatchObject({
      BACKEND_HOST: "127.0.0.1",
      LISTEN_HOST: "127.0.0.1",
      BACKEND_PORT: 4317,
      FRONTEND_PORT: 5173,
    });
  });

  it("uses Docker-wide listeners only in explicit container mode", () => {
    expect(parseEnvironment({}, "container")).toMatchObject({
      BACKEND_HOST: "127.0.0.1",
      LISTEN_HOST: "0.0.0.0",
    });
    expect(parseEnvironment({ OTTA_CONTAINER: "1" }).LISTEN_HOST).toBe(
      "127.0.0.1",
    );
    expect(() =>
      parseEnvironment({ BACKEND_HOST: "0.0.0.0" }, "container"),
    ).toThrow(/BACKEND_HOST/);
  });

  it.each([
    { BACKEND_HOST: "0.0.0.0" },
    { BACKEND_PORT: "65536" },
    { FRONTEND_PORT: "4317" },
    { APP_VERSION: "invalid" },
    { NODE_ENV: "invalid" },
  ])("rejects invalid configuration %j", (values) => {
    expect(() => parseEnvironment(values)).toThrow(
      /Invalid environment configuration/,
    );
  });
});
