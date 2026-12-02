import type { CreateDuty } from "../../../../../shared/validations/ot/duty-entry.js";

export const day = (dayNumber: number) =>
  `2026-12-${String(dayNumber).padStart(2, "0")}`;
export const at = (dayNumber: number, clock: string) =>
  `${day(dayNumber)}T${clock}`;
export function train(
  dayNumber: number,
  departure: string,
  arrival: string,
  arrivalDay = dayNumber,
  actualArrival = arrival,
): CreateDuty {
  return {
    dutyType: "TRAIN_DUTY",
    dutyDate: day(dayNumber),
    trainNumber: "00042",
    fromStationCode: "TEST-A",
    toStationCode: "TEST-B",
    scheduledDepartureAt: at(dayNumber, departure),
    actualDepartureAt: at(dayNumber, departure),
    scheduledArrivalAt: at(arrivalDay, arrival),
    actualArrivalAt: at(arrivalDay, actualArrival),
  };
}

export const nineRowEntries: readonly CreateDuty[] = [
  {
    dutyDate: day(1),
    dutyType: "MAINTENANCE",
    manualSignOnAt: at(1, "09:00"),
  },
  train(2, "08:00", "10:00"),
  train(3, "08:00", "18:47"),
  { dutyDate: day(4), dutyType: "TR" },
  { dutyDate: day(5), dutyType: "LAP" },
  train(6, "22:00", "06:00", 7, "06:30"),
  {
    dutyDate: day(8),
    dutyType: "IN_ROUTE",
    inRouteClassification: "full-transit-day",
  },
  {
    dutyDate: day(9),
    dutyType: "OTHER",
    description: "Synthetic",
    manualSignOnAt: at(9, "09:00"),
    manualSignOffAt: at(9, "13:15"),
  },
];
