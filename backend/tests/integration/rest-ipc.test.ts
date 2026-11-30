import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { InjectOptions } from "fastify";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { parseEnvironment } from "../../src/config/environment.js";
import { initializeDatabase } from "../../src/database/connection.js";
import {
  createBusinessHandlers,
  dispatchBusiness,
} from "../../src/electron/ipc/business.js";

const registerPath = "/api/ot/registers";
const entryPath = "/api/ot/entries";
const config = parseEnvironment({ NODE_ENV: "test" });
const identify = z.object({ id: z.number() });
const dutyIdentity = identify.extend({ rows: z.tuple([identify, identify]) });

// IDs and audit timestamps are local to each isolated database.
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          ![
            "id",
            "registerId",
            "dutyEntryId",
            "createdAt",
            "updatedAt",
          ].includes(key),
      )
      .map(([key, property]) => [key, comparable(property)]),
  );
}

function openPair(directory: string) {
  const rest = initializeDatabase(join(directory, "rest.db"));
  const desktop = initializeDatabase(join(directory, "ipc.db"));
  const app = createApp(config, { connection: rest });
  const handlers = createBusinessHandlers(desktop);
  async function compare(
    request: InjectOptions,
    channel: keyof typeof handlers,
    args: unknown[],
    status: number,
    error?: string,
  ) {
    const response = await app.inject(request);
    const ipc = dispatchBusiness(true, handlers, channel, args);
    expect(response.statusCode, channel).toBe(status);
    expect(ipc.ok, channel).toBe(error === undefined);
    if (error !== undefined && !ipc.ok) {
      expect(response.json().error.code).toBe(error);
      expect(ipc.error.code).toBe(error);
      return { rest: null, ipc: null };
    }
    if (!ipc.ok) throw new Error(ipc.error.code);
    const body: unknown = status === 204 ? null : response.json();
    if (status === 204) expect(response.body).toBe("");
    expect(comparable(ipc.data), channel).toEqual(comparable(body));
    return { rest: body, ipc: ipc.data };
  }
  return {
    rest,
    desktop,
    compare,
    close: async () => {
      await app.close();
      rest.close();
      desktop.close();
    },
  };
}

it("preserves an equivalent workflow through REST and IPC, including rollback, reopening and cascades", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otta-rest-ipc-"));
  let pair = openPair(directory);
  try {
    for (const body of [
      { stationCode: "syn-a", stationName: "Synthetic origin" },
      { stationCode: "syn-b", stationName: "Synthetic destination" },
    ])
      await pair.compare(
        { method: "POST", url: "/api/stations", payload: body },
        "station:create",
        [body],
        201,
      );
    const train = {
      trainNumber: "00042",
      trainName: "Synthetic train",
      fromStationCode: "SYN-A",
      toStationCode: "SYN-B",
    };
    await pair.compare(
      { method: "POST", url: "/api/trains", payload: train },
      "train:create",
      [train],
      201,
    );
    await pair.compare(
      { method: "POST", url: "/api/trains", payload: train },
      "train:create",
      [train],
      409,
      "TRAIN_ALREADY_EXISTS",
    );
    const invalid = { periodFrom: "2026-02-30" };
    await pair.compare(
      { method: "POST", url: registerPath, payload: invalid },
      "ot:register:create",
      [invalid],
      400,
      "REQUEST_ERROR",
    );
    const period = { periodFrom: "2026-12-25", pfNumber: "000001" };
    const created = await pair.compare(
      { method: "POST", url: registerPath, payload: period },
      "ot:register:create",
      [period],
      201,
    );
    const register = identify.parse(created.rest).id;
    const ipcRegister = identify.parse(created.ipc).id;
    const other = { periodFrom: "2027-01-15" };
    const unrelated = await pair.compare(
      { method: "POST", url: registerPath, payload: other },
      "ot:register:create",
      [other],
      201,
    );
    const unrelatedRegister = identify.parse(unrelated.rest).id;
    const unrelatedIpcRegister = identify.parse(unrelated.ipc).id;

    const entry = {
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-31",
      trainNumber: "00042",
      trainName: "Synthetic train",
      fromStationCode: "SYN-A",
      fromStationName: "Synthetic origin",
      toStationCode: "SYN-B",
      toStationName: "Synthetic destination",
      scheduledDepartureAt: "2026-12-31T23:00",
      scheduledArrivalAt: "2027-01-01T04:00",
      actualDepartureAt: "2026-12-31T23:20",
      actualArrivalAt: "2027-01-01T04:30",
      rows: [{ dutyDate: "2026-12-31" }, { dutyDate: "2027-01-01" }],
    };
    const createEntry = (
      payload: typeof entry | { dutyType: string; dutyDate: string },
    ) =>
      pair.compare(
        { method: "POST", url: `${registerPath}/${register}/entries`, payload },
        "ot:duty:create",
        [ipcRegister, payload],
        201,
      );
    const duty = await createEntry(entry);
    await createEntry({ dutyType: "OTHER", dutyDate: "2026-12-31" });
    const rest = dutyIdentity.parse(duty.rest);
    const ipc = dutyIdentity.parse(duty.ipc);
    const patch = (rowId: number) => ({
      manualSignOnAt: "2026-12-31T22:10",
      manualSignOffAt: "2027-01-01T05:30",
      rows: {
        update: [
          {
            id: rowId,
            manualDutyMinutes: 360,
            progressiveOverrideMinutes: 0,
            outStationRestMinutes: 0,
            nightInBed: false,
          },
        ],
      },
    });
    const member = entryPath + "/" + rest.id;
    const changed = await pair.compare(
      { method: "PATCH", url: member, payload: patch(rest.rows[1].id) },
      "ot:duty:update",
      [ipc.id, patch(ipc.rows[1].id)],
      200,
    );
    const readDuty = () =>
      pair.compare(
        { method: "GET", url: member },
        "ot:duty:get",
        [ipc.id],
        200,
      );
    const assertDutyPreserved = async () =>
      expect(comparable((await readDuty()).rest)).toEqual(
        comparable(changed.rest),
      );
    await pair.compare(
      { method: "GET", url: registerPath + "/" + register },
      "ot:register:get",
      [ipcRegister],
      200,
    );
    await pair.compare(
      { method: "GET", url: `${registerPath}/${register}/entries` },
      "ot:duty:list",
      [ipcRegister, {}],
      200,
    );

    const conflict = { periodFrom: "2027-01-01" };
    await pair.compare(
      {
        method: "PATCH",
        url: registerPath + "/" + register,
        payload: conflict,
      },
      "ot:register:update",
      [ipcRegister, conflict],
      409,
      "REGISTER_PERIOD_CONFLICT",
    );
    for (const db of [pair.rest, pair.desktop])
      db.exec(
        "CREATE TEMP TRIGGER synthetic_rollback BEFORE INSERT ON ot_duty_rows BEGIN SELECT RAISE(ABORT, 'Synthetic failure'); END;",
      );
    const failed = {
      description: "Synthetic change",
      rows: { add: [{ dutyDate: "2027-01-02" }] },
    };
    await pair.compare(
      { method: "PATCH", url: member, payload: failed },
      "ot:duty:update",
      [ipc.id, failed],
      409,
      "DUTY_CONSTRAINT",
    );
    await assertDutyPreserved();

    const renameTrain = { trainName: "Synthetic renamed train" };
    const renameStation = { stationName: "Synthetic renamed station" };
    await pair.compare(
      { method: "PATCH", url: "/api/trains/00042", payload: renameTrain },
      "train:update",
      ["00042", renameTrain],
      200,
    );
    await pair.compare(
      { method: "PATCH", url: "/api/stations/SYN-A", payload: renameStation },
      "station:update",
      ["SYN-A", renameStation],
      200,
    );
    await assertDutyPreserved();
    await pair.compare(
      { method: "DELETE", url: "/api/trains/00042" },
      "train:delete",
      ["00042"],
      204,
    );
    for (const station of ["SYN-A", "SYN-B"]) {
      await pair.compare(
        { method: "DELETE", url: "/api/stations/" + station },
        "station:delete",
        [station],
        204,
      );
    }
    await assertDutyPreserved();

    await pair.close();
    pair = openPair(directory);
    await assertDutyPreserved();
    const target = registerPath + "/" + register;
    await pair.compare(
      { method: "DELETE", url: target },
      "ot:register:delete",
      [ipcRegister],
      409,
      "REGISTER_DELETE_CONFIRMATION_REQUIRED",
    );
    await pair.compare(
      { method: "DELETE", url: target + "?confirm=true" },
      "ot:register:delete",
      [ipcRegister, { confirm: true }],
      204,
    );
    await pair.compare(
      { method: "GET", url: member },
      "ot:duty:get",
      [ipc.id],
      404,
      "DUTY_ENTRY_NOT_FOUND",
    );
    await pair.compare(
      { method: "GET", url: registerPath + "/" + unrelatedRegister },
      "ot:register:get",
      [unrelatedIpcRegister],
      200,
    );
    for (const db of [pair.rest, pair.desktop]) {
      expect(
        db.prepare("SELECT count(*) AS n FROM ot_duty_entries").get()?.n,
      ).toBe(0);
      expect(
        db.prepare("SELECT count(*) AS n FROM ot_duty_rows").get()?.n,
      ).toBe(0);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    }
  } finally {
    await pair.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
