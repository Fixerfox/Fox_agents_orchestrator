import { promises as fsp } from 'node:fs';
import { basename, join } from 'node:path';
import type { FindingState } from '@orquestador/core';
import { CHANNELS } from '@orquestador/editor';
import { StoreError } from '@orquestador/store';
import { UNHANDLED, requireRuns, requireStore, type HandlerState } from './state';

/** Modo desarrollador: leer, decidir y sacar lo que apuntó el Observador [R105.14][R105.16][R105.17]. */
export async function handleObservations(h: HandlerState, channel: string, arg: unknown): Promise<unknown> {
  switch (channel) {
    case CHANNELS.runObservations:
      return requireRuns(h).observations(arg as string);
    case CHANNELS.decideObservation: {
      const { runId, id, ...change } = arg as { runId: string; id: string; state?: FindingState; note?: string };
      return requireRuns(h).decideFinding(runId, id, change);
    }
    case CHANNELS.exportObservations: {
      const { runId, how } = arg as { runId: string; how: 'open' | 'copy' };
      const found = await requireRuns(h).observations(runId);
      if (!found) throw new StoreError('not-found', 'Esa ejecución no tiene observaciones');
      const abs = join(requireStore(h).paths.root, ...found.file.split('/'));
      if (how === 'open') {
        await h.deps.openFile?.(abs);
        return h.deps.openFile !== undefined;
      }
      // El destino lo elige la persona en un diálogo del sistema: la interfaz no manda rutas.
      const to = await h.deps.pickSaveFile?.(basename(abs));
      if (!to) return false;
      await fsp.copyFile(abs, to);
      return true;
    }
    default:
      return UNHANDLED;
  }
}
