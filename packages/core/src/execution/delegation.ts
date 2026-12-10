import type { Payload } from '../shared';
import type { TransformUsage } from './adapter';
import type { RunEvent } from './events';
import { pathKey } from './replay';

/** Tiempo del Delegado para decidir [R106.14]. */
export const DELEGATE_MS = 180_000;
/** Preguntas del mismo paso que puede resolver en una ejecución [R106.10]. */
export const DELEGATE_MAX = 2;

/** Lo que sabe el Delegado al decidir una pregunta del Supervisor: son datos, no órdenes [R106.4]. */
export interface DelegateRequest {
  question: string;
  /** Lo que falta según el Supervisor, y sus pruebas. */
  missing: string;
  evidence: string[];
  /** Lo que pidió la persona y, si la hay, su corrección. */
  order: string;
  correction?: string;
  /** El diagrama con sus subdiagramas, en texto: qué hay antes, después y en paralelo, y cómo va cada paso. */
  diagram: string;
  step: string;
  purpose?: string;
  task?: string;
  input: Payload;
  output: Payload;
  /** Memoria de la ejecución, con las preguntas ya respondidas y quién respondió, y la del proyecto. */
  memory?: string;
  projectMemory?: string;
  /** Opinión del Observador sobre esta pregunta, si la hay: un dato más [R105.11]. */
  opinion?: string;
  /** Carpeta en la que trabajó el paso, si es la de una rama. */
  dir?: string;
}

/** Lo que decide: seguir, repetir con instrucciones o devolver la pregunta a la persona [R106.6]. */
export interface DelegateVerdict {
  decision: 'continue' | 'retry' | 'person';
  reason: string;
  evidence: string[];
  /** Con `retry`, qué tiene que corregir el paso. */
  instructions?: string;
  /** Con `continue`, el error que se acepta sin corregir [R106.9]. */
  accepted?: string;
  usage?: TransformUsage;
}

/** Quién respondió, si no fue la persona, y por qué [R106.11]. */
export interface DelegateSignature {
  by: 'delegate';
  reason: string;
  evidence: string[];
  accepted?: string;
}

/** Cómo vuelve una pregunta a la persona [R106.8][R106.14]. */
export type DelegateOutcome = 'person' | 'failed' | 'timeout' | 'cancelled';

/** Cómo va «Que decida un agente» en una pregunta del Supervisor [R106.2][R106.8][R106.10]. */
export interface DelegateView {
  state: 'idle' | 'deciding' | 'returned';
  /** Se agotaron las veces que puede resolver preguntas de este paso. */
  spent: boolean;
  outcome?: DelegateOutcome;
  reason?: string;
  evidence?: string[];
}

/** El estado de cada pregunta que se puede delegar y sigue abierta, sacado de los eventos. */
export function delegateViews(events: readonly RunEvent[]): Map<string, DelegateView> {
  const open = new Map<string, { key: string; view: DelegateView }>();
  const used = new Map<string, number>();
  for (const e of events) {
    if (e.type === 'agent.question' && e.kind === 'unfinished') open.set(e.questionId, { key: pathKey(e.nodePath, e.nodeId), view: { state: 'idle', spent: false } });
    else if (e.type === 'agent.answer') {
      const q = open.get(e.questionId);
      if (q && e.by === 'delegate') used.set(q.key, (used.get(q.key) ?? 0) + 1);
      open.delete(e.questionId);
    } else if (e.type === 'delegate.started') {
      const q = open.get(e.questionId);
      if (q) q.view = { state: 'deciding', spent: false };
    } else if (e.type === 'delegate.returned') {
      const q = open.get(e.questionId);
      if (q) q.view = { state: 'returned', spent: false, outcome: e.outcome, reason: e.reason, ...(e.evidence ? { evidence: [...e.evidence] } : {}) };
    }
  }
  return new Map([...open].map(([id, q]) => [id, { ...q.view, spent: (used.get(q.key) ?? 0) >= DELEGATE_MAX }]));
}
