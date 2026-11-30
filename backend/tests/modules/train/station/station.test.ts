import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../../../src/app.js";
import { parseEnvironment } from "../../../../src/config/environment.js";
import { initializeDatabase } from "../../../../src/database/connection.js";
import { createStationBody } from "../../../../../shared/validations/train/station.js";

const base = "/api/stations";
const config = parseEnvironment({ NODE_ENV: "test" });

it("canonicalizes station codes without changing Unicode names", () => {
  expect(
    createStationBody.parse({
      stationCode: " test-a ",
      stationName: " Synthetic Élan ",
    }),
  ).toEqual({ stationCode: "TEST-A", stationName: "Synthetic Élan" });
});

describe("offline station API", () => {
  let db: ReturnType<typeof initializeDatabase>;
  let app: ReturnType<typeof createApp>;
  beforeEach(() => {
    db = initializeDatabase(":memory:");
    app = createApp(config, { connection: db });
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });
  const post = (payload: object) =>
    app.inject({ method: "POST", url: base, payload });
  const patch = (id: string, payload: object) =>
    app.inject({ method: "PATCH", url: base + "/" + id, payload });
  const remove = (id: string) =>
    app.inject({ method: "DELETE", url: base + "/" + id });

  it("creates, normalizes, retrieves, and prevents case-equivalent duplicates", async () => {
    const response = await post({
      stationCode: " testa ",
      stationName: " Synthetic Élan ",
    });
    expect(response.statusCode).toBe(201);
    expect(response.headers.location).toBe(base + "/TESTA");
    expect(response.json()).toMatchObject({
      stationCode: "TESTA",
      stationName: "Synthetic Élan",
    });
    expect((await app.inject(base + "/testa")).json()).toEqual(response.json());
    const duplicate = await post({
      stationCode: "TestA",
      stationName: "Synthetic other",
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe("STATION_ALREADY_EXISTS");
  });

  it.each([
    {},
    { stationCode: "TEST" },
    { stationCode: 1, stationName: "Synthetic" },
    { stationCode: "TEST", stationName: "   " },
    { stationCode: "TEST", stationName: false },
    { stationCode: "TEST", stationName: "Synthetic", source: "manual" },
    { stationCode: "A".repeat(33), stationName: "Synthetic" },
  ])("rejects invalid station %j", async (payload) => {
    expect((await post(payload)).statusCode).toBe(400);
  });

  it("searches Unicode names and partial codes and paginates deterministically", async () => {
    for (const [stationCode, stationName] of [
      ["TESTB", "Synthetic βeta"],
      ["TESTA", "Synthetic Élan"],
      ["Z3", "Synthetic % Local"],
    ]) {
      expect((await post({ stationCode, stationName })).statusCode).toBe(201);
    }
    for (const [query, expected] of [
      ["search=est", ["TESTA", "TESTB"]],
      ["search=" + encodeURIComponent("ÉLAN"), ["TESTA"]],
      ["search=" + encodeURIComponent("ΒETA"), ["TESTB"]],
      ["search=%25", ["Z3"]],
      ["page=2&limit=1", ["TESTB"]],
      ["search=not-found", []],
    ] as const) {
      const result = await app.inject(base + "?" + query);
      expect(result.statusCode).toBe(200);
      expect(
        result
          .json()
          .items.map((item: { stationCode: string }) => item.stationCode),
      ).toEqual(expected);
    }
    expect((await app.inject(base + "?page=0")).statusCode).toBe(400);
    expect((await app.inject(base + "?limit=101")).statusCode).toBe(400);
    expect(
      (await app.inject(base + "?search=not-found")).json().pagination
        .totalPages,
    ).toBe(0);
  });

  it("keeps creation timestamps and protects immutable station codes", async () => {
    const original = (
      await post({ stationCode: "TESTA", stationName: "Synthetic" })
    ).json();
    await post({ stationCode: "TESTB", stationName: "Synthetic B" });
    for (const payload of [
      {},
      { stationName: null },
      { stationName: " " },
      { stationCode: "TESTB" },
    ]) {
      expect((await patch("TESTA", payload)).statusCode).toBe(400);
    }
    const result = await patch("testa", { stationName: " Synthetic revised " });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({
      stationCode: "TESTA",
      stationName: "Synthetic revised",
      createdAt: original.createdAt,
    });
    expect(result.json().updatedAt > original.updatedAt).toBe(true);
    expect(
      (await patch("MISSING", { stationName: "Synthetic revised" })).statusCode,
    ).toBe(404);
  });

  it("deletes a station, clears just its optional train link, and preserves unrelated records", async () => {
    await post({ stationCode: "TESTA", stationName: "Synthetic A" });
    await post({ stationCode: "TESTB", stationName: "Synthetic B" });
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/trains",
          payload: {
            trainNumber: "00042",
            fromStationCode: "TESTA",
            toStationCode: "TESTB",
          },
        })
      ).statusCode,
    ).toBe(201);
    const result = await remove("testa");
    expect(result.statusCode).toBe(204);
    expect(result.body).toBe("");
    expect((await remove("TESTA")).statusCode).toBe(404);
    expect((await app.inject(base + "/TESTA")).json().error.code).toBe(
      "STATION_NOT_FOUND",
    );
    expect((await app.inject(base + "/TESTB")).statusCode).toBe(200);
    expect((await app.inject("/api/trains/00042")).json()).toMatchObject({
      fromStationCode: null,
      toStationCode: "TESTB",
    });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});
