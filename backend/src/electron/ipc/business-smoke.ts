import assert from "node:assert/strict";
import type { WebContents } from "electron";
import type { z } from "zod";
import type { dutyResponse } from "../../../../shared/validations/ot/duty-entry.js";

// Only the main-process smoke runner calls this with fixed synthetic arguments.
export async function runBusinessSmoke(
  contents: WebContents,
  reopen: () => void,
) {
  const call = (method: string, ...args: unknown[]) =>
    contents.executeJavaScript(
      `window.otTa.${method}(...${JSON.stringify(args)})`,
    ) as Promise<
      { ok: true; data: unknown } | { ok: false; error: { code: string } }
    >;
  const success = async <T>(method: string, ...args: unknown[]) => {
    const result = await call(method, ...args);
    assert.equal(result.ok, true, method);
    if (!result.ok) throw new Error("Desktop smoke operation failed.");
    return result.data as T;
  };
  const reject = async (method: string, code: string, ...args: unknown[]) => {
    const result = await call(method, ...args);
    assert.equal(result.ok, false, method);
    if (!result.ok) assert.equal(result.error.code, code);
  };

  const { id: register } = await success<{ id: number }>("ot.register.create", {
    periodFrom: "2026-12-01",
  });
  assert.equal(
    (await success<{ period: { to: string } }>("ot.register.get", register))
      .period.to,
    "2026-12-14",
  );
  assert.equal(
    (await success<{ items: unknown[] }>("ot.register.list")).items.length,
    1,
  );
  await success("ot.register.update", register, { designation: "Synthetic" });
  await reject("ot.register.create", "REQUEST_ERROR", {
    periodFrom: "2026-02-30",
    unknown: true,
  });

  await success("station.create", {
    stationCode: "otta-a",
    stationName: "Synthetic Origin",
  });
  await success("station.list", { search: "origin" });
  await success("station.get", "OTTA-A");
  await success("train.create", {
    trainNumber: "00042",
    trainName: "Synthetic Train",
    fromStationCode: "OTTA-A",
  });
  await success("train.list", { search: "0042" });
  await success("train.get", "00042");
  const { id: duty } = await success<{ id: number }>(
    "ot.dutyEntry.create",
    register,
    {
      dutyType: "TRAIN_DUTY",
      dutyDate: "2026-12-03",
      trainNumber: "00042",
      trainName: "Synthetic Train",
      fromStationCode: "OTTA-A",
      fromStationName: "Synthetic Origin",
      actualDepartureAt: "2026-12-03T23:45",
      scheduledArrivalAt: "2026-12-04T02:14",
      rows: [
        { dutyDate: "2026-12-03" },
        { dutyDate: "2026-12-04", manualDutyMinutes: 0 },
      ],
    },
  );
  await success("ot.dutyEntry.list", register, { date: "2026-12-04" });
  await success("ot.dutyEntry.update", duty, {
    actualArrivalAt: "2026-12-04T02:30",
  });
  const original = await success<z.infer<typeof dutyResponse>>(
    "ot.dutyEntry.get",
    duty,
  );
  assert.equal(original.calculation?.status, "completed");
  assert.equal(original.calculation.closingProgressiveMinutes, 75);
  assert.equal(original.calculation.effectiveSignOffAt, "2026-12-04T03:30");
  assert.deepEqual(
    original.rows.map(({ calculatedDutyMinutes }) => calculatedDutyMinutes),
    [75, 210],
  );
  assert.deepEqual(
    original.rows.map(({ lateMemoState }) => lateMemoState),
    ["not-required", "required"],
  );
  assert.equal(original.rows[1]?.calculation?.effectiveDutyMinutes, 0);
  assert.equal(
    original.rows[1]?.calculation?.journeyProjection?.departure.state,
    "not-applicable",
  );
  await reject(
    "ot.register.delete",
    "REGISTER_DELETE_CONFIRMATION_REQUIRED",
    register,
  );

  await success("station.update", "OTTA-A", {
    stationName: "Synthetic renamed station",
  });
  await success("train.update", "00042", {
    trainName: "Synthetic renamed train",
  });
  assert.equal(await success("train.delete", "00042"), null);
  assert.equal(await success("station.delete", "OTTA-A"), null);
  reopen();
  assert.deepEqual(await success("ot.dutyEntry.get", duty), original);
  assert.equal(await success("ot.dutyEntry.delete", duty), null);
  assert.equal(
    await success("ot.register.delete", register, { confirm: true }),
    null,
  );
  return {
    operations: 20,
    reopened: true,
    snapshotsPreserved: true,
    calculationsVerified: true,
  };
}
