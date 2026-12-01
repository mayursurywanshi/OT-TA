export type IpcResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        issues?: import("../ot/duty-entry.js").CalculationIssue[];
      };
    };
