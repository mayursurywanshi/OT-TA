import type { z } from "zod";
import type {
  lookupCancellation,
  lookupCapability,
  lookupCredentialStatus,
  lookupErrorCode,
  lookupDiagnostic,
  trainLookupRequest,
  trainLookupResult,
} from "../../validations/train/online-lookup.js";

export type TrainLookupRequest = Readonly<z.infer<typeof trainLookupRequest>>;
export type TrainLookupResult = z.infer<typeof trainLookupResult>;
export type TrainLookupDiagnostic = z.infer<typeof lookupDiagnostic>;
export type TrainLookupErrorCode = z.infer<typeof lookupErrorCode>;
export type TrainLookupCapability = z.infer<typeof lookupCapability>;
export type TrainLookupCredentialStatus = z.infer<
  typeof lookupCredentialStatus
>;

export interface OnlineTrainLookupBridge {
  capability(): Promise<TrainLookupCapability>;
  credentialStatus(): Promise<TrainLookupCredentialStatus>;
  selectCredential(): Promise<TrainLookupCredentialStatus>;
  clearCredential(): Promise<TrainLookupCredentialStatus>;
  lookup(request: TrainLookupRequest): Promise<TrainLookupResult>;
  cancel(requestId: string): Promise<z.infer<typeof lookupCancellation>>;
}
