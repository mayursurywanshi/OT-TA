import { formatDuration, parseDuration } from "../../../utils/civil-format.js";
import {
  createDutyBody,
  dutyDate,
  updateDutyBody,
} from "../../../../../shared/validations/ot/duty-entry.js";
import type { z } from "zod";
import type {
  CreateDuty,
  DutyHeader,
  DutyRowInput,
  dutyResponse,
} from "../../../../../shared/validations/ot/duty-entry.js";

export type Entry = z.output<typeof dutyResponse>;
export type DutyType = DutyHeader["dutyType"];
export type InRouteClassification = NonNullable<
  DutyHeader["inRouteClassification"]
>;
export const inRouteLabels = {
  "full-transit-day": "Full Transit Day",
  "partial-day": "Partial Day",
  unknown: "Not Yet Classified",
} satisfies Record<InRouteClassification, string>;
export const dutyLabels = {
  TRAIN_DUTY: "Train Duty",
  MAINTENANCE: "Maintenance Duty",
  IN_ROUTE: "In Route",
  TR: "TR",
  LAP: "LAP",
  OTHER: "Other",
} satisfies Record<DutyType, string>;

export const trainFields = {
  trainNumber: "Train number",
  trainName: "Train name",
  fromStationCode: "From station code",
  fromStationName: "From station name",
  toStationCode: "To station code",
  toStationName: "To station name",
  trainSource: "Source",
  trainRetrievedAt: "Retrieved at (UTC metadata, optional)",
} as const;
export const trainTimes = {
  scheduledDepartureAt: "Scheduled departure",
  scheduledArrivalAt: "Scheduled arrival",
  actualDepartureAt: "Actual departure",
  actualArrivalAt: "Actual arrival",
} as const;
export const signingTimes = {
  manualSignOnAt: "Manual signing on",
  manualSignOffAt: "Manual signing off",
} as const;
export const durations = {
  manualDutyMinutes: "Manual duty override",
  progressiveOverrideMinutes: "Progressive override",
  outStationRestMinutes: "Out station rest",
  homeStationRestMinutes: "Home station rest",
  periodicRestMinutes: "Periodic rest",
} as const;

export type RowDraft = {
  rowId?: number;
  dutyDate: string;
  nightInBed: "" | "yes" | "no";
  periodicRestNote: string;
} & Record<keyof typeof durations, string>;

export type DutyDraft = {
  dutyType: DutyType;
  inRouteClassification: InRouteClassification;
  dutyDate: string;
  description: string;
  journeyDate: string;
  continuousDutyId?: string;
  continuousComplete?: boolean | null;
  manualDepartureAt: string;
  manualLateMemo: "" | "yes" | "no";
  rows: RowDraft[];
} & Record<
  | keyof typeof trainFields
  | keyof typeof trainTimes
  | keyof typeof signingTimes,
  string
>;

export const hasTrain = (type: DutyType) =>
  type === "TRAIN_DUTY" || type === "IN_ROUTE";
export const zeroDuty = (type: DutyType) => type === "TR" || type === "LAP";

export function dateOptions(from: string, to: string) {
  if (!dutyDate.safeParse(from).success || !dutyDate.safeParse(to).success)
    return [];
  const start = new Date(from + "T00:00:00Z");
  return Array.from({ length: 14 }, (_, index) => {
    const date = new Date(start.getTime() + index * 86_400_000);
    return date.toISOString().split("T")[0] ?? "";
  }).filter((value) => value <= to);
}

export function makeRow(date: string, row?: Entry["rows"][number]): RowDraft {
  return {
    rowId: row?.id,
    dutyDate: row?.dutyDate ?? date,
    manualDutyMinutes: formatDuration(row?.overrides.dutyMinutes),
    progressiveOverrideMinutes: formatDuration(
      row?.overrides.progressiveMinutes,
    ),
    outStationRestMinutes: formatDuration(row?.rest.outStationMinutes),
    homeStationRestMinutes: formatDuration(row?.rest.homeStationMinutes),
    periodicRestMinutes: formatDuration(row?.rest.periodicMinutes),
    nightInBed:
      row?.rest.nightInBed == null ? "" : row.rest.nightInBed ? "yes" : "no",
    periodicRestNote: row?.rest.periodicNote ?? "",
  };
}

export function makeDraft(date: string, entry?: Entry): DutyDraft {
  return {
    dutyType: entry?.type ?? "TRAIN_DUTY",
    inRouteClassification: entry?.inRouteClassification ?? "unknown",
    dutyDate: entry?.dutyDate ?? date,
    journeyDate: entry?.journeyDate ?? "",
    continuousDutyId: entry?.continuousDutyId ?? "",
    continuousComplete: entry?.continuousDutyId
      ? (entry.continuousComplete ?? null)
      : false,
    description: entry?.description ?? "",
    trainNumber: entry?.train.number ?? "",
    trainName: entry?.train.name ?? "",
    fromStationCode: entry?.train.from.code ?? "",
    fromStationName: entry?.train.from.name ?? "",
    toStationCode: entry?.train.to.code ?? "",
    toStationName: entry?.train.to.name ?? "",
    trainSource: entry?.train.source ?? "",
    trainRetrievedAt: entry?.train.retrievedAt ?? "",
    scheduledDepartureAt: entry?.timings.scheduledDepartureAt ?? "",
    scheduledArrivalAt: entry?.timings.scheduledArrivalAt ?? "",
    actualDepartureAt: entry?.timings.actualDepartureAt ?? "",
    manualDepartureAt: entry?.timings.manualDepartureAt ?? "",
    manualLateMemo:
      entry?.manualLateMemo == null ? "" : entry.manualLateMemo ? "yes" : "no",
    actualArrivalAt: entry?.timings.actualArrivalAt ?? "",
    manualSignOnAt: entry?.overrides.signOnAt ?? "",
    manualSignOffAt: entry?.overrides.signOffAt ?? "",
    rows: entry ? entry.rows.map((row) => makeRow(date, row)) : [makeRow(date)],
  };
}

function changes<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => before[key as keyof T] !== value,
    ),
  ) as Partial<T>;
}

function rowInput(row: RowDraft, type: DutyType): DutyRowInput {
  return {
    dutyDate: row.dutyDate,
    manualDutyMinutes:
      zeroDuty(type) && parseDuration(row.manualDutyMinutes) !== 0
        ? null
        : parseDuration(row.manualDutyMinutes),
    progressiveOverrideMinutes: parseDuration(row.progressiveOverrideMinutes),
    outStationRestMinutes: parseDuration(row.outStationRestMinutes),
    homeStationRestMinutes: parseDuration(row.homeStationRestMinutes),
    periodicRestMinutes: parseDuration(row.periodicRestMinutes),
    nightInBed: row.nightInBed === "" ? null : row.nightInBed === "yes",
    periodicRestNote: row.periodicRestNote.trim() || null,
  };
}

function headerInput(draft: DutyDraft): DutyHeader {
  const { dutyType, dutyDate } = draft;
  const train = hasTrain(dutyType);
  const normalized = Object.fromEntries(
    Object.entries(draft).flatMap(([key, value]) => {
      if (
        key === "dutyType" ||
        key === "dutyDate" ||
        key === "inRouteClassification" ||
        key === "continuousDutyId" ||
        key === "manualLateMemo" ||
        key === "manualDepartureAt" ||
        typeof value !== "string"
      )
        return [];
      const trainField =
        key in trainFields || key in trainTimes || key === "journeyDate";
      return [
        [
          key,
          (trainField && !train) || (key in signingTimes && zeroDuty(dutyType))
            ? null
            : value.trim() || null,
        ],
      ];
    }),
  );
  return {
    ...normalized,
    dutyType,
    dutyDate,
    manualDepartureAt:
      dutyType === "TRAIN_DUTY" ? draft.manualDepartureAt || null : null,
    manualLateMemo:
      dutyType === "TRAIN_DUTY" && draft.manualLateMemo
        ? draft.manualLateMemo === "yes"
        : null,
    continuousDutyId:
      dutyType === "TRAIN_DUTY" ? draft.continuousDutyId || null : null,
    continuousComplete:
      dutyType === "TRAIN_DUTY" && draft.continuousDutyId
        ? (draft.continuousComplete ?? null)
        : null,
    ...(dutyType === "IN_ROUTE" && {
      inRouteClassification: draft.inRouteClassification,
    }),
  };
}

export function dutyPayload(draft: DutyDraft, entry?: Entry) {
  const header = headerInput(draft);
  const rows = draft.rows.map((row) => rowInput(row, draft.dutyType));
  if (!entry)
    return {
      kind: "create" as const,
      parsed: createDutyBody.safeParse({ ...header, rows }),
    };
  const saved = makeDraft(entry.dutyDate, entry);
  const add: DutyRowInput[] = [];
  const update: (Partial<DutyRowInput> & { id: number })[] = [];
  const remove = saved.rows.flatMap((row) =>
    row.rowId !== undefined &&
    !draft.rows.some((next) => next.rowId === row.rowId)
      ? [row.rowId]
      : [],
  );
  for (const [index, row] of draft.rows.entries()) {
    const next = rows[index]!;
    if (row.rowId === undefined) {
      add.push(next);
      continue;
    }
    const previous = saved.rows.find((current) => current.rowId === row.rowId);
    if (!previous) continue;
    const patch = changes(rowInput(previous, entry.type), next);
    if (Object.keys(patch).length) update.push({ ...patch, id: row.rowId });
  }
  const patch = changes(headerInput(saved), header);
  if (
    entry.type === "IN_ROUTE" &&
    draft.dutyType !== "IN_ROUTE" &&
    entry.inRouteClassification &&
    entry.inRouteClassification !== "unknown"
  ) {
    patch.inRouteClassification = "unknown";
  }
  return {
    kind: "update" as const,
    parsed: updateDutyBody.safeParse({
      ...patch,
      ...(add.length || update.length || remove.length
        ? { rows: { add, update, remove } }
        : {}),
    }),
  };
}

export function dutyBelongsToRegister(entry: Entry, registerId: number) {
  return (
    entry.registerId === registerId &&
    entry.rows.every(
      (row) => row.registerId === registerId && row.dutyEntryId === entry.id,
    )
  );
}

export function omitUnsetCreateFields(data: CreateDuty): CreateDuty {
  const present = <T extends object>(values: T): Partial<T> =>
    Object.fromEntries(
      Object.entries(values).filter(([, value]) => value != null),
    ) as Partial<T>;
  const { dutyType, dutyDate, rows, ...optional } = data;
  return {
    ...present(optional),
    dutyType,
    dutyDate,
    ...(rows && {
      rows: rows.map(({ dutyDate, ...values }) => ({
        ...present(values),
        dutyDate,
      })),
    }),
  };
}
