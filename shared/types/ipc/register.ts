import type { input, output } from "zod";
import type {
  createRegisterBody,
  registerListQuery,
  registerListResponse,
  registerResponse,
  updateRegisterBody,
} from "../../validations/ot/register.js";
import type { IpcResult } from "./result.js";

export interface RegisterBridge {
  create(
    input: input<typeof createRegisterBody>,
  ): Promise<IpcResult<output<typeof registerResponse>>>;
  list(
    filters?: input<typeof registerListQuery>,
  ): Promise<IpcResult<output<typeof registerListResponse>>>;
  get(id: number): Promise<IpcResult<output<typeof registerResponse>>>;
  update(
    id: number,
    input: input<typeof updateRegisterBody>,
  ): Promise<IpcResult<output<typeof registerResponse>>>;
  delete(id: number, options?: { confirm?: boolean }): Promise<IpcResult<null>>;
}
