import { FINDING_STATES, type FindingState, type ObservationDoc } from '@orquestador/core';
import { UNHANDLED, isObject, safeId, type RequestCheck } from './check';
import { CHANNELS } from './contract';
import type { ApiResult } from './result';

/** El documento del Observador de una ejecución y dónde está, relativo al proyecto [R105.12]. */
export interface ObservationsView {
  doc: ObservationDoc;
  file: string;
}

/** Modo desarrollador: lo que apunta el Observador. */
export interface ObservationsApi {
  /** `null` si esa ejecución no se observó [R105.16]. */
  runObservations(runId: string): Promise<ApiResult<ObservationsView | null>>;
  /** La persona cambia el estado o la nota de un hallazgo [R105.14]. */
  decideObservation(req: { runId: string; id: string; state?: FindingState; note?: string }): Promise<ApiResult<ObservationsView>>;
  /** Abre el documento, o guarda una copia donde elija la persona; `false` si se cancela [R105.17]. */
  exportObservations(req: { runId: string; how: 'open' | 'copy' }): Promise<ApiResult<boolean>>;
}

export function parseObservationsRequest(channel: string, payload: unknown, { bad, exact, str }: RequestCheck): unknown {
  switch (channel) {
    case CHANNELS.runObservations:
      if (!safeId(payload)) throw bad('runId no válido');
      return payload;
    case CHANNELS.decideObservation:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'id', 'state', 'note']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (!safeId(payload.id)) throw bad('id no válido');
      if (payload.state !== undefined && !(FINDING_STATES as readonly unknown[]).includes(payload.state)) throw bad('state no válido');
      if (payload.note !== undefined) str(payload.note, 'note', 2000);
      return payload;
    case CHANNELS.exportObservations:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'how']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (payload.how !== 'open' && payload.how !== 'copy') throw bad('how no válido');
      return payload;
    default:
      return UNHANDLED;
  }
}
