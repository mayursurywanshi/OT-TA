import type { input, output } from "zod";
import type {
  createDutyBody,
  dutyListQuery,
  dutyResponse,
  updateDutyBody,
} from "../../validations/ot/duty-entry.js";
import type { IpcResult } from "./result.js";

export interface DutyBridge {
  create(
    registerId: number,
    input: input<typeof createDutyBody>,
  ): Promise<IpcResult<output<typeof dutyResponse>>>;
  list(
    registerId: number,
    filters?: input<typeof dutyListQuery>,
  ): Promise<IpcResult<{ items: output<typeof dutyResponse>[] }>>;
  get(id: number): Promise<IpcResult<output<typeof dutyResponse>>>;
  update(
    id: number,
    input: input<typeof updateDutyBody>,
  ): Promise<IpcResult<output<typeof dutyResponse>>>;
  delete(id: number): Promise<IpcResult<null>>;
}
