/** Railway-local civil date (YYYY-MM-DD), without conversion to UTC. */
export type CivilDate = string;
/** Railway-local date and 24-hour time (YYYY-MM-DDTHH:mm). */
export type CivilDateTime = string;

export interface AuditTimestamps {
  createdAt: string;
  updatedAt: string;
}
