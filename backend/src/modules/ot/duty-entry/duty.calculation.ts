import { nextMidnight } from "../calculation/civil-time.js";
import {
  calculateRegister,
  isIncompleteCalculationIssue,
  type RegisterCalculationResult,
} from "../calculation/calculate-register.js";
import { RegisterError } from "../common/ot.errors.js";
import { createDutyRepository, type StoredDutyRow } from "./duty.repository.js";

type Repository = ReturnType<typeof createDutyRepository>;
type Register = NonNullable<ReturnType<Repository["register"]>>;
type Entry = ReturnType<Repository["list"]>[number];

export function hasManualValues(row: StoredDutyRow) {
  return (
    Object.values(row.overrides).some((value) => value !== null) ||
    Object.values(row.rest).some((value) => value !== null)
  );
}

function blockingIssues(result: RegisterCalculationResult, entries: Entry[]) {
  return result.issues.filter(
    (issue) => !isIncompleteCalculationIssue(issue, entries),
  );
}

function compute(
  register: Register,
  entries: Entry[],
  otherContinuousEntries: readonly import("../../../../../shared/types/ot/duty-entry.js").DutyEntry[],
) {
  const rows = entries.flatMap((entry) => entry.rows);
  return calculateRegister({ register, entries, rows, otherContinuousEntries });
}

export function recalculateDuties(
  repo: Repository,
  register: Register,
  removedRows: readonly StoredDutyRow[] = [],
) {
  const entries = repo.list(register.id);
  const groupEntries = repo.continuousEntries();
  let result = compute(register, entries, groupEntries);
  const obsolete = entries
    .flatMap((entry) => entry.rows)
    .filter(
      (row) =>
        row.generated &&
        !hasManualValues(row) &&
        result.unmatchedRows.some(({ id }) => id === row.id) &&
        result.issues.every(
          ({ detail }) =>
            detail.code === "UNMATCHED_EXISTING_ROW" ||
            detail.code === "UNMATCHED_REST_ROW" ||
            detail.code === "INCOMPLETE_DUTY",
        ),
    );
  if (obsolete.length) {
    const ids = new Set(obsolete.map(({ id }) => id));
    result = compute(
      register,
      entries.map((entry) => ({
        ...entry,
        rows: entry.rows.filter(({ id }) => !ids.has(id)),
      })),
      groupEntries,
    );
  }
  const conflicts = blockingIssues(result, entries);
  const incomplete = new Set(result.issues.map(({ entryId }) => entryId));
  // A provisional journey must not stop a different, verified overnight
  // journey from persisting its physical rows.
  const completeTrains = new Set(
    result.entries
      .filter(
        ({ entry, calculatedDutyMinutes }) =>
          entry.type === "TRAIN_DUTY" &&
          calculatedDutyMinutes !== null &&
          !incomplete.has(entry.id),
      )
      .map(({ entry }) => entry.id),
  );
  const plan =
    result.persistencePlan ??
    (!conflicts.length && completeTrains.size
      ? {
          entries: result.entries.filter(({ entry }) =>
            completeTrains.has(entry.id),
          ),
          rows: result.rows.filter(({ dutyEntryId }) =>
            completeTrains.has(dutyEntryId),
          ),
        }
      : null);
  if (
    conflicts.length ||
    (!result.persistencePlan &&
      obsolete.some(({ dutyEntryId }) => !completeTrains.has(dutyEntryId)))
  ) {
    const issues = conflicts.length ? conflicts : [...result.issues];
    const invalid = issues.every(({ detail }) =>
      /^(INVALID_|.*OVERFLOW|BACKWARDS)/.test(detail.code),
    );
    throw new RegisterError(
      invalid ? "DUTY_CALCULATION_INVALID" : "DUTY_CALCULATION_CONFLICT",
      issues,
    );
  }

  for (const row of removedRows) {
    if (
      row.generated &&
      result.rows.some(
        (next) =>
          next.dutyEntryId === row.dutyEntryId &&
          next.date === row.dutyDate &&
          next.rowId === null,
      )
    ) {
      throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
        {
          stage: "allocation",
          entryId: row.dutyEntryId,
          detail: { code: "GENERATED_ROW_STILL_REQUIRED", rowId: row.id },
        },
      ]);
    }
  }
  if (plan) {
    for (const row of obsolete) repo.deleteRow(row.id);
    for (const { entry, timing, signing } of plan.entries) {
      repo.saveTiming(entry.id, {
        recordedDepartureAt: timing?.recordedDepartureAt ?? null,
        recordedArrivalAt: timing?.recordedArrivalAt ?? null,
        calculatedSignOnAt:
          "calculatedSignOnAt" in signing ? signing.calculatedSignOnAt : null,
        calculatedSignOffAt: signing.calculatedSignOffAt,
        departureDelayMinutes: timing?.departureDelayMinutes ?? null,
        arrivalDelayMinutes: timing?.arrivalDelayMinutes ?? null,
      });
    }
    for (const row of plan.rows) {
      const id =
        row.rowId ??
        repo.insertRow(
          register.id,
          row.dutyEntryId,
          { dutyDate: row.date },
          false,
          { order: row.order },
        );
      repo.saveRow(id, row.calculatedDutyMinutes, row.lateMemoState);
    }
  }
  repo.markManaged(register.id);
}

export function dutyReadModel(
  register: Register,
  entries: Entry[],
  groupEntries: ReturnType<Repository["continuousEntries"]> = [],
) {
  const result = register.managed
    ? compute(register, entries, groupEntries)
    : null;
  const status = !result
    ? "legacy"
    : result.persistencePlan
      ? "completed"
      : blockingIssues(result, entries).length
        ? "conflict"
        : "incomplete";
  const projections = new Map(result?.rows.map((row) => [row.rowId, row]));
  const calculated = new Map(
    result?.entries.map((entry) => [entry.entry.id, entry]),
  );
  return entries.map((entry) => {
    const { signing, timing } = calculated.get(entry.id) ?? {};
    return {
      ...entry,
      ...(timing && {
        timings: {
          ...entry.timings,
          ...(signing &&
            "calculatedSignOnAt" in signing && {
              calculatedSignOnAt: signing.calculatedSignOnAt,
            }),
          recordedDepartureAt: timing.recordedDepartureAt,
          recordedArrivalAt: timing.recordedArrivalAt,
        },
      }),
      calculation: {
        status,
        issues: result?.issues ?? [],
        calculatedSignOnAt:
          signing && "calculatedSignOnAt" in signing
            ? signing.calculatedSignOnAt
            : entry.timings.calculatedSignOnAt,
        calculatedSignOffAt: signing
          ? signing.calculatedSignOffAt
          : entry.timings.calculatedSignOffAt,
        effectiveSignOnAt: signing
          ? signing.effectiveSignOnAt
          : (entry.overrides.signOnAt ?? entry.timings.calculatedSignOnAt),
        effectiveSignOffAt: signing
          ? signing.effectiveSignOffAt
          : (entry.overrides.signOffAt ?? entry.timings.calculatedSignOffAt),
        closingProgressiveMinutes: result?.closingProgressiveMinutes ?? null,
      },
      rows: entry.rows.map((row) => {
        const projection = projections.get(row.id);
        if (!projection) return { ...row, calculation: undefined };
        const {
          dutyState,
          effectiveDutyMinutes,
          calculatedProgressiveMinutes,
          effectiveProgressiveMinutes,
          column8Marker,
          journeyProjection,
        } = projection;
        const publicProjection = journeyProjection && {
          representation: journeyProjection.representation,
          trainNumber: journeyProjection.trainNumber,
          fromStation: journeyProjection.fromStation,
          toStation: journeyProjection.toStation,
          departure: journeyProjection.departure,
          arrival: journeyProjection.arrival,
          signOn: journeyProjection.signOn,
          signOff: journeyProjection.signOff,
        };
        return {
          ...row,
          lateMemoState: projection.lateMemoState,
          lateMemo:
            projection.lateMemoState === "required" ||
            (row.lateMemoState !== "required" && row.lateMemo),
          calculation: {
            dutyState,
            effectiveDutyMinutes,
            calculatedProgressiveMinutes,
            effectiveProgressiveMinutes,
            column8Marker,
            journeyProjection: publicProjection,
          },
        };
      }),
    };
  });
}

export function recalculateConnectedDuties(
  repo: Repository,
  registerId: number,
  groups: readonly (string | null | undefined)[],
  removedRows: Parameters<typeof recalculateDuties>[2] = [],
) {
  const requireRegister = (id: number) => {
    const register = repo.register(id);
    if (!register) throw new RegisterError("REGISTER_NOT_FOUND");
    return register;
  };
  const ids = new Set(repo.register(registerId) ? [registerId] : []);
  const entries = groups.some(Boolean) ? repo.continuousEntries() : [];
  for (const group of new Set(groups.filter(Boolean))) {
    // A register mutation must also recalculate the other side of the duty.
    const periods = [
      ...new Set(
        entries
          .filter((entry) => entry.continuousDutyId === group)
          .map((entry) => entry.registerId),
      ),
    ]
      .map(requireRegister)
      .sort((a, b) => a.from.localeCompare(b.from));
    for (const [index, period] of periods.entries()) {
      const previous = periods[index - 1];
      if (
        previous &&
        nextMidnight(`${previous.to}T00:00`).slice(0, 10) !== period.from
      ) {
        throw new RegisterError("DUTY_CALCULATION_CONFLICT", [
          {
            stage: "allocation",
            entryId: null,
            detail: { code: "CONTINUOUS_REGISTER_PERIOD_GAP" },
          },
        ]);
      }
      ids.add(period.id);
    }
  }
  for (const id of ids)
    recalculateDuties(
      repo,
      requireRegister(id),
      id === registerId ? removedRows : [],
    );
}
