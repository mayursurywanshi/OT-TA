import type { input } from "zod";
import type { lookupQuery } from "../../validations/train/common.js";
import type {
  CreateStation,
  UpdateStation,
} from "../../validations/train/station.js";
import type {
  CreateTrain,
  UpdateTrain,
} from "../../validations/train/train.js";
import type { StationLookup } from "../train/station.js";
import type { TrainLookup } from "../train/train.js";
import type { IpcResult } from "./result.js";

export interface LookupBridge<Record, Create, Update> {
  create(input: Create): Promise<IpcResult<Record>>;
  list(filters?: input<typeof lookupQuery>): Promise<
    IpcResult<{
      items: Record[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
      };
    }>
  >;
  get(id: string): Promise<IpcResult<Record>>;
  update(id: string, input: Update): Promise<IpcResult<Record>>;
  delete(id: string): Promise<IpcResult<null>>;
}

export type TrainBridge = LookupBridge<TrainLookup, CreateTrain, UpdateTrain>;
export type StationBridge = LookupBridge<
  StationLookup,
  CreateStation,
  UpdateStation
>;
