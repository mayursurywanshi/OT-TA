import { dutyTypes } from "../../../../../shared/validations/ot/duty-entry.js";
import type {
  CalendarDutyRow,
  DutyEntry,
} from "../../../../../shared/types/ot/duty-entry.js";
import {
  isCivilDate,
  isCivilDateTime,
  nextMidnight,
  signedCivilMinutes,
} from "./civil-time.js";
import {
  allocateDailyDuty,
  type DailyAllocationInput,
  type DailyDutyFragment,
  type DailyAllocationIssue,
  type OtherDutyContribution,
} from "./daily-allocation.js";
import type { DutyDurationInput } from "./duty-duration.js";
import {
  calculateJourneyTimings,
  type JourneyTimingInput,
} from "./journey-timings.js";
import {
  allocateLateMemo,
  type LateMemoIssue,
  type LateMemoProjection,
} from "./late-memo.js";
import { calculateProgressiveHours } from "./progressive.js";
import {
  preserveRestFields,
  type ManualRestFields,
  type RestAssociationIssue,
} from "./rest-fields.js";
import { calculateJourneySigning } from "./signing.js";
import {
  calculatedMaintenanceEnd,
  calculateSpecialDuty,
  type SpecialDutyInput,
} from "./special-duty.js";

type PhysicalRow = NonNullable<DailyAllocationInput["existingRows"]>[number];
type RegisterPeriod = DailyAllocationInput["registerPeriod"];

export interface RegisterDutySnapshot extends Readonly<
  Pick<
    DutyEntry,
    "id" | "registerId" | "order" | "type" | "dutyDate" | "description"
  >
> {
  readonly train: Readonly<Pick<DutyEntry["train"], "number">> & {
    readonly from: Readonly<DutyEntry["train"]["from"]>;
    readonly to: Readonly<DutyEntry["train"]["to"]>;
  };
  readonly timings: JourneyTimingInput;
  readonly overrides: Readonly<DutyEntry["overrides"]>;
  readonly continuousDutyId?: string | null;
  readonly continuousComplete?: boolean | null;
  readonly manualLateMemo?: boolean | null;
  readonly inRouteClassification?:
    "full-transit-day" | "partial-day" | "unknown";
}

export interface RegisterCalculationInput {
  readonly register: RegisterPeriod;
  readonly openingBalanceMinutes?: number;
  readonly entries: readonly RegisterDutySnapshot[];
  readonly rows: readonly PhysicalRow[];
  readonly otherContinuousEntries?: readonly RegisterDutySnapshot[];
}

type IssueDetail =
  | Extract<ReturnType<typeof calculateJourneyTimings>, { ok: false }>
  | Extract<ReturnType<typeof calculateJourneySigning>, { ok: false }>
  | Extract<ReturnType<typeof calculateSpecialDuty>, { ok: false }>
  | Extract<ReturnType<typeof preserveRestFields>, { ok: false }>
  | Extract<ReturnType<typeof allocateLateMemo>, { ok: false }>
  | DailyAllocationIssue
  | SpecialCalculation["issues"][number]
  | RestAssociationIssue
  | LateMemoIssue
  | {
      readonly code:
        | Extract<
            ReturnType<typeof calculateProgressiveHours>,
            { ok: false }
          >["code"]
        | "INVALID_REGISTER"
        | "INVALID_OR_DUPLICATE_ENTRY"
        | "INVALID_OR_DUPLICATE_ROW"
        | "INVALID_CONTINUOUS_DUTY"
        | "INCOMPLETE_DUTY"
        | "DUPLICATE_JOURNEY_CONTRIBUTION"
        | "OUT_OF_PERIOD_DUTY"
        | "ROW_ORDER_OVERFLOW"
        | "REGISTER_TOTAL_OVERFLOW";
      readonly rowId?: number;
    };

export interface RegisterCalculationIssue {
  readonly stage:
    | "identity"
    | "timing"
    | "signing"
    | "allocation"
    | "rest"
    | "memo"
    | "progressive";
  readonly entryId: number | null;
  readonly detail: IssueDetail;
}

type Fragment = Pick<DailyDutyFragment, "date" | "duty" | "existingRow">;
type TrainSigning = Extract<
  ReturnType<typeof calculateJourneySigning>,
  { ok: true }
>;
type RecordedTimings = Extract<
  ReturnType<typeof calculateJourneyTimings>,
  { ok: true }
>;
type SpecialCalculation = Extract<
  ReturnType<typeof calculateSpecialDuty>,
  { ok: true }
>;

export interface RegisterCalculatedEntry {
  readonly entry: RegisterDutySnapshot;
  readonly timing: RecordedTimings | null;
  readonly signing: TrainSigning | SpecialCalculation["signing"];
  readonly calculatedDutyMinutes: number | null;
}

export interface RegisterCalculatedRow {
  readonly rowId: number | null;
  readonly dutyEntryId: number;
  readonly date: string;
  readonly order: number;
  readonly dutyState: DailyDutyFragment["duty"]["state"];
  readonly calculatedDutyMinutes: number | null;
  readonly effectiveDutyMinutes: number | null;
  readonly calculatedProgressiveMinutes: number | null;
  readonly effectiveProgressiveMinutes: number | null;
  readonly overrides: Readonly<CalendarDutyRow["overrides"]>;
  readonly rest: ManualRestFields | null;
  readonly runningMinutes: number | null;
  readonly lateMemoState: LateMemoProjection["lateMemoState"];
  readonly column8Marker: LateMemoProjection["column8Marker"];
  readonly journeyProjection: DailyDutyFragment | null;
}

export interface RegisterCalculationResult {
  readonly status: "ready" | "requires-review";
  readonly entries: readonly RegisterCalculatedEntry[];
  readonly rows: readonly RegisterCalculatedRow[];
  readonly outOfPeriod: readonly {
    readonly entryId: number;
    readonly fragment: Fragment;
  }[];
  readonly unmatchedRows: readonly PhysicalRow[];
  readonly issues: readonly RegisterCalculationIssue[];
  readonly totalDutyMinutes: number | null;
  readonly closingProgressiveMinutes: number | null;
  readonly persistencePlan: null | {
    readonly registerId: number;
    readonly entries: readonly RegisterCalculatedEntry[];
    readonly rows: readonly RegisterCalculatedRow[];
  };
}

function validId(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function validOrder(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function inside(date: string, period: RegisterPeriod) {
  return isCivilDate(date) && date >= period.from && date <= period.to;
}

type Prepared = {
  readonly entry: RegisterDutySnapshot;
  readonly existing: readonly PhysicalRow[];
  readonly timing: RecordedTimings | null;
  readonly signing: TrainSigning | null;
  readonly special: SpecialDutyInput | null;
  readonly coverage?: DutyDurationInput;
};

function prepare(
  entry: RegisterDutySnapshot,
  registerPeriod: RegisterPeriod,
  existing: readonly PhysicalRow[],
  issues: RegisterCalculationIssue[],
): Prepared | null {
  if (entry.type === "TRAIN_DUTY") {
    const timing = calculateJourneyTimings(entry.timings);
    if (!timing.ok) {
      issues.push({ stage: "timing", entryId: entry.id, detail: timing });
      return null;
    }
    const signing = calculateJourneySigning({
      ...timing,
      scheduledDepartureAt: entry.timings.scheduledDepartureAt,
      manualSignOnAt: entry.overrides.signOnAt,
      manualSignOffAt: entry.overrides.signOffAt,
    });
    if (!signing.ok) {
      issues.push({ stage: "signing", entryId: entry.id, detail: signing });
      return null;
    }
    return { entry, existing, timing, signing, special: null };
  }
  const common = {
    journeyId: entry.id,
    dutyDate: entry.dutyDate,
    trainNumber: entry.train.number,
    registerPeriod,
    existingRows: existing,
    manualDutyMinutes: null,
  };
  const special: SpecialDutyInput =
    entry.type === "IN_ROUTE"
      ? {
          ...common,
          type: entry.type,
          classification: entry.inRouteClassification ?? "unknown",
          effectiveSignOnAt: entry.overrides.signOnAt,
          effectiveSignOffAt: entry.overrides.signOffAt,
        }
      : {
          ...common,
          type: entry.type,
          description: entry.description,
          manualSignOnAt: entry.overrides.signOnAt,
          manualSignOffAt: entry.overrides.signOffAt,
        };
  return { entry, existing, timing: null, signing: null, special };
}

function calculateEntry(
  item: Prepared,
  registerPeriod: RegisterPeriod,
  otherContributions: readonly OtherDutyContribution[],
) {
  if (item.special !== null)
    return calculateSpecialDuty({ ...item.special, otherContributions });
  const { entry, timing, signing, existing } = item;
  if (!timing || !signing) throw new Error("Missing prepared train timing.");
  return allocateDailyDuty({
    ...timing,
    ...signing,
    includeDates: [entry.dutyDate],
    ...(item.coverage && { coverage: item.coverage }),
    journeyId: entry.id,
    registerPeriod,
    trainNumber: entry.train.number,
    fromStation: entry.train.from,
    toStation: entry.train.to,
    actualDepartureAt:
      entry.timings.manualDepartureAt ?? entry.timings.actualDepartureAt,
    scheduledDepartureAt: entry.timings.scheduledDepartureAt,
    scheduledArrivalAt: entry.timings.scheduledArrivalAt,
    actualArrivalAt: entry.timings.actualArrivalAt,
    existingRows: existing,
    otherContributions,
  });
}

function contribution(
  item: Prepared,
  result: ReturnType<typeof calculateEntry>,
): OtherDutyContribution | null {
  if (!result.ok) return null;
  if (
    item.special?.type === "IN_ROUTE" &&
    item.special.classification === "full-transit-day" &&
    "calculatedDutyMinutes" in result &&
    result.calculatedDutyMinutes !== null
  ) {
    const from = `${item.entry.dutyDate}T00:00`;
    return {
      kind: "interval",
      journeyId: item.entry.id,
      from,
      to: nextMidnight(from),
    };
  }
  const signing =
    "signing" in result ? result.signing : (item.coverage ?? item.signing);
  if (!signing?.effectiveSignOnAt || !signing.effectiveSignOffAt) return null;
  return {
    kind: "interval",
    journeyId: item.entry.id,
    from: signing.effectiveSignOnAt,
    to: signing.effectiveSignOffAt,
  };
}

function dutyStart(entry: DutyEntry) {
  return (
    (entry.type === "MAINTENANCE"
      ? entry.overrides.signOnAt
      : entry.timings.actualDepartureAt) ?? `${entry.dutyDate}T00:00`
  );
}

function maintenanceHandoff(entry: RegisterDutySnapshot) {
  const { signOnAt, signOffAt } = entry.overrides;
  if (entry.type !== "MAINTENANCE" || !isCivilDateTime(signOnAt)) return null;
  try {
    const end = signOffAt ?? calculatedMaintenanceEnd(signOnAt);
    return isCivilDateTime(end) && end > signOnAt ? end : null;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return null;
  }
}

// Timings identify candidates. A calculated overlap alone cannot confirm duty.
export function previousTrainForDuty(
  entries: readonly DutyEntry[],
  departure: string | null | undefined,
) {
  if (!isCivilDateTime(departure)) return;
  return entries
    .filter((entry) => dutyStart(entry) < departure)
    .sort(
      (left, right) =>
        dutyStart(right).localeCompare(dutyStart(left)) ||
        right.order - left.order ||
        right.id - left.id,
    )[0];
}

function inferredSignOff(entry: DutyEntry) {
  const timing = calculateJourneyTimings(entry.timings);
  if (!timing.ok) return null;
  const signing = calculateJourneySigning({
    ...timing,
    scheduledDepartureAt: entry.timings.scheduledDepartureAt,
    manualSignOnAt: entry.overrides.signOnAt,
    manualSignOffAt: entry.overrides.signOffAt,
  });
  return signing.ok ? signing.effectiveSignOffAt : null;
}

function precedingIndependentJourneys(
  entries: readonly DutyEntry[],
  last: DutyEntry,
): DutyEntry[] {
  const sequence = [last];
  let following = last;
  while (!following.overrides.signOnAt) {
    const departure = following.timings.actualDepartureAt;
    if (!departure) break;
    const prior = previousTrainForDuty(entries, departure);
    if (
      !prior ||
      prior.type !== "TRAIN_DUTY" ||
      prior.continuousDutyId ||
      prior.overrides.signOffAt ||
      !prior.timings.actualDepartureAt
    )
      break;

    // Scheduled arrival can bound a proposal when actual arrival is unknown.
    // It is never used as an actual timing or to allocate duty hours.
    const arrival =
      prior.timings.actualArrivalAt ?? prior.timings.scheduledArrivalAt;
    const lastKnownDate = (arrival ?? prior.timings.actualDepartureAt).slice(
      0,
      10,
    );
    const gap = signedCivilMinutes(departure, inferredSignOff(prior));
    if (
      (arrival && arrival > departure) ||
      (lastKnownDate !== departure.slice(0, 10) && !(gap !== null && gap < 60))
    )
      break;

    sequence.unshift(prior);
    following = prior;
  }
  return sequence;
}

export function continuousDutyCandidate(
  entries: readonly DutyEntry[],
  departure: string | null | undefined,
  manualSignOn: string | null | undefined,
) {
  if (manualSignOn || !isCivilDateTime(departure)) return;
  const previous = previousTrainForDuty(entries, departure);
  if (previous?.type === "MAINTENANCE") {
    const gap = signedCivilMinutes(departure, maintenanceHandoff(previous));
    if (
      gap !== null &&
      gap >= 0 &&
      gap < 60 &&
      !previous.continuousComplete &&
      (!previous.continuousDutyId ||
        !entries.some(
          (entry) =>
            entry.id !== previous.id &&
            entry.continuousDutyId === previous.continuousDutyId,
        ))
    )
      return {
        kind: "confirm" as const,
        previous,
        previousJourneys: [previous],
      };
    return;
  }

  if (
    !previous ||
    previous.type !== "TRAIN_DUTY" ||
    !previous.timings.actualDepartureAt ||
    (previous.timings.actualArrivalAt !== null &&
      previous.timings.actualArrivalAt > departure) ||
    previous.overrides.signOffAt ||
    previous.continuousComplete === true
  )
    return;
  if (
    previous.continuousDutyId &&
    entries.some(
      (entry) =>
        entry.id !== previous.id &&
        entry.continuousDutyId === previous.continuousDutyId &&
        (entry.timings.actualDepartureAt ?? entry.dutyDate) >
          previous.timings.actualDepartureAt!,
    )
  )
    return;
  if (previous.continuousDutyId && previous.continuousComplete === false)
    return { kind: "open" as const, previous };
  const signOff = inferredSignOff(previous);
  const gap = signedCivilMinutes(departure, signOff);
  const overlap = gap !== null && gap < 60;
  const provisional =
    previous.continuousDutyId &&
    previous.continuousComplete === null &&
    departure.slice(0, 10) <=
      nextMidnight(
        previous.timings.actualArrivalAt ?? previous.timings.actualDepartureAt,
      ).slice(0, 10);
  if (overlap || provisional)
    return {
      kind: "confirm" as const,
      previous,
      previousJourneys: previous.continuousDutyId
        ? [previous]
        : precedingIndependentJourneys(entries, previous),
    };
}

// Recover a saved sequence ending at the selected train. Stop at an explicit
// signing boundary, a genuine overlap, or a non-train entry.
export function savedContinuousDutyCandidate(
  entries: readonly DutyEntry[],
  last: DutyEntry,
) {
  if (
    last.type !== "TRAIN_DUTY" ||
    last.continuousDutyId ||
    !last.timings.actualArrivalAt
  )
    return [];
  const sequence: DutyEntry[] = [last];
  let following = last;
  let confirmedCandidate: DutyEntry[] = [];
  while (following.timings.actualDepartureAt && !following.overrides.signOnAt) {
    const prior = previousTrainForDuty(
      entries,
      following.timings.actualDepartureAt,
    );
    if (
      !prior ||
      prior.type !== "TRAIN_DUTY" ||
      prior.continuousDutyId ||
      !prior.timings.actualDepartureAt ||
      (prior.timings.actualArrivalAt !== null &&
        prior.timings.actualArrivalAt > following.timings.actualDepartureAt) ||
      prior.overrides.signOffAt
    )
      break;
    sequence.unshift(prior);
    const signOff = inferredSignOff(prior);
    const gap = signedCivilMinutes(
      following.timings.actualDepartureAt,
      signOff,
    );
    if (gap !== null && gap < 60) confirmedCandidate = [...sequence];
    following = prior;
  }
  return confirmedCandidate;
}

export function isIncompleteCalculationIssue(
  issue: RegisterCalculationIssue,
  entries: readonly RegisterDutySnapshot[],
) {
  switch (issue.detail.code) {
    case "INCOMPLETE_DUTY":
    case "MAINTENANCE_BASE_INTERVAL_UNAVAILABLE":
      return true;
    case "AMBIGUOUS_IN_ROUTE_CLASSIFICATION": {
      const entry = entries.find(({ id }) => id === issue.entryId);
      return (
        (entry?.inRouteClassification ?? "unknown") === "unknown" &&
        !entry?.overrides.signOnAt &&
        !entry?.overrides.signOffAt
      );
    }
    default:
      return false;
  }
}

export function calculateRegister(
  input: RegisterCalculationInput,
): RegisterCalculationResult {
  const { register, entries, rows } = input;
  const issues: RegisterCalculationIssue[] = [];
  const calculatedEntries: RegisterCalculatedEntry[] = [];
  const outOfPeriod: { entryId: number; fragment: Fragment }[] = [];
  const unmatchedRows: PhysicalRow[] = [];
  const calculatedRows: RegisterCalculatedRow[] = [];
  const result = (
    totalDutyMinutes: number | null,
    closingProgressiveMinutes: number | null,
  ): RegisterCalculationResult => ({
    status: issues.length ? "requires-review" : "ready",
    entries: calculatedEntries,
    rows: calculatedRows,
    outOfPeriod,
    unmatchedRows,
    issues,
    totalDutyMinutes,
    closingProgressiveMinutes,
    persistencePlan: issues.length
      ? null
      : {
          registerId: register.id,
          entries: calculatedEntries,
          rows: calculatedRows,
        },
  });

  const entryIds = new Set<number>();
  const rowIds = new Set<number>();
  const rowDates = new Set<string>();
  const rowsByEntry = new Map<number, PhysicalRow[]>();
  if (
    !validId(register.id) ||
    !isCivilDate(register.from) ||
    !isCivilDate(register.to) ||
    register.from > register.to
  )
    issues.push({
      stage: "identity",
      entryId: null,
      detail: { code: "INVALID_REGISTER" },
    });
  for (const entry of entries) {
    if (
      !validId(entry.id) ||
      entryIds.has(entry.id) ||
      entry.registerId !== register.id ||
      !validOrder(entry.order) ||
      !dutyTypes.safeParse(entry.type).success ||
      !inside(entry.dutyDate, register)
    )
      issues.push({
        stage: "identity",
        entryId: entry.id,
        detail: { code: "INVALID_OR_DUPLICATE_ENTRY" },
      });
    entryIds.add(entry.id);
  }
  for (const row of rows) {
    const key = `${row.dutyEntryId}:${row.dutyDate}`;
    if (
      !validId(row.id) ||
      rowIds.has(row.id) ||
      rowDates.has(key) ||
      row.registerId !== register.id ||
      !entryIds.has(row.dutyEntryId) ||
      !validOrder(row.order) ||
      !inside(row.dutyDate, register)
    )
      issues.push({
        stage: "identity",
        entryId: row.dutyEntryId,
        detail: { code: "INVALID_OR_DUPLICATE_ROW", rowId: row.id },
      });
    rowIds.add(row.id);
    rowDates.add(key);
    const group = rowsByEntry.get(row.dutyEntryId);
    if (group) group.push(row);
    else rowsByEntry.set(row.dutyEntryId, [row]);
  }
  if (issues.length) {
    unmatchedRows.push(...rows);
    return result(null, null);
  }

  const groups = new Map<string, RegisterDutySnapshot[]>();
  const localGroups = new Set(
    entries.map((entry) => entry.continuousDutyId).filter(Boolean),
  );
  for (const entry of [
    ...entries,
    ...(input.otherContinuousEntries ?? []).filter(
      (entry) => !entryIds.has(entry.id),
    ),
  ]) {
    const group = entry.continuousDutyId;
    if (!group || !localGroups.has(group)) continue;
    const existing = groups.get(group);
    if (existing) existing.push(entry);
    else groups.set(group, [entry]);
  }
  const windows = new Map<
    number,
    {
      on: boolean;
      off: boolean;
      coverage: DutyDurationInput;
      openDate: string | null;
    }
  >();
  for (const group of groups.values()) {
    const items = group
      .map((entry) => prepare(entry, register, [], issues))
      .filter((item): item is Prepared => item !== null);
    const departure = (item: Prepared) =>
      (item.entry.type === "MAINTENANCE"
        ? item.entry.overrides.signOnAt
        : item.entry.timings.actualDepartureAt) ??
      `${item.entry.dutyDate}T23:59`;
    items.sort(
      (a, b) =>
        departure(a).localeCompare(departure(b)) ||
        a.entry.order - b.entry.order ||
        a.entry.id - b.entry.id,
    );
    function handoff(previous: Prepared, following: Prepared) {
      if (previous.entry.type === "MAINTENANCE")
        return maintenanceHandoff(previous.entry);
      const nextDeparture = following.entry.timings.actualDepartureAt;
      const previousArrival = previous.entry.timings.actualArrivalAt;
      if (!nextDeparture || !previousArrival) return nextDeparture;
      const day = nextDeparture.slice(0, 10);
      return previousArrival.slice(0, 10) < day
        ? `${day}T00:00`
        : nextDeparture;
    }
    const last = items.at(-1);
    const startsWithMaintenance = items[0]?.entry.type === "MAINTENANCE";
    const end =
      last &&
      (last.entry.continuousComplete === true ||
        last.entry.continuousComplete === null)
        ? last.signing?.effectiveSignOffAt
        : null;
    const openDate =
      !end && last
        ? (last.entry.timings.actualArrivalAt ?? departure(last)).slice(0, 10)
        : null;
    const periodStart = `${register.from}T00:00`;
    const periodEnd = nextMidnight(`${register.to}T00:00`);
    for (const [index, item] of items.entries()) {
      const next = items[index + 1];
      const arrival = item.entry.timings.actualArrivalAt;
      const nextDeparture = next?.entry.timings.actualDepartureAt;
      if (item.entry.type === "MAINTENANCE") {
        const end = maintenanceHandoff(item.entry);
        if (
          index !== 0 ||
          item.entry.continuousComplete ||
          (next && (!end || !nextDeparture || nextDeparture < end))
        )
          issues.push({
            stage: "allocation",
            entryId: item.entry.id,
            detail: { code: "INVALID_CONTINUOUS_DUTY" },
          });
        continue;
      }
      if (
        !item.signing ||
        (startsWithMaintenance && item.entry.overrides.signOnAt !== null) ||
        (index === 0 &&
          item.signing.effectiveSignOnAt &&
          item.entry.timings.actualDepartureAt &&
          item.signing.effectiveSignOnAt >
            item.entry.timings.actualDepartureAt) ||
        (item.entry.continuousComplete && (item !== last || !end)) ||
        (next &&
          (!item.entry.timings.actualDepartureAt ||
            !nextDeparture ||
            (arrival !== null && arrival > nextDeparture))) ||
        (end &&
          (!item.entry.timings.actualDepartureAt ||
            (item === last && (!arrival || end < arrival))))
      ) {
        issues.push({
          stage: "allocation",
          entryId: item.entry.id,
          detail: { code: "INVALID_CONTINUOUS_DUTY" },
        });
      }
      const previous = items[index - 1];
      const from = !previous
        ? item.signing?.effectiveSignOnAt
        : previous.entry.registerId !== item.entry.registerId
          ? periodStart
          : handoff(previous, item);
      const to =
        (next && handoff(item, next)) ??
        end ??
        arrival ??
        item.entry.timings.actualDepartureAt;
      windows.set(item.entry.id, {
        on: index === 0,
        off: item === last && !!end,
        openDate,
        coverage: {
          effectiveSignOnAt: from
            ? from < periodStart
              ? periodStart
              : from
            : null,
          effectiveSignOffAt: to ? (to > periodEnd ? periodEnd : to) : null,
        },
      });
    }
  }
  const ordered = [...entries].sort((a, b) => a.order - b.order || a.id - b.id);
  const prepared = ordered.flatMap((entry) => {
    const existing = rowsByEntry.get(entry.id) ?? [];
    let item = prepare(entry, register, existing, issues);
    const window = windows.get(entry.id);
    if (item?.signing && window)
      item = {
        ...item,
        coverage: window.coverage,
        signing: {
          ...item.signing,
          calculatedSignOnAt: window.on
            ? item.signing.calculatedSignOnAt
            : null,
          effectiveSignOnAt: window.on ? item.signing.effectiveSignOnAt : null,
          calculatedSignOffAt: window.off
            ? item.signing.calculatedSignOffAt
            : null,
          effectiveSignOffAt: window.off
            ? item.signing.effectiveSignOffAt
            : null,
        },
      };
    if (!item) {
      unmatchedRows.push(...existing);
      return [];
    }
    const initial = calculateEntry(item, register, []);
    return [{ item, initial, interval: contribution(item, initial) }];
  });

  const journeyKeys = new Set<string>();
  for (const { item } of prepared) {
    const { entry, timing } = item;
    if (
      entry.train.number &&
      entry.timings.actualDepartureAt &&
      timing?.recordedArrivalAt
    ) {
      const key = JSON.stringify([
        entry.train.number,
        entry.timings.actualDepartureAt,
        timing.recordedArrivalAt,
      ]);
      if (journeyKeys.has(key))
        issues.push({
          stage: "allocation",
          entryId: entry.id,
          detail: { code: "DUPLICATE_JOURNEY_CONTRIBUTION" },
        });
      journeyKeys.add(key);
    }
  }

  const nextOrder = new Map<string, number>();
  for (const row of rows)
    nextOrder.set(
      row.dutyDate,
      Math.max(nextOrder.get(row.dutyDate) ?? 0, row.order + 1),
    );

  for (const { item, initial } of prepared) {
    const { entry, existing } = item;
    const others = prepared.flatMap(({ interval }) =>
      interval && interval.journeyId !== entry.id ? [interval] : [],
    );
    const allocation =
      initial.ok && others.length
        ? calculateEntry(item, register, others)
        : initial;
    if (!allocation.ok) {
      issues.push({
        stage: "allocation",
        entryId: entry.id,
        detail: allocation,
      });
      unmatchedRows.push(...existing);
      continue;
    }
    const special = "signing" in allocation ? allocation : null;
    const calculatedDutyMinutes =
      "totalDutyMinutes" in allocation
        ? allocation.totalDutyMinutes
        : allocation.calculatedDutyMinutes;
    calculatedEntries.push({
      entry,
      timing: item.timing,
      signing: special?.signing ?? item.signing!,
      calculatedDutyMinutes,
    });
    const fragments: (Fragment | DailyDutyFragment)[] = [
      ...allocation.inPeriod,
    ];
    const incomplete =
      (!entry.continuousDutyId && calculatedDutyMinutes === null) ||
      allocation.issues.some(
        ({ code }) => code === "MAINTENANCE_BASE_INTERVAL_UNAVAILABLE",
      );
    const useDraftDates = incomplete && !allocation.outOfPeriod.length;
    if (useDraftDates) {
      for (const existingRow of existing)
        if (!fragments.some(({ date }) => date === existingRow.dutyDate))
          fragments.push({
            date: existingRow.dutyDate,
            existingRow,
            duty: { state: "unknown", minutes: null },
          });
      if (!fragments.length)
        fragments.push({
          date: entry.dutyDate,
          existingRow: null,
          duty: { state: "unknown", minutes: null },
        });
    }
    for (const detail of allocation.issues)
      if (!useDraftDates || detail.code !== "UNMATCHED_EXISTING_ROW")
        issues.push({ stage: "allocation", entryId: entry.id, detail });
    if (incomplete)
      issues.push({
        stage: "allocation",
        entryId: entry.id,
        detail: { code: "INCOMPLETE_DUTY" },
      });
    if (allocation.outOfPeriod.length) {
      issues.push({
        stage: "allocation",
        entryId: entry.id,
        detail: { code: "OUT_OF_PERIOD_DUTY" },
      });
      outOfPeriod.push(
        ...allocation.outOfPeriod.map((fragment) => ({
          entryId: entry.id,
          fragment,
        })),
      );
    }
    if (!useDraftDates) unmatchedRows.push(...allocation.unmatchedExistingRows);

    const matched = fragments.flatMap(({ existingRow }) =>
      existingRow ? [existingRow] : [],
    );
    const rest = preserveRestFields({
      registerId: register.id,
      existingRows: existing,
      recalculatedRows: matched,
    });
    if (!rest.ok)
      issues.push({ stage: "rest", entryId: entry.id, detail: rest });
    else
      for (const detail of rest.issues)
        issues.push({ stage: "rest", entryId: entry.id, detail });
    const restById = new Map(
      rest.ok ? rest.rows.map((row) => [row.id, row.rest]) : [],
    );
    const memo = item.timing
      ? allocateLateMemo({
          journeyId: entry.id,
          registerPeriod: register,
          timings: entry.timings,
          manualLateMemo: entry.manualLateMemo,
          rows: fragments.map((part, index) => ({
            id: index + 1,
            registerId: register.id,
            dutyEntryId: entry.id,
            dutyDate: part.date,
            runningMinutes: part.existingRow?.runningMinutes ?? null,
            lateMemo: part.existingRow?.lateMemo ?? false,
          })),
        })
      : null;
    if (memo) {
      if (!memo.ok)
        issues.push({ stage: "memo", entryId: entry.id, detail: memo });
      else
        for (const detail of memo.issues)
          issues.push({ stage: "memo", entryId: entry.id, detail });
    }
    for (const [index, part] of fragments.entries()) {
      const existingRow = part.existingRow;
      const overrides = {
        dutyMinutes: null,
        progressiveMinutes: null,
        ...existingRow?.overrides,
      };
      const memoRow = memo?.ok ? memo.rows[index] : null;
      const order = existingRow?.order ?? nextOrder.get(part.date) ?? 0;
      if (!existingRow) nextOrder.set(part.date, order + 1);
      if (!validOrder(order))
        issues.push({
          stage: "allocation",
          entryId: entry.id,
          detail: { code: "ROW_ORDER_OVERFLOW" },
        });
      calculatedRows.push({
        rowId: existingRow?.id ?? null,
        dutyEntryId: entry.id,
        date: part.date,
        order,
        dutyState: part.duty.state,
        calculatedDutyMinutes: part.duty.minutes,
        effectiveDutyMinutes: null,
        calculatedProgressiveMinutes: null,
        effectiveProgressiveMinutes: null,
        overrides,
        rest: existingRow ? (restById.get(existingRow.id) ?? null) : null,
        runningMinutes: existingRow?.runningMinutes ?? null,
        lateMemoState:
          memoRow?.lateMemoState ?? (item.timing ? "unknown" : "not-required"),
        column8Marker: memoRow?.column8Marker ?? null,
        journeyProjection: "representation" in part ? part : null,
      });
    }
  }

  calculatedRows.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (
      a.order - b.order ||
      (a.rowId ?? Number.MAX_SAFE_INTEGER) -
        (b.rowId ?? Number.MAX_SAFE_INTEGER) ||
      a.dutyEntryId - b.dutyEntryId
    );
  });
  const entryMap = new Map(entries.map((entry) => [entry.id, entry]));
  const groupedRows = new Map<string, number[]>();
  for (const [index, row] of calculatedRows.entries()) {
    const entry = entryMap.get(row.dutyEntryId);
    const id = entry?.type === "TRAIN_DUTY" ? entry.continuousDutyId : null;
    if (!id) continue;
    const key = `${id}:${row.date}`;
    const existing = groupedRows.get(key);
    if (existing) existing.push(index);
    else groupedRows.set(key, [index]);
  }
  // Journey rows keep their events, but only the last physical row owns the day.
  for (const indexes of groupedRows.values()) {
    const lastIndex = indexes.at(-1)!;
    const final = calculatedRows[lastIndex]!;
    const openDate = windows.get(final.dutyEntryId)?.openDate;
    const manual = indexes
      .map((index) => calculatedRows[index]!.overrides.dutyMinutes)
      .filter((minutes) => minutes !== null);
    if (manual.length > 1)
      issues.push({
        stage: "allocation",
        entryId: final.dutyEntryId,
        detail: { code: "INVALID_CONTINUOUS_DUTY" },
      });
    const total = indexes.reduce(
      (sum, index) => sum + (calculatedRows[index]!.calculatedDutyMinutes ?? 0),
      0,
    );
    for (const index of indexes) {
      const row = calculatedRows[index]!;
      const dutyState =
        index !== lastIndex
          ? "not-applicable"
          : openDate && row.date >= openDate
            ? "unknown"
            : "allocated";
      calculatedRows[index] = {
        ...row,
        dutyState,
        calculatedDutyMinutes: dutyState === "allocated" ? total : null,
        overrides: {
          ...row.overrides,
          dutyMinutes: index === lastIndex ? (manual[0] ?? null) : null,
        },
      };
    }
  }
  const unsafe = issues.some(
    (issue) => !isIncompleteCalculationIssue(issue, entries),
  );
  if (unsafe) return result(null, null);

  const progressive = calculateProgressiveHours({
    registerId: register.id,
    openingBalanceMinutes: input.openingBalanceMinutes,
    rows: calculatedRows.map((row, index) => ({
      id: index + 1,
      registerId: register.id,
      dutyEntryId: row.dutyEntryId,
      dutyDate: row.date,
      order: index,
      type: entryMap.get(row.dutyEntryId)!.type,
      overrides: row.overrides,
      contribution: "resolved",
      calculatedDutyMinutes:
        row.dutyState === "not-applicable" ? 0 : row.calculatedDutyMinutes,
    })),
  });
  if (!progressive.ok) {
    const target =
      "rowId" in progressive
        ? calculatedRows[progressive.rowId - 1]
        : undefined;
    issues.push({
      stage: "progressive",
      entryId: target?.dutyEntryId ?? null,
      detail: {
        code: progressive.code,
        ...(target?.rowId != null ? { rowId: target.rowId } : {}),
      },
    });
    return result(null, null);
  }

  let sum = 0;
  for (const [index, row] of progressive.rows.entries()) {
    const target = calculatedRows[index]!;
    calculatedRows[index] = {
      ...target,
      effectiveDutyMinutes:
        target.dutyState === "not-applicable" &&
        target.overrides.dutyMinutes === null
          ? null
          : row.effectiveDutyMinutes,
      calculatedProgressiveMinutes: row.calculatedProgressiveMinutes,
      effectiveProgressiveMinutes: row.effectiveProgressiveMinutes,
    };
    sum += row.effectiveDutyMinutes ?? 0;
    if (!Number.isSafeInteger(sum)) {
      issues.push({
        stage: "progressive",
        entryId: target.dutyEntryId,
        detail: { code: "REGISTER_TOTAL_OVERFLOW" },
      });
      return result(null, null);
    }
  }
  return result(issues.length ? null : sum, progressive.closingBalanceMinutes);
}
