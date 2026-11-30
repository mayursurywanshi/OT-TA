export interface TrainLookup {
  trainNumber: string;
  trainName: string | null;
  fromStationCode: string | null;
  toStationCode: string | null;
  source: string | null;
  retrievedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
