import type { FindingSeverity, ObserverSkip, RunEvent } from '@orquestador/core';
import type { TokenUsage } from './usage-text';

/** Cómo va el Observador de una ejecución, sacado de sus eventos [R105.16][R105.20]. */
export interface ObserverView {
  /** Hallazgos que hay ahora. */
  count: number;
  consults: number;
  max: number;
  /** Lo suyo, aparte de lo de la ejecución. */
  usage: Required<Omit<TokenUsage, 'cacheWriteTokens'>>;
  /** La última consulta que no se hizo, si después no hubo ninguna buena. */
  skipped?: { reason: ObserverSkip; detail?: string };
  /** El último hallazgo nuevo de gravedad alta [R105.18]. */
  grave?: { id: string; title: string };
  /** Cambia con cada evento suyo: entonces se vuelve a leer el documento. */
  version: number;
}

/** `undefined`: esta ejecución no se observa y no tiene pestaña [R105.2]. */
export function observerView(events: readonly RunEvent[]): ObserverView | undefined {
  let v: ObserverView | undefined;
  const alive = new Map<string, FindingSeverity>();
  for (const e of events) {
    if (!e.type.startsWith('observer.')) continue;
    v ??= { count: 0, consults: 0, max: 0, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, version: 0 };
    v.version = e.seq;
    if (e.type === 'observer.finding') {
      if (e.action === 'retired') {
        alive.delete(e.id);
        if (v.grave?.id === e.id) delete v.grave;
      } else {
        // También si uno que ya estaba pasa a ser grave.
        if (e.severity === 'high' && alive.get(e.id) !== 'high') v.grave = { id: e.id, title: e.title };
        alive.set(e.id, e.severity);
      }
    } else if (e.type === 'observer.usage') {
      v.consults = e.consults;
      v.max = e.max;
      v.usage = { inputTokens: v.usage.inputTokens + e.inputTokens, outputTokens: v.usage.outputTokens + e.outputTokens, cachedTokens: v.usage.cachedTokens + (e.cachedTokens ?? 0) };
      if (e.consults > 0) delete v.skipped;
    } else if (e.type === 'observer.skipped') v.skipped = { reason: e.reason, ...(e.detail ? { detail: e.detail } : {}) };
  }
  if (v) v.count = alive.size;
  return v;
}
