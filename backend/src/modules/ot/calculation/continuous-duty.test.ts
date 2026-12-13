import {
  continuousDutyCandidate,
  savedContinuousDutyCandidate,
} from "./calculate-register.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { initializeDatabase } from "../../../database/connection.js";
import { createRegisterService } from "../register/register.service.js";
import { createDutyRepository } from "../duty-entry/duty.repository.js";
import { createDutyService } from "../duty-entry/duty.service.js";
import type { CreateDuty } from "../../../../../shared/validations/ot/duty-entry.js";

const group = "a9e1cf94-aaae-4dad-b188-2cf002fb47c1";
const journey = (
  number: string,
  departure: string,
  arrival: string,
  continuousDutyId?: string,
  continuousComplete?: boolean,
): CreateDuty => ({
  dutyType: "TRAIN_DUTY",
  dutyDate: departure.slice(0, 10),
  trainNumber: number,
  scheduledDepartureAt: departure,
  actualDepartureAt: departure,
  actualArrivalAt: arrival,
  continuousDutyId,
  continuousComplete,
});
const dutiesOn = (
  service: ReturnType<typeof createDutyService>,
  register: number,
) =>
  service
    .list(register, {})
    .items.flatMap((entry) => entry.rows)
    .filter((row) => row.calculatedDutyMinutes != null)
    .map((row) => [row.dutyDate, row.calculatedDutyMinutes]);

it("persists an open duty and completes the 11430/17629 example after reopening", () => {
  const folder = mkdtempSync(join(tmpdir(), "otta-continuous-"));
  const file = join(folder, "synthetic.sqlite");
  let db = initializeDatabase(file);
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    let service = createDutyService(db);
    const first = service.create(
      register,
      journey("11430", "2026-12-02T15:07", "2026-12-02T19:00", group),
    );
    expect(first.calculation?.effectiveSignOnAt).toBe("2026-12-02T14:07");
    expect(first.calculation?.effectiveSignOffAt).toBeNull();
    db.close();
    db = initializeDatabase(file);
    service = createDutyService(db);
    expect(service.get(first.id).continuousDutyId).toBe(group);
    const final = service.create(
      register,
      journey(
        "17629",
        "2026-12-03T06:00",
        "2026-12-03T10:20",
        "previous",
        true,
      ),
    );
    expect(final.calculation?.effectiveSignOnAt).toBeNull();
    expect(final.calculation?.effectiveSignOffAt).toBe("2026-12-03T11:20");
    expect(dutiesOn(service, register)).toEqual([
      ["2026-12-02", 593],
      ["2026-12-03", 680],
    ]);
    expect(final.calculation?.closingProgressiveMinutes).toBe(1273);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

it.each([2, 3, 4, 5])(
  "allocates the same-day span only once for %i trains",
  (count) => {
    const db = initializeDatabase(":memory:");
    try {
      const register = createRegisterService(db).create({
        periodFrom: "2026-12-01",
      }).id;
      const service = createDutyService(db);
      const entries = Array.from({ length: count }, (_, i) => {
        const hour = String(8 + i * 2).padStart(2, "0");
        return service.create(
          register,
          journey(
            String(11000 + i),
            `2026-12-02T${hour}:00`,
            `2026-12-02T${hour}:45`,
            i ? "previous" : group,
            i === count - 1,
          ),
        );
      });
      expect(dutiesOn(service, register)).toEqual([
        ["2026-12-02", 165 + (count - 1) * 120],
      ]);
      if (count > 2) {
        service.update(entries[1]!.id, { actualArrivalAt: "2026-12-02T10:55" });
        service.delete(entries[1]!.id);
        expect(dutiesOn(service, register)).toEqual([
          ["2026-12-02", 165 + (count - 1) * 120],
        ]);
      }
      expect(() =>
        service.create(
          register,
          journey("12999", "2026-12-02T09:30", "2026-12-02T10:00"),
        ),
      ).toThrow();
    } finally {
      db.close();
    }
  },
);

it("assigns one full intervening day across adjoining registers", () => {
  const db = initializeDatabase(":memory:");
  try {
    const registers = createRegisterService(db);
    const first = registers.create({ periodFrom: "2026-12-01" }).id;
    const next = registers.create({ periodFrom: "2026-12-15" }).id;
    const service = createDutyService(db);
    service.create(
      first,
      journey("11430", "2026-12-13T21:00", "2026-12-13T23:00", group),
    );
    service.create(
      next,
      journey(
        "17629",
        "2026-12-15T06:00",
        "2026-12-15T10:00",
        "previous",
        true,
      ),
    );
    expect(dutiesOn(service, first)).toEqual([
      ["2026-12-13", 240],
      ["2026-12-14", 1440],
    ]);
    expect(dutiesOn(service, next)).toEqual([["2026-12-15", 660]]);
  } finally {
    db.close();
  }
});

it("keeps independent duties and assigns an earlier row's single manual daily override once", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    const service = createDutyService(db);
    const independent = service.create(
      register,
      journey("11001", "2026-12-01T08:00", "2026-12-01T09:00"),
    );
    expect(independent.rows[0]?.calculatedDutyMinutes).toBe(180);
    const first = service.create(register, {
      ...journey("11430", "2026-12-02T08:00", "2026-12-02T09:00", group),
      rows: [{ dutyDate: "2026-12-02", manualDutyMinutes: 200 }],
    });
    const last = service.create(
      register,
      journey(
        "17629",
        "2026-12-02T10:30",
        "2026-12-02T11:00",
        "previous",
        true,
      ),
    );
    expect(service.get(first.id).rows[0]?.overrides.dutyMinutes).toBe(200);
    expect(last.rows[0]?.calculatedDutyMinutes).toBe(300);
    expect(last.rows[0]?.calculation?.effectiveDutyMinutes).toBe(200);
    expect(last.calculation?.closingProgressiveMinutes).toBe(380);
  } finally {
    db.close();
  }
});

it("links four saved journeys atomically and calculates the confirmed 44:30 duty", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    const service = createDutyService(db);
    const repo = createDutyRepository(db);
    const fixtures = [
      journey("17630", "2026-12-01T15:50", "2026-12-02T01:00"),
      journey("11429", "2026-12-02T01:30", "2026-12-02T07:20"),
      journey("11430", "2026-12-02T14:10", "2026-12-02T18:25"),
      journey("17629", "2026-12-02T23:00", "2026-12-03T10:20"),
    ];
    // Legacy entries can have individually inferred signing intervals that overlap.
    const ids = fixtures.map((header) => {
      const id = repo.insert(register, header);
      repo.insertRow(register, id, { dutyDate: header.dutyDate }, false);
      return id;
    });
    const originalRows = ids.map((id) => repo.rows(id)[0]!.id);
    expect(() =>
      service.update(ids[0]!, { continuousDutyId: group }),
    ).toThrow();
    expect(repo.get(ids[0]!)?.continuousDutyId).toBeUndefined();
    const appEntries = service.list(register, {}).items;
    const recovery = savedContinuousDutyCandidate(
      appEntries,
      appEntries.at(-1)!,
    );
    expect(recovery.map(({ id }) => id)).toEqual(ids);
    service.update(ids[3]!, {
      linkContinuousEntryIds: recovery.slice(0, -1).map(({ id }) => id),
    });
    const linked = service.get(ids[0]!);
    expect(linked.calculation?.effectiveSignOnAt).toBe("2026-12-01T14:50");
    expect(linked.calculation?.effectiveSignOffAt).toBeNull();
    const last = service.get(ids[3]!);
    expect(last.calculation?.effectiveSignOffAt).toBe("2026-12-03T11:20");
    expect(last.calculation?.closingProgressiveMinutes).toBe(2670);
    expect(dutiesOn(service, register)).toEqual([
      ["2026-12-01", 550],
      ["2026-12-02", 1440],
      ["2026-12-03", 680],
    ]);
    expect(ids.map((id) => repo.rows(id)[0]!.id)).toEqual(originalRows);
    expect(
      ids
        .slice(1)
        .every((id) => service.get(id).timings.calculatedSignOnAt === null),
    ).toBe(true);
    expect(
      ids
        .slice(0, -1)
        .every((id) => service.get(id).timings.calculatedSignOffAt === null),
    ).toBe(true);
    expect(() =>
      service.create(
        register,
        journey("12345", "2026-12-02T10:00", "2026-12-02T12:00"),
      ),
    ).toThrow();
  } finally {
    db.close();
  }
});

it("rolls back links when the selected train journeys genuinely overlap", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    const repo = createDutyRepository(db);
    const service = createDutyService(db);
    const one = repo.insert(
      register,
      journey("17630", "2026-12-01T15:50", "2026-12-02T01:00"),
    );
    const two = repo.insert(
      register,
      journey("11429", "2026-12-02T00:30", "2026-12-02T07:20"),
    );
    expect(() =>
      service.update(one, { linkContinuousEntryIds: [two] }),
    ).toThrow();
    expect(repo.get(one)?.continuousDutyId).toBeUndefined();
    expect(repo.get(two)?.continuousDutyId).toBeUndefined();
  } finally {
    db.close();
  }
});

it("detects the sequential four-train duty and extends only after confirmation", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    const service = createDutyService(db);
    const first = service.create(
      register,
      journey("17630", "2026-12-01T15:50", "2026-12-02T01:00"),
    );
    expect(first.continuousDutyId).toBeUndefined();
    for (const train of [
      journey("11429", "2026-12-02T01:30", "2026-12-02T07:20"),
      journey("11430", "2026-12-02T14:10", "2026-12-02T18:25"),
      journey("17629", "2026-12-02T23:00", "2026-12-03T10:20"),
    ]) {
      const current = service.list(register, {}).items;
      expect(
        continuousDutyCandidate(current, train.actualDepartureAt, null)?.kind,
      ).toBe("confirm");
      const added = service.create(register, {
        ...train,
        continuousDutyId: "previous",
        continuousComplete: null,
      });
      expect(added.continuousComplete).toBeNull();
      expect(added.calculation?.effectiveSignOnAt).toBeNull();
      expect(service.get(first.id).calculation?.effectiveSignOffAt).toBeNull();
    }
    expect(dutiesOn(service, register)).toEqual([
      ["2026-12-01", 550],
      ["2026-12-02", 1440],
      ["2026-12-03", 680],
    ]);
    expect(
      service.list(register, {}).items.at(-1)?.calculation
        ?.closingProgressiveMinutes,
    ).toBe(2670);
  } finally {
    db.close();
  }
});

it("automatically continues an explicitly open duty and preserves a manual Sign Off", () => {
  const db = initializeDatabase(":memory:");
  try {
    const register = createRegisterService(db).create({
      periodFrom: "2026-12-01",
    }).id;
    const service = createDutyService(db);
    service.create(
      register,
      journey("17630", "2026-12-01T15:50", "2026-12-01T20:00", group, false),
    );
    const final = service.create(register, {
      ...journey("11429", "2026-12-02T06:00", "2026-12-02T09:00"),
      manualSignOffAt: "2026-12-02T10:05",
    });
    expect(final.continuousDutyId).toBe(group);
    expect(final.continuousComplete).toBe(true);
    expect(final.calculation?.effectiveSignOffAt).toBe("2026-12-02T10:05");
    const existing = service.list(register, {}).items;
    expect(
      continuousDutyCandidate(existing, "2026-12-02T10:15", null),
    ).toBeUndefined();
    expect(savedContinuousDutyCandidate(existing, final)).toEqual([]);
  } finally {
    db.close();
  }
});
