import { expect, it, vi } from "vitest";
import { initializeDatabase } from "../../../../../backend/src/database/connection.js";
import { createDutyService } from "../../../../../backend/src/modules/ot/duty-entry/duty.service.js";
import { createRegisterService } from "../../../../../backend/src/modules/ot/register/register.service.js";
import type { TrainLookupResult } from "../../../../../shared/types/train/online-lookup.js";
import { dutyResponse } from "../../../../../shared/validations/ot/duty-entry.js";
import { createOnlineLookupApi } from "../../train/common/online-lookup-api.js";
import { dailyDefaults, dailyDraft } from "./daily-duty-data.js";
import { dutyPayload, makeDraft } from "./duty-form-data.js";

const date = "2026-12-06";
const errorCodes = [
  "disabled",
  "credential-unavailable",
  "offline",
  "authentication",
  "permission",
  "timeout",
  "rate-limited",
  "quota",
  "provider-unavailable",
  "invalid-response",
  "cancelled",
] as const;
const failures: TrainLookupResult[] = [
  ...errorCodes.map((code) => ({ kind: "error" as const, code })),
  { kind: "unavailable", reason: "train-not-found" },
  { kind: "unavailable", reason: "no-historical-data" },
  { kind: "unavailable", reason: "no-run" },
];

for (const [mode, updating] of [
  ["Daily", false],
  ["Daily", true],
  ["Advanced", false],
  ["Advanced", true],
] as const) {
  const samples = failures.map(
    (failure) =>
      [
        failure.kind === "error"
          ? failure.code
          : failure.kind === "unavailable"
            ? failure.reason
            : "",
        failure,
      ] as const,
  );
  it.each(samples)(
    `${mode} ${updating ? "Edit" : "Add"} saves manually after %s`,
    async (_label, failure) => {
      const lookup = vi.fn().mockResolvedValue(failure);
      const capability = vi.fn();
      const api = createOnlineLookupApi({
        capability,
        lookup,
        credentialStatus: vi.fn(),
        selectCredential: vi.fn(),
        clearCredential: vi.fn(),
        cancel: vi.fn(),
      });
      const db = initializeDatabase(":memory:");
      try {
        const register = createRegisterService(db).create({ periodFrom: date });
        const duties = createDutyService(db);
        const previous = updating
          ? dutyResponse.parse(
              duties.create(register.id, {
                dutyType: "TRAIN_DUTY",
                dutyDate: date,
                trainNumber: "00123",
                actualDepartureAt: date + "T08:00",
                actualArrivalAt: date + "T10:00",
              }),
            )
          : undefined;
        const manual = makeDraft(date, previous);
        manual.trainNumber = "00123";
        manual.actualDepartureAt = date + "T08:00";
        manual.actualArrivalAt = date + "T10:15";
        const daily = dailyDefaults(date, previous);
        daily.number = "00123";
        daily.clocks.actualDepartureAt = "08:00";
        daily.clocks.actualArrivalAt = "10:15";
        daily.dates.actualArrivalAt = date;
        const draft = mode === "Daily" ? dailyDraft(daily, previous) : manual;
        const snapshot = JSON.stringify(draft);
        expect(
          await api.lookup({
            requestId: "fallback",
            trainNumber: "00123",
            originServiceDate: date,
          }),
        ).toEqual(failure);
        expect(JSON.stringify(draft)).toBe(snapshot);
        expect(duties.list(register.id, {}).items).toHaveLength(
          updating ? 1 : 0,
        );
        const save = dutyPayload(draft, previous);
        if (!save.parsed.success) throw save.parsed.error;
        const result =
          save.kind === "create"
            ? duties.create(register.id, save.parsed.data)
            : duties.update(previous!.id, save.parsed.data);
        expect(result.train.number).toBe("00123");
        expect(result.timings.actualArrivalAt).toBe(date + "T10:15");
        expect(duties.list(register.id, {}).items).toHaveLength(1);
        expect(lookup).toHaveBeenCalledTimes(1);
      } finally {
        db.close();
      }
    },
  );
}
