import type { RunEvent } from '../events';
import type { ObserverAdvice } from './types';

/** La opinión del Observador sobre cada pregunta que sigue abierta [R105.11]. */
export function observerAdvice(events: readonly RunEvent[]): Map<string, ObserverAdvice> {
  const out = new Map<string, ObserverAdvice>();
  for (const e of events) {
    if (e.type === 'observer.advice') out.set(e.questionId, { option: e.option, reason: e.reason, evidence: e.evidence });
    else if (e.type === 'agent.answer') out.delete(e.questionId);
  }
  return out;
}
