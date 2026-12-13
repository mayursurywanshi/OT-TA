import { calculateRegister } from "../../../../../backend/src/modules/ot/calculation/calculate-register.js";
import { dutyPayload, type DutyDraft, type Entry } from "./duty-form-data.js";

export function previewDutyDraft(
  draft: DutyDraft,
  register: { id: number; from: string; to: string },
  entries: Entry[],
  entry?: Entry,
) {
  const payload = dutyPayload(draft);
  if (payload.kind !== "create" || !payload.parsed.success) return;
  const data = payload.parsed.data;
  const others = entries.filter(({ id }) => id !== entry?.id);
  const closed = new Set(
    others
      .filter((item) => item.continuousComplete)
      .map((item) => item.continuousDutyId),
  );
  const previous = others
    .filter(
      (item) =>
        item.continuousDutyId &&
        !closed.has(item.continuousDutyId) &&
        item.dutyDate <= data.dutyDate,
    )
    .sort((a, b) => a.dutyDate.localeCompare(b.dutyDate) || a.order - b.order)
    .at(-1);
  const continuousDutyId =
    data.continuousDutyId === "previous"
      ? previous?.continuousDutyId
      : data.continuousDutyId;
  if (data.continuousDutyId === "previous" && !continuousDutyId) return;
  const entryId = entry?.id ?? Math.max(0, ...others.map(({ id }) => id)) + 1;
  let rowId = Math.max(
    0,
    ...entries.flatMap(({ rows }) => rows.map(({ id }) => id)),
  );
  const result = calculateRegister({
    register,
    entries: [
      ...others,
      {
        id: entryId,
        registerId: register.id,
        order:
          entry?.order ?? Math.max(-1, ...others.map(({ order }) => order)) + 1,
        type: data.dutyType,
        dutyDate: data.dutyDate,
        continuousDutyId,
        continuousComplete: data.continuousComplete,
        manualLateMemo: data.manualLateMemo,
        description: data.description ?? null,
        inRouteClassification: data.inRouteClassification,
        train: {
          number: data.trainNumber ?? null,
          from: {
            code: data.fromStationCode ?? null,
            name: data.fromStationName ?? null,
          },
          to: {
            code: data.toStationCode ?? null,
            name: data.toStationName ?? null,
          },
        },
        timings: {
          scheduledDepartureAt: data.scheduledDepartureAt ?? null,
          scheduledArrivalAt: data.scheduledArrivalAt ?? null,
          actualDepartureAt: data.actualDepartureAt ?? null,
          manualDepartureAt: data.manualDepartureAt ?? null,
          actualArrivalAt: data.actualArrivalAt ?? null,
        },
        overrides: {
          signOnAt: data.manualSignOnAt ?? null,
          signOffAt: data.manualSignOffAt ?? null,
        },
      },
    ],
    rows: [
      ...others.flatMap(({ rows }) => rows),
      ...(data.rows ?? []).map((row, index) => {
        const saved = entry?.rows.find(
          ({ id }) => id === draft.rows[index]?.rowId,
        );
        return {
          id: saved?.id ?? ++rowId,
          order: saved?.order ?? rowId,
          registerId: register.id,
          dutyEntryId: entryId,
          dutyDate: row.dutyDate,
          createdAt: saved?.createdAt ?? "",
          updatedAt: saved?.updatedAt ?? "",
          runningMinutes: saved?.runningMinutes ?? null,
          calculatedDutyMinutes: saved?.calculatedDutyMinutes ?? null,
          lateMemo: saved?.lateMemo ?? false,
          overrides: {
            dutyMinutes: row.manualDutyMinutes ?? null,
            progressiveMinutes: row.progressiveOverrideMinutes ?? null,
          },
          rest: {
            outStationMinutes: row.outStationRestMinutes ?? null,
            homeStationMinutes: row.homeStationRestMinutes ?? null,
            periodicMinutes: row.periodicRestMinutes ?? null,
            nightInBed: row.nightInBed ?? null,
            periodicNote: row.periodicRestNote ?? null,
          },
        };
      }),
    ],
  });
  return {
    signing: result.entries.find(({ entry }) => entry.id === entryId)?.signing,
    rows: result.rows.filter(({ dutyEntryId }) => dutyEntryId === entryId),
  };
}
