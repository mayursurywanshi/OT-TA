import type { AuditTimestamps, CivilDate, CivilDateTime } from "./common.js";

export type DutyType =
  "TRAIN_DUTY" | "MAINTENANCE" | "IN_ROUTE" | "TR" | "LAP" | "OTHER";

export interface StationDetails {
  code: string | null;
  name: string | null;
}

export interface TrainDetails {
  number: string | null;
  name: string | null;
  from: StationDetails;
  to: StationDetails;
  source: string | null;
  retrievedAt: string | null;
}

export interface JourneyTimings {
  scheduledDepartureAt: CivilDateTime | null;
  scheduledArrivalAt: CivilDateTime | null;
  actualDepartureAt: CivilDateTime | null;
  actualArrivalAt: CivilDateTime | null;
  recordedDepartureAt: CivilDateTime | null;
  recordedArrivalAt: CivilDateTime | null;
  calculatedSignOnAt: CivilDateTime | null;
  calculatedSignOffAt: CivilDateTime | null;
  departureDelayMinutes: number | null;
  arrivalDelayMinutes: number | null;
}

export interface SigningOverrides {
  signOnAt: CivilDateTime | null;
  signOffAt: CivilDateTime | null;
}

export interface DurationOverrides {
  dutyMinutes: number | null;
  progressiveMinutes: number | null;
}

export interface RestInformation {
  outStationMinutes: number | null;
  homeStationMinutes: number | null;
  periodicMinutes: number | null;
  nightInBed: boolean | null;
  periodicNote: string | null;
}

export interface DutyEntry extends AuditTimestamps {
  id: number;
  registerId: number;
  order: number;
  type: DutyType;
  description: string | null;
  dutyDate: CivilDate;
  journeyDate: CivilDate | null;
  train: TrainDetails;
  timings: JourneyTimings;
  overrides: SigningOverrides;
}

export interface CalendarDutyRow extends AuditTimestamps {
  id: number;
  registerId: number;
  dutyEntryId: number;
  dutyDate: CivilDate;
  order: number;
  runningMinutes: number | null;
  calculatedDutyMinutes: number | null;
  lateMemo: boolean;
  overrides: DurationOverrides;
  rest: RestInformation;
}
