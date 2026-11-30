import type { CreateDuty } from "../../../../../shared/validations/ot/duty-entry.js";
import { hasTrain, makeDraft, makeRow, zeroDuty } from "./duty-form-data.js";
import type { DutyType, Entry } from "./duty-form-data.js";

export const dailyTimes = {
  actualDepartureAt: "Departure Time",
  actualArrivalAt: "Arrival Time",
  manualSignOnAt: "Sign On Time",
  manualSignOffAt: "Sign Off Time",
} as const;

export type TimeField = keyof typeof dailyTimes;
export type CachedTrain = {
  number: string;
  name?: string | null;
  fromCode?: string | null;
  toCode?: string | null;
};

export type DailyDuty = {
  date: string;
  type: DutyType;
  number: string;
  cached?: CachedTrain;
  clocks: Record<TimeField, string>;
  dates: Partial<Record<TimeField, string>>;
};

export function visibleTimes(
  type: DutyType,
  inRouteSigning: boolean,
): TimeField[] {
  if (zeroDuty(type) || (type === "IN_ROUTE" && !inRouteSigning)) return [];
  if (type === "TRAIN_DUTY")
    return [
      "actualDepartureAt",
      "actualArrivalAt",
      "manualSignOnAt",
      "manualSignOffAt",
    ];
  return ["manualSignOnAt", "manualSignOffAt"];
}

export function dailyDefaults(date: string, entry?: Entry): DailyDuty {
  const saved = makeDraft(date, entry);
  const [departureDate, departure] = saved.actualDepartureAt.split("T");
  const [arrivalDate, arrival] = saved.actualArrivalAt.split("T");
  const [onDate, on] = saved.manualSignOnAt.split("T");
  const [offDate, off] = saved.manualSignOffAt.split("T");
  return {
    date: saved.dutyDate,
    type: saved.dutyType,
    number: saved.trainNumber,
    clocks: {
      actualDepartureAt: departure ?? "",
      actualArrivalAt: arrival ?? "",
      manualSignOnAt: on ?? "",
      manualSignOffAt: off ?? "",
    },
    dates: {
      ...(departureDate && { actualDepartureAt: departureDate }),
      ...(arrivalDate && { actualArrivalAt: arrivalDate }),
      ...(onDate && { manualSignOnAt: onDate }),
      ...(offDate && { manualSignOffAt: offDate }),
    },
  };
}

export function dailyDraft(input: DailyDuty, entry?: Entry) {
  const draft = makeDraft(input.date, entry);
  draft.dutyDate = input.date;
  draft.dutyType = input.type;
  if (!entry) {
    draft.rows = [makeRow(input.date)];
    if (input.type === "TRAIN_DUTY") draft.journeyDate = input.date;
  } else if (
    draft.rows.length === 1 &&
    draft.rows[0]?.dutyDate === entry.dutyDate
  ) {
    draft.rows[0].dutyDate = input.date;
  }

  if (input.type === "TRAIN_DUTY") {
    draft.trainNumber = input.number.trim();
    if (draft.trainNumber !== (entry?.train.number ?? "")) {
      const match =
        input.cached?.number === draft.trainNumber ? input.cached : undefined;
      draft.trainName = match?.name ?? "";
      draft.fromStationCode = match?.fromCode ?? "";
      draft.toStationCode = match?.toCode ?? "";
      draft.fromStationName = "";
      draft.toStationName = "";
      draft.trainSource = "";
      draft.trainRetrievedAt = "";
    }
  }
  const timeFields =
    input.type === "IN_ROUTE"
      ? (["manualSignOnAt", "manualSignOffAt"] as const)
      : visibleTimes(input.type, false);
  for (const key of timeFields) {
    const clock = input.clocks[key].trim();
    draft[key] = clock ? `${input.dates[key] || input.date}T${clock}` : "";
  }
  return draft;
}

export function dailyChangeNotice(input: DailyDuty, entry?: Entry) {
  if (!entry) return "";
  if (
    input.type !== entry.type &&
    (!hasTrain(input.type) || !hasTrain(entry.type))
  ) {
    return "Saving the new duty type can clear incompatible train, signing, or manual-duty values. Other row information is retained.";
  }
  if (
    input.type === "TRAIN_DUTY" &&
    input.number.trim() !== (entry.train.number ?? "")
  ) {
    return "Changing the train number replaces the old train name, route and source with the selected cache details, or clears them for manual entry. Scheduled times are kept. Review them in Advanced Edit if necessary.";
  }
  return "";
}

export function omitUnsetCreateFields(data: CreateDuty): CreateDuty {
  const { dutyType, dutyDate, ...optional } = data;
  return {
    ...Object.fromEntries(
      Object.entries(optional).filter(([, value]) => value != null),
    ),
    dutyType,
    dutyDate,
  };
}
