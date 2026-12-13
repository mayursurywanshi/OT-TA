import type { Entry } from "./duty-form-data.js";

export const provisionalNotice =
  "Provisional journey rows follow the timetable. Confirm actual arrival before printing or downloading a PDF.";

export function provisionalJourneyDays(
  departure: string | null,
  scheduledArrival: string | null,
  actualArrival: string | null,
  period: { from: string; to: string },
) {
  if (!departure || !scheduledArrival || actualArrival) return [];
  const first = departure.slice(0, 10);
  const last = scheduledArrival.slice(0, 10);
  const day = (date: string) => Date.parse(date + "T00:00:00Z");
  const start = day(first);
  const end = day(last);
  if (!(end > start) || first < period.from || first > period.to) return [];
  if (new Date(end).toISOString().slice(0, 10) !== last) return [];
  const days = [];
  for (
    let time = start + 86_400_000;
    time <= Math.min(end, day(period.to));
    time += 86_400_000
  ) {
    days.push({
      date: new Date(time).toISOString().slice(0, 10),
      destination: time === end,
    });
  }
  return days;
}

export function withProvisionalJourneys(
  entries: Entry[],
  period: { from: string; to: string },
) {
  let provisionalId = -1;
  let provisional = false;
  const unknown = { state: "unknown", value: null } as const;
  const projected = entries.map((entry): Entry => {
    const { timings } = entry;
    const first = entry.rows[0];
    if (
      entry.type !== "TRAIN_DUTY" ||
      !first ||
      !entry.calculation ||
      entry.calculation.status === "legacy"
    )
      return entry;
    const days = provisionalJourneyDays(
      timings.actualDepartureAt ??
        timings.scheduledDepartureAt ??
        entry.dutyDate,
      timings.scheduledArrivalAt,
      timings.actualArrivalAt,
      period,
    );
    if (!days.length) return entry;
    provisional = true;
    const rows: Entry["rows"] = days
      .filter(({ date }) => !entry.rows.some((row) => row.dutyDate === date))
      .map(({ date, destination }) => ({
        ...first,
        id: provisionalId--,
        dutyDate: date,
        generated: true,
        runningMinutes: null,
        calculatedDutyMinutes: null,
        lateMemo: false,
        lateMemoState: "unknown",
        overrides: { dutyMinutes: null, progressiveMinutes: null },
        rest: {
          outStationMinutes: null,
          homeStationMinutes: null,
          periodicMinutes: null,
          nightInBed: null,
          periodicNote: null,
        },
        calculation: {
          dutyState: "unknown",
          effectiveDutyMinutes: null,
          calculatedProgressiveMinutes: null,
          effectiveProgressiveMinutes: null,
          column8Marker: null,
          journeyProjection: {
            representation: destination ? "train-duty" : "in-route",
            trainNumber: entry.train.number
              ? { state: "value", value: entry.train.number }
              : unknown,
            fromStation: unknown,
            toStation: destination
              ? { state: "value", value: entry.train.to }
              : unknown,
            departure: unknown,
            arrival: unknown,
            signOn: unknown,
            signOff: unknown,
          },
        },
      }));
    const destination = days.find((day) => day.destination)?.date;
    const saved = entry.rows.map((row): Entry["rows"][number] => {
      const calculation = row.calculation;
      const journeyProjection = calculation?.journeyProjection;
      if (!destination || !calculation || !journeyProjection) return row;
      return {
        ...row,
        calculation: {
          ...calculation,
          journeyProjection: {
            ...journeyProjection,
            toStation:
              row.dutyDate === destination
                ? { state: "value", value: entry.train.to }
                : unknown,
          },
        },
      };
    });
    return { ...entry, rows: [...saved, ...rows] };
  });
  return { entries: provisional ? projected : entries, provisional };
}
