import { z } from "zod";
import {
  dutyDate,
  dutyHeader,
} from "../../../../../shared/validations/ot/duty-entry.js";
import { continuousDutyCandidate } from "../calculation/calculate-register.js";
import { nextMidnight } from "../calculation/civil-time.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { DutyEntry } from "../../../../../shared/types/ot/duty-entry.js";
import type {
  CreateDuty,
  DutyHeader,
  DutyList,
  UpdateDuty,
} from "../../../../../shared/validations/ot/duty-entry.js";
import { transaction } from "../../../database/migrations.js";
import {
  dutyReadModel,
  hasManualValues,
  recalculateConnectedDuties,
} from "./duty.calculation.js";
import { createDutyRepository } from "./duty.repository.js";
import { RegisterError, registerOperation } from "../common/ot.errors.js";

const correctionTiming = dutyHeader.pick({
  scheduledDepartureAt: true,
  scheduledArrivalAt: true,
  actualDepartureAt: true,
  actualArrivalAt: true,
  fromStationCode: true,
  toStationCode: true,
});
const correctionRequest = z.strictObject({
  journeys: z
    .array(
      z.strictObject({
        trainNumber: z.string().regex(/^[A-Z0-9]{4,6}$/),
        date: dutyDate,
        fill: correctionTiming.optional(),
      }),
    )
    .min(2)
    .max(30),
  signOnAt: dutyHeader.shape.manualSignOnAt.unwrap().unwrap(),
  signOffAt: dutyHeader.shape.manualSignOffAt.unwrap().unwrap(),
});

function writableHeader(entry: DutyEntry): DutyHeader {
  return {
    dutyType: entry.type,
    inRouteClassification: entry.inRouteClassification,
    dutyDate: entry.dutyDate,
    journeyDate: entry.journeyDate,
    continuousDutyId: entry.continuousDutyId,
    continuousComplete: entry.continuousComplete,
    description: entry.description,
    trainNumber: entry.train.number,
    trainName: entry.train.name,
    fromStationCode: entry.train.from.code,
    fromStationName: entry.train.from.name,
    toStationCode: entry.train.to.code,
    toStationName: entry.train.to.name,
    trainSource: entry.train.source,
    trainRetrievedAt: entry.train.retrievedAt,
    scheduledDepartureAt: entry.timings.scheduledDepartureAt,
    scheduledArrivalAt: entry.timings.scheduledArrivalAt,
    actualDepartureAt: entry.timings.actualDepartureAt,
    manualDepartureAt: entry.timings.manualDepartureAt,
    manualLateMemo: entry.manualLateMemo,
    actualArrivalAt: entry.timings.actualArrivalAt,
    manualSignOnAt: entry.overrides.signOnAt,
    manualSignOffAt: entry.overrides.signOffAt,
  };
}

const trainFields = [
  "journeyDate",
  "trainNumber",
  "trainName",
  "fromStationCode",
  "fromStationName",
  "toStationCode",
  "toStationName",
  "trainSource",
  "trainRetrievedAt",
  "scheduledDepartureAt",
  "scheduledArrivalAt",
  "actualDepartureAt",
  "manualDepartureAt",
  "actualArrivalAt",
] as const satisfies readonly (keyof DutyHeader)[];
const calculationInputs = [
  "continuousDutyId",
  "continuousComplete",
  "inRouteClassification",
  "fromStationName",
  "toStationName",
  "dutyType",
  "dutyDate",
  "journeyDate",
  "trainNumber",
  "fromStationCode",
  "toStationCode",
  "scheduledDepartureAt",
  "scheduledArrivalAt",
  "actualDepartureAt",
  "manualDepartureAt",
  "actualArrivalAt",
  "manualSignOnAt",
  "manualSignOffAt",
  "manualLateMemo",
] as const satisfies readonly (keyof DutyHeader)[];

function isZeroDuty(type: DutyHeader["dutyType"]) {
  return type === "TR" || type === "LAP";
}

function validate(
  header: DutyHeader,
  rows: readonly { dutyDate: string; manualDutyMinutes?: number | null }[],
  period: { from: string; to: string },
) {
  if (
    (header.continuousDutyId &&
      header.dutyType !== "TRAIN_DUTY" &&
      (header.dutyType !== "MAINTENANCE" ||
        header.continuousComplete !== false)) ||
    (header.continuousComplete && !header.continuousDutyId)
  )
    throw new RegisterError("DUTY_TYPE_FIELDS");
  for (const date of [header.dutyDate, ...rows.map((row) => row.dutyDate)]) {
    if (date < period.from || date > period.to)
      throw new RegisterError("DUTY_DATE_OUTSIDE_PERIOD");
  }
  if (new Set(rows.map((row) => row.dutyDate)).size !== rows.length) {
    throw new RegisterError("DUTY_ROW_DATE_CONFLICT");
  }
  if (
    header.dutyType !== "IN_ROUTE" &&
    header.inRouteClassification &&
    header.inRouteClassification !== "unknown"
  ) {
    throw new RegisterError("DUTY_TYPE_FIELDS");
  }
  if (header.dutyType !== "TRAIN_DUTY" && header.manualLateMemo != null)
    throw new RegisterError("DUTY_TYPE_FIELDS");
  if (
    header.dutyType !== "TRAIN_DUTY" &&
    header.dutyType !== "IN_ROUTE" &&
    trainFields.some((key) => header[key] != null)
  ) {
    throw new RegisterError("DUTY_TYPE_FIELDS");
  }
  if (
    isZeroDuty(header.dutyType) &&
    (header.manualSignOnAt ||
      header.manualSignOffAt ||
      rows.some((row) => (row.manualDutyMinutes ?? 0) > 0))
  ) {
    throw new RegisterError("DUTY_TYPE_FIELDS");
  }
  for (const [start, end] of [
    [header.scheduledDepartureAt, header.scheduledArrivalAt],
    [header.actualDepartureAt, header.actualArrivalAt],
    [header.manualSignOnAt, header.manualSignOffAt],
  ]) {
    if (start && end && start > end)
      throw new RegisterError("DUTY_TIME_SEQUENCE");
  }
}

export function createDutyService(database: DatabaseSync) {
  const repo = createDutyRepository(database);
  const operation = <T>(work: () => T) =>
    registerOperation(work, "DUTY_CONSTRAINT");
  function requireRegister(id: number) {
    const register = repo.register(id);
    if (!register) throw new RegisterError("REGISTER_NOT_FOUND");
    return register;
  }
  function requireEntry(id: number) {
    const entry = repo.get(id);
    if (!entry) throw new RegisterError("DUTY_ENTRY_NOT_FOUND");
    return entry;
  }
  function previousOpenDuty(date: string, exclude?: number) {
    const entries = repo.continuousEntries().filter(({ id }) => id !== exclude);
    const closed = new Set(
      entries
        .filter(({ continuousComplete }) => continuousComplete)
        .map(({ continuousDutyId }) => continuousDutyId),
    );
    const prior = entries.findLast(
      (entry) => entry.dutyDate <= date && !closed.has(entry.continuousDutyId),
    )?.continuousDutyId;
    if (!prior)
      throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
        {
          stage: "allocation",
          entryId: null,
          detail: { code: "NO_ONGOING_DUTY" },
        },
      ]);
    return prior;
  }

  function linkSavedJourneys(
    entry: DutyEntry,
    otherIds: number[],
    confirmedCorrection = false,
  ) {
    const ids = [entry.id, ...otherIds];
    if (new Set(ids).size !== ids.length)
      throw new RegisterError("DUTY_ROW_ASSOCIATION");
    const journeys = ids.map(requireEntry);
    if (
      journeys.some(
        (journey) =>
          journey.registerId !== entry.registerId ||
          journey.type !== "TRAIN_DUTY" ||
          (!confirmedCorrection && journey.continuousDutyId) ||
          !journey.timings.actualDepartureAt,
      )
    )
      throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
        {
          stage: "allocation",
          entryId: entry.id,
          detail: { code: "INVALID_SAVED_JOURNEY_LINK" },
        },
      ]);
    journeys.sort(
      (a, b) =>
        a.timings.actualDepartureAt!.localeCompare(
          b.timings.actualDepartureAt!,
        ) || a.id - b.id,
    );
    if (
      !journeys.at(-1)?.timings.actualArrivalAt ||
      (confirmedCorrection &&
        repo
          .continuousEntries()
          .some(
            (member) =>
              !ids.includes(member.id) &&
              journeys.some(
                (journey) =>
                  journey.continuousDutyId === member.continuousDutyId,
              ),
          ))
    ) {
      throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
        {
          stage: "allocation",
          entryId: entry.id,
          detail: { code: "INVALID_SAVED_JOURNEY_LINK" },
        },
      ]);
    }
    if (
      journeys.some(
        (journey, index) =>
          (index > 0 && journey.overrides.signOnAt) ||
          (index < journeys.length - 1 && journey.overrides.signOffAt),
      )
    )
      throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
        {
          stage: "allocation",
          entryId: entry.id,
          detail: { code: "INVALID_SAVED_JOURNEY_LINK" },
        },
      ]);
    const group = randomUUID();
    for (const [index, journey] of journeys.entries()) {
      const timestamp = new Date(
        Math.max(Date.now(), Date.parse(journey.updatedAt) + 1),
      ).toISOString();
      repo.update(
        journey.id,
        {
          continuousDutyId: group,
          continuousComplete: index === journeys.length - 1,
        },
        timestamp,
        true,
      );
      repo.invalidateRows(journey.id, false, timestamp);
    }
    recalculateConnectedDuties(repo, entry.registerId, [group]);
  }

  function detectNewDuty(
    register: ReturnType<typeof requireRegister>,
    header: DutyHeader,
    confirmedIds: readonly number[] | undefined,
  ) {
    if (header.dutyType !== "TRAIN_DUTY" || !header.actualDepartureAt) return;
    const confirmed =
      header.continuousDutyId === "previous" &&
      header.continuousComplete === null;
    if (header.continuousDutyId && !confirmed) return;
    const nearby = repo.continuousEntries().filter((entry) => {
      if (entry.registerId === register.id) return false;
      const prior = repo.register(entry.registerId);
      return (
        prior &&
        nextMidnight(`${prior.to}T00:00`).slice(0, 10) === register.from
      );
    });
    const candidate = continuousDutyCandidate(
      [...repo.list(register.id), ...nearby],
      header.actualDepartureAt,
      header.manualSignOnAt,
    );
    const previousJourneys =
      candidate?.kind === "confirm" ? candidate.previousJourneys : [];
    const matchesConfirmation =
      candidate?.kind === "confirm" &&
      (confirmedIds
        ? confirmedIds.length === previousJourneys.length &&
          previousJourneys.every(({ id }, index) => confirmedIds[index] === id)
        : previousJourneys.length === 1);
    if (
      !candidate ||
      (confirmed && !matchesConfirmation) ||
      (candidate.kind === "confirm" && !confirmed)
    ) {
      if (confirmed)
        throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
          {
            stage: "allocation",
            entryId: null,
            detail: { code: "NO_ONGOING_DUTY" },
          },
        ]);
      return;
    }
    const previous = candidate.previous;
    const group = previous.continuousDutyId ?? randomUUID();
    for (const member of candidate.kind === "confirm"
      ? previousJourneys
      : [previous]) {
      const timestamp = new Date(
        Math.max(Date.now(), Date.parse(member.updatedAt) + 1),
      ).toISOString();
      repo.update(
        member.id,
        { continuousDutyId: group, continuousComplete: false },
        timestamp,
        true,
      );
      repo.invalidateRows(member.id, false, timestamp);
    }
    header.continuousDutyId = group;
    // A manual Sign Off closes the duty. An inferred Sign Off remains revisable.
    header.continuousComplete = header.manualSignOffAt
      ? true
      : header.actualArrivalAt
        ? null
        : false;
  }

  function applyConfirmedCorrection(input: unknown) {
    return operation(() =>
      transaction(database, () => {
        const request = correctionRequest.parse(input);
        const first = request.journeys[0]!;
        const possible = repo
          .registersForJourney(first.trainNumber, first.date)
          .map((id) => {
            const entries = repo.list(id);
            return request.journeys.map((identity) =>
              entries.filter(
                (entry) =>
                  entry.type === "TRAIN_DUTY" &&
                  entry.train.number === identity.trainNumber &&
                  entry.dutyDate === identity.date,
              ),
            );
          })
          .filter((matches) =>
            matches.every((entries) => entries.length === 1),
          );
        if (possible.length !== 1)
          throw new RegisterError("DUTY_ROW_ASSOCIATION");
        const matches = possible[0]!.map(([entry]) => entry!);
        if (new Set(matches.map(({ id }) => id)).size !== matches.length)
          throw new RegisterError("DUTY_ROW_ASSOCIATION");
        let previousDeparture = "";
        const completedMembers = matches.map((entry, index) => {
          const header = writableHeader(entry);
          const patch: Partial<DutyHeader> = {
            ...request.journeys[index]!.fill,
          };
          if (index === 0) patch.manualSignOnAt = request.signOnAt;
          if (index === matches.length - 1)
            patch.manualSignOffAt = request.signOffAt;
          for (const key of Object.keys(patch) as (keyof DutyHeader)[]) {
            if (
              patch[key] == null ||
              (header[key] != null && header[key] !== patch[key])
            )
              throw new RegisterError("DUTY_ROW_ASSOCIATION");
          }
          const merged = { ...header, ...patch };
          const departure = merged.actualDepartureAt;
          if (!departure || departure <= previousDeparture)
            throw new RegisterError("DUTY_TIME_SEQUENCE");
          previousDeparture = departure;
          validate(merged, entry.rows, requireRegister(entry.registerId));
          const timestamp = new Date(
            Math.max(Date.now(), Date.parse(entry.updatedAt) + 1),
          ).toISOString();
          repo.update(entry.id, patch, timestamp, true);
          return requireEntry(entry.id);
        });
        linkSavedJourneys(
          completedMembers[0]!,
          completedMembers.slice(1).map(({ id }) => id),
          true,
        );
      }),
    );
  }

  const list = (register: number, query: DutyList) => {
    const entries = dutyReadModel(
      requireRegister(register),
      repo.list(register),
      repo.continuousEntries(),
    );
    return entries.filter(
      (entry) =>
        (!query.dutyType || entry.type === query.dutyType) &&
        (!query.date ||
          entry.dutyDate === query.date ||
          entry.rows.some((row) => row.dutyDate === query.date)),
    );
  };
  const detail = (id: number) =>
    list(requireEntry(id).registerId, {}).find((entry) => entry.id === id)!;
  return {
    applyConfirmedCorrection,
    readRegisterSnapshot: <Header>(
      register: number,
      readHeader: () => Header,
    ) =>
      operation(() =>
        transaction(
          database,
          () => ({
            record: readHeader(),
            entries: list(register, {}),
          }),
          "read",
        ),
      ),
    create: (
      register: number,
      { rows = [], confirmContinuousEntryIds, ...header }: CreateDuty,
    ) =>
      operation(() =>
        transaction(database, () => {
          const period = requireRegister(register);
          if (
            header.continuousDutyId &&
            header.continuousComplete === undefined
          )
            header.continuousComplete = false;
          detectNewDuty(period, header, confirmContinuousEntryIds);
          if (header.continuousDutyId === "previous")
            header.continuousDutyId = previousOpenDuty(header.dutyDate);
          validate(header, rows, period);
          const id = repo.insert(register, header);
          for (const row of rows)
            repo.insertRow(register, id, row, isZeroDuty(header.dutyType));
          recalculateConnectedDuties(repo, register, [header.continuousDutyId]);
          return detail(id);
        }),
      ),
    get: (id: number) =>
      operation(() => transaction(database, () => detail(id), "read")),
    list: (register: number, query: DutyList) =>
      operation(() =>
        transaction(database, () => ({ items: list(register, query) }), "read"),
      ),
    update: (
      id: number,
      { rows, linkContinuousEntryIds, ...patch }: UpdateDuty,
    ) =>
      operation(() =>
        transaction(database, () => {
          const entry = requireEntry(id);
          if (linkContinuousEntryIds) {
            if (rows || Object.keys(patch).length)
              throw new RegisterError("DUTY_TYPE_FIELDS");
            linkSavedJourneys(entry, linkContinuousEntryIds);
            return detail(id);
          }
          const current = writableHeader(entry);
          if (patch.continuousDutyId === "previous")
            patch.continuousDutyId = previousOpenDuty(
              patch.dutyDate ?? current.dutyDate,
              id,
            );
          const merged = { ...current, ...patch };
          const existing = repo.rows(id);
          const byId = new Map(existing.map((row) => [row.id, row]));
          const changes = rows?.update ?? [];
          const removal = rows?.remove ?? [];
          const additions = rows?.add ?? [];
          const touched = [...removal, ...changes.map((row) => row.id)];
          if (
            new Set(touched).size !== touched.length ||
            touched.some((rowId) => !byId.has(rowId))
          ) {
            throw new RegisterError("DUTY_ROW_ASSOCIATION");
          }
          for (const rowId of removal) {
            const row = byId.get(rowId)!;
            if (hasManualValues(row) && row.generated) {
              throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
                {
                  stage: "allocation",
                  entryId: id,
                  detail: { code: "GENERATED_ROW_HAS_MANUAL_VALUES", rowId },
                },
              ]);
            }
          }
          const changesById = new Map(changes.map((row) => [row.id, row]));
          const removed = new Set(removal);
          const finalRows = existing
            .filter((row) => !removed.has(row.id))
            .map((row) => {
              return {
                dutyDate: row.dutyDate,
                manualDutyMinutes: row.overrides.dutyMinutes,
                ...changesById.get(row.id),
              };
            });
          validate(
            merged,
            [...finalRows, ...additions],
            requireRegister(entry.registerId),
          );
          const timestamp = new Date(
            Math.max(Date.now(), Date.parse(entry.updatedAt) + 1),
          ).toISOString();
          const invalidate = calculationInputs.some(
            (key) => (current[key] ?? null) !== (merged[key] ?? null),
          );
          const rowDatesChanged =
            removal.length ||
            additions.length ||
            changes.some(
              (row) =>
                row.dutyDate !== undefined &&
                row.dutyDate !== byId.get(row.id)?.dutyDate,
            );
          repo.update(id, patch, timestamp, invalidate);
          for (const rowId of removal) repo.deleteRow(rowId);
          for (const row of changes) {
            const existingRow = byId.get(row.id);
            if (!existingRow) throw new RegisterError("DUTY_ROW_ASSOCIATION");
            repo.updateRow(existingRow, row, timestamp);
          }
          const zero = isZeroDuty(merged.dutyType);
          for (const row of additions) {
            repo.insertRow(entry.registerId, id, row, zero);
          }
          if (invalidate || rowDatesChanged)
            repo.invalidateRows(id, zero, timestamp);
          if (
            invalidate ||
            rowDatesChanged ||
            changes.some(
              (row) =>
                row.manualDutyMinutes !== undefined ||
                row.progressiveOverrideMinutes !== undefined ||
                row.order !== undefined,
            )
          )
            recalculateConnectedDuties(
              repo,
              entry.registerId,
              [entry.continuousDutyId, merged.continuousDutyId],
              removal.map((id) => byId.get(id)!),
            );
          return detail(id);
        }),
      ),
    delete: (id: number) =>
      operation(() =>
        transaction(database, () => {
          const entry = requireEntry(id);
          repo.delete(id);
          recalculateConnectedDuties(repo, entry.registerId, [
            entry.continuousDutyId,
          ]);
        }),
      ),
  };
}
