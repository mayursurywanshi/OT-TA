import assert from "node:assert/strict";
import type { WebContents } from "electron";
import type { z } from "zod";
import type { dutyResponse } from "../../../../shared/validations/ot/duty-entry.js";

// Only the main-process smoke runner calls this with fixed synthetic arguments.
export async function runBusinessSmoke(
  contents: WebContents,
  reopen: () => void,
  verifyReleaseUi?: (register: number) => Promise<void>,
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
      scheduledDepartureAt: "2026-12-03T23:45",
      actualDepartureAt: "2026-12-03T23:45",
      manualLateMemo: true,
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
  const release = verifyReleaseUi ? await verifyReleaseUiFixture() : undefined;
  return {
    operations: 20,
    reopened: true,
    snapshotsPreserved: true,
    calculationsVerified: true,
    release,
  };

  async function verifyReleaseUiFixture() {
    type Duty = z.infer<typeof dutyResponse>;
    const createRegister = async (employeeName: string) =>
      (
        await success<{ id: number }>("ot.register.create", {
          periodFrom: "2026-12-01",
          employeeName,
        })
      ).id;
    const train = (
      day: number,
      departure: string,
      arrival: string,
      next = day,
    ) => ({
      dutyType: "TRAIN_DUTY",
      dutyDate: date(day),
      trainNumber: "00123",
      fromStationCode: "NED",
      toStationCode: "ASR",
      scheduledDepartureAt: date(day) + "T" + departure,
      actualDepartureAt: date(day) + "T" + departure,
      scheduledArrivalAt: date(next) + "T" + arrival,
      actualArrivalAt: date(next) + "T" + arrival,
    });
    function date(day: number) {
      return `2026-12-${String(day).padStart(2, "0")}`;
    }
    const expectedMinutes = [235, 251, 245, 2295];
    const targets = [
      { ...train(6, "22:00", "23:55"), actualArrivalAt: date(7) + "T00:10" },
      { ...train(6, "22:00", "23:55"), actualArrivalAt: date(7) + "T00:11" },
      { ...train(6, "22:00", "00:05", 7), actualArrivalAt: date(6) + "T23:59" },
      {
        ...train(3, "09:37", "21:45", 4),
        trainNumber: "12715",
        scheduledDepartureAt: date(3) + "T09:30",
      },
    ];
    for (const [index, target] of targets.entries()) {
      const id = await createRegister(`Synthetic boundary ${index + 1}`);
      const entry = await success<Duty>("ot.dutyEntry.create", id, {
        ...target,
        ...(index === 1 && { manualLateMemo: true }),
      });
      assert.equal(
        entry.calculation?.closingProgressiveMinutes,
        expectedMinutes[index],
      );
      if (index < 3) {
        const actualDate = target.actualArrivalAt.slice(0, 10);
        const recorded =
          index === 1 ? target.actualArrivalAt : target.scheduledArrivalAt;
        assert.deepEqual(
          entry.rows.map((row) => row.dutyDate),
          [date(6), date(7)],
        );
        assert.equal(
          entry.rows.find((row) => row.dutyDate === actualDate)?.calculation
            ?.journeyProjection?.arrival.value,
          recorded,
        );
        assert.deepEqual(
          entry.rows
            .filter((row) => row.lateMemoState === "required")
            .map((row) => row.dutyDate),
          index === 1 ? [date(7)] : [],
        );
      }
      await success("ot.register.delete", id, { confirm: true });
    }

    const nine = await createRegister("Synthetic nine rows");
    const create = (input: object) =>
      success<Duty>("ot.dutyEntry.create", nine, input);
    const maintenance = (day: number) => ({
      dutyDate: date(day),
      dutyType: "MAINTENANCE",
      manualSignOnAt: date(day) + "T09:00",
    });
    const first = await create(maintenance(1));
    await create(train(2, "08:00", "10:00"));
    await create(train(3, "08:00", "18:47"));
    const rest = await create({ dutyDate: date(4), dutyType: "TR" });
    await create({ dutyDate: date(5), dutyType: "LAP" });
    const overnight = await create({
      ...train(6, "22:00", "06:00", 7),
      actualArrivalAt: date(7) + "T06:30",
    });
    await create({
      dutyDate: date(8),
      dutyType: "IN_ROUTE",
      inRouteClassification: "full-transit-day",
    });
    await create({
      dutyDate: date(9),
      dutyType: "OTHER",
      description: "Synthetic",
      manualSignOnAt: date(9) + "T09:00",
      manualSignOffAt: date(9) + "T13:15",
    });
    await success("ot.dutyEntry.update", first.id, {
      rows: {
        update: [{ id: first.rows[0]!.id, progressiveOverrideMinutes: 480 }],
      },
    });
    await success("ot.dutyEntry.update", rest.id, {
      rows: { update: [{ id: rest.rows[0]!.id, manualDutyMinutes: 0 }] },
    });
    const read = async () =>
      (await success<{ items: Duty[] }>("ot.dutyEntry.list", nine, {})).items;
    const baseline = await read();
    assert.equal(baseline.at(-1)?.calculation?.closingProgressiveMinutes, 3812);
    await success("ot.dutyEntry.update", overnight.id, {
      actualArrivalAt: date(7) + "T06:46",
    });
    const updated = await read();
    const ids = (entries: Duty[]) =>
      entries.flatMap((entry) => entry.rows.map((row) => row.id));
    assert.equal(ids(updated).length, 9);
    assert.deepEqual(ids(updated), ids(baseline));
    assert.equal(updated.at(-1)?.calculation?.closingProgressiveMinutes, 3828);
    reopen();
    assert.deepEqual(await read(), updated);

    for (let day = 10; day <= 14; day++) await create(maintenance(day));
    await verifyReleaseUi!(nine);
    const { items } = await success<{
      items: Array<{
        id: number;
        pages: number;
        registerId: number;
        integrity: string;
      }>;
    }>("documents.list", {});
    const document = items.find((item) => item.registerId === nine);
    assert.ok(document);
    assert.equal(document.pages, 2);
    assert.equal(document.integrity, "verified");
    reopen();
    assert.deepEqual(await success("documents.verify", document.id), {
      integrity: "verified",
    });
    return {
      boundaryMinutes: expectedMinutes,
      nineRows: [3812, 3828],
      pdfPages: 2,
      documentVerifiedAfterReopen: true,
    };
  }
}
