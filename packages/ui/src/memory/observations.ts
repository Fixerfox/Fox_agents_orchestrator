import { decideFinding } from '@orquestador/core';
import { fail, ok, type ObservationsView } from '@orquestador/editor';
import type { MemoryApi, MemoryApiOptions } from './types';

/** Los documentos del Observador en memoria, como `RunService` [R105.12][R105.14]. */
export function memoryObservations(options: MemoryApiOptions): Pick<MemoryApi, 'runObservations' | 'decideObservation' | 'exportObservations'> {
  const docs = new Map<string, ObservationsView>(Object.entries(structuredClone(options.observations ?? {})));
  return {
    async runObservations(runId) {
      return ok(structuredClone(docs.get(runId) ?? null));
    },
    async decideObservation({ runId, id, state, note }) {
      const old = docs.get(runId);
      const doc = old && decideFinding(old.doc, id, { ...(state ? { state } : {}), ...(note !== undefined ? { note } : {}) });
      if (!doc) return fail('not-found', 'Ese hallazgo ya no existe');
      const next = { doc, file: old.file };
      docs.set(runId, next);
      return ok(structuredClone(next));
    },
    async exportObservations({ runId }) {
      return ok(docs.has(runId));
    },
  };
}
