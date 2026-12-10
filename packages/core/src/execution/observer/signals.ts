import type { Diagram, DiagramNode } from '../../diagrams';
import type { Id } from '../../shared';
import type { RunEvent } from '../events';
import { pathKey } from '../replay';
import { MINUTE_MS } from '../run/timers';

/** Tiempo sin emitir nada, tampoco texto parcial, para que el silencio sea una señal [R105.4]. */
export const SILENCE_MS = 10 * MINUTE_MS;
/** Un paso es lento si dura esto y tres veces lo normal; una espera es larga a partir de aquí. */
const LONG_MS = 10 * MINUTE_MS;
const SLOW_TIMES = 3;
const SLOW_SAMPLE = 4;
/** Archivos iguales que se señalan por cada pareja de pasos: el resto dice lo mismo. */
const SAME_FILE_MAX = 3;

export type SignalKind = 'alert' | 'error' | 'retry' | 'not-isolated' | 'question' | 'same-file' | 'slow' | 'wait' | 'silence' | 'unread-output';

/** Algo que merece una mirada, detectado sin consultar a ningún modelo [R105.3]. */
export interface ObserverSignal {
  kind: SignalKind;
  /** Pregunta, error o aviso de gravedad alta: se consulta sin esperar al final del subdiagrama [R105.5]. */
  grave: boolean;
  text: string;
  seqs: number[];
  nodeId?: Id;
  path?: Id[];
  questionId?: string;
}

interface StepWatch {
  nodeId: Id;
  path: Id[];
  /** Lo trabaja un agente: los bucles y subdiagramas contienen a otros y su silencio no dice nada. */
  agent: boolean;
  running: boolean;
  /** Preguntas abiertas: esperar a la persona no es silencio. */
  waiting: number;
  queuedAt?: number;
  startedAt: number;
  lastAt: number;
  finishedAt?: number;
  seq: number;
  quiet?: boolean;
}

export interface ObserverState {
  readonly steps: ReadonlyMap<string, StepWatch>;
  /** Pasos que tocaron cada archivo. */
  readonly files: ReadonlyMap<string, readonly string[]>;
  readonly pairs: ReadonlyMap<string, number>;
  readonly durations: readonly number[];
  readonly paused: boolean;
  /** Pasos cuya salida lee el diagrama; sin él no se mira. */
  readonly readers?: ReadonlySet<string>;
}

export const newObserverState = (readers?: ReadonlySet<string>): ObserverState => ({ steps: new Map(), files: new Map(), pairs: new Map(), durations: [], paused: false, ...(readers ? { readers } : {}) });

/** Una línea que manda algo al diagrama: «RUTA: X», «RECHAZADO», «REHACER». En mayúsculas, para no confundir la prosa. */
const COMMAND = /^[\s>*#_-]*(?:VEREDICTO\s*:[\s*]*)?(RUTA\s*:\s*\S.*|RECHAZADO\b.*|REHACER\b.*)$/m;

const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const minutes = (ms: number) => `${Math.round(ms / MINUTE_MS)} min`;
const one = (s: string, n = 400) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const alertSignal = (e: Extract<RunEvent, { type: 'supervisor.alert' }>): ObserverSignal => ({
  kind: e.rule === 'isolation-failed' ? 'not-isolated' : 'alert',
  grave: e.gravity === 'high',
  text: `Aviso del Supervisor (${e.rule}): ${one(e.detail)}`,
  seqs: [e.seq],
  ...(e.nodeId !== undefined ? { nodeId: e.nodeId, path: [...(e.nodePath ?? [])] } : {}),
});

/** El estado después de un evento y las señales que deja: función pura [R105.3]. */
export function observe(state: ObserverState, e: RunEvent): { state: ObserverState; signals: ObserverSignal[] } {
  const at = Date.parse(e.ts);
  if (e.type === 'run.paused') return { state: { ...state, paused: true }, signals: [] };
  if (e.type === 'run.resumed') {
    // El tiempo en pausa no cuenta como silencio de nadie.
    return { state: { ...state, paused: false, steps: new Map([...state.steps].map(([k, s]) => [k, s.running ? { ...s, lastAt: at } : s])) }, signals: [] };
  }
  // Lo que anota el propio Observador no es actividad del paso.
  if (e.type === 'observer.advice') return { state, signals: [] };
  const nodeId = 'nodeId' in e ? e.nodeId : undefined;
  if (nodeId === undefined) {
    if (e.type === 'error') return { state, signals: [{ kind: 'error', grave: !e.retriable, text: `Error: ${one(e.message)}`, seqs: [e.seq] }] };
    return { state, signals: e.type === 'supervisor.alert' ? [alertSignal(e)] : [] };
  }
  const path = e.nodePath ?? [];
  const key = pathKey(path, nodeId);
  const signals: ObserverSignal[] = [];
  const add = (kind: SignalKind, text: string, grave = false, questionId?: string) => void signals.push({ kind, grave, text, seqs: [e.seq], nodeId, path: [...path], ...(questionId ? { questionId } : {}) });
  let step: StepWatch = { nodeId, path: [...path], agent: false, running: false, waiting: 0, startedAt: at, ...state.steps.get(key), lastAt: at, seq: e.seq, quiet: false };
  let { files, pairs, durations } = state;

  switch (e.type) {
    case 'node.queued':
      step.queuedAt = at;
      break;
    case 'node.started':
      if (step.queuedAt !== undefined && at - step.queuedAt >= LONG_MS) add('wait', `Esperó ${minutes(at - step.queuedAt)} en la cola antes de empezar.`);
      step = { nodeId, path: [...path], agent: false, running: true, waiting: 0, startedAt: at, lastAt: at, seq: e.seq };
      break;
    case 'agent.request':
      step.agent = true;
      break;
    case 'agent.question':
      step.waiting++;
      add('question', `Pregunta: ${one(e.text)}`, true, e.questionId);
      break;
    case 'agent.answer':
      step.waiting = Math.max(0, step.waiting - 1);
      break;
    case 'supervisor.alert':
      signals.push(alertSignal(e));
      break;
    case 'error':
      add('error', `Error: ${one(e.message)}`, !e.retriable);
      break;
    case 'node.retrying':
      add('retry', `Reintento ${e.attempt} de ${e.max}: ${one(e.message)}`);
      break;
    case 'file.produced': {
      if (e.reused || e.uncertain) break;
      const owners = files.get(e.path) ?? [];
      if (owners.includes(key)) break;
      for (const other of owners) {
        const o = state.steps.get(other);
        // Uno después de otro es el trabajo normal: solo cuenta si trabajaban a la vez.
        if (!o || (!o.running && (o.finishedAt ?? 0) <= step.startedAt)) continue;
        const pair = [key, other].sort().join('|');
        const n = pairs.get(pair) ?? 0;
        pairs = new Map(pairs).set(pair, n + 1);
        if (n < SAME_FILE_MAX) add('same-file', `Tocó ${e.path} a la vez que el paso ${other}, que trabaja en paralelo.`);
      }
      files = new Map(files).set(e.path, [...owners, key]);
      break;
    }
    case 'node.finished': {
      const took = at - step.startedAt;
      step = { ...step, running: false, waiting: 0, finishedAt: at };
      if (e.status === 'failed') add('error', 'El paso falló.', true);
      if (!step.agent || e.status !== 'succeeded') break;
      const usual = median(durations);
      if (durations.length >= SLOW_SAMPLE && took >= LONG_MS && took >= usual * SLOW_TIMES) add('slow', `Tardó ${minutes(took)}; lo normal en esta ejecución son ${minutes(usual)}.`);
      durations = [...durations, took];
      const asked = state.readers && !state.readers.has(key) ? COMMAND.exec(e.output?.text ?? '')?.[1] : undefined;
      if (asked) add('unread-output', `Su salida pide «${one(asked, 120)}», y en el diagrama no hay ningún router, revisión ni bucle que la lea.`);
      break;
    }
  }
  return { state: { ...state, files, pairs, durations, steps: new Map(state.steps).set(key, step) }, signals };
}

/** Los pasos que llevan 10 minutos sin emitir nada; cada silencio se señala una vez [R105.4]. */
export function silences(state: ObserverState, now: number): { state: ObserverState; signals: ObserverSignal[] } {
  if (state.paused) return { state, signals: [] };
  const signals: ObserverSignal[] = [];
  const steps = new Map(state.steps);
  for (const [key, s] of state.steps) {
    if (!s.agent || !s.running || s.waiting > 0 || s.quiet || now - s.lastAt < SILENCE_MS) continue;
    steps.set(key, { ...s, quiet: true });
    signals.push({ kind: 'silence', grave: false, text: `Lleva ${minutes(now - s.lastAt)} sin emitir nada, ni texto ni herramientas.`, seqs: [s.seq], nodeId: s.nodeId, path: [...s.path] });
  }
  return signals.length > 0 ? { state: { ...state, steps }, signals } : { state, signals };
}

/**
 * Pasos cuya salida lee el diagrama: los que entregan a un router o a una revisión, los de una conexión con condición
 * y el último de un bucle. El último de un subdiagrama hereda lo que haya después de él.
 */
export function outputReaders(root: Diagram, template: (node: DiagramNode) => Diagram | undefined): Set<string> {
  const read = new Set<string>();
  const walk = (d: Diagram, path: Id[], outside: boolean) => {
    const kinds = new Map(d.nodes.map((n) => [n.id, n.kind]));
    for (const n of d.nodes) {
      const isRead = d.edges.some((e) => {
        if (e.from !== n.id) return false;
        const to = kinds.get(e.to);
        return e.condition !== undefined || to === 'router' || to === 'review' || (to === 'output' && outside);
      });
      if (isRead) read.add(pathKey(path, n.id));
      const inner = n.kind === 'loop' ? n.loop?.body : n.kind === 'subdiagram' ? template(n) : undefined;
      if (inner && path.length < 8) walk(inner, [...path, n.id], n.kind === 'loop' || isRead);
    }
  };
  walk(root, [], false);
  return read;
}
