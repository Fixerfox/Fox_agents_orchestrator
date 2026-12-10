import { CURRENT_SCHEMA_VERSION, innerFrom, pathKey, type Diagram, type DiagramNode, type Id, type InnerDiagram, type RunEvent } from '@orquestador/core';
import { isOpenStatus, type LiveNodeStatus, type LiveView, type LoopInfo } from './live';
import type { TimelineStep } from './runs-view';
import type { TokenUsage } from './usage-text';

export interface StepUsage extends TokenUsage {
  costUsd: number;
}

export interface ActiveInside {
  key: string;
  label: string;
  status: LiveNodeStatus;
  /** Vuelta, si es un bucle. */
  loop?: LoopInfo;
}

/** Cómo va un subdiagrama por dentro [R104.4]. */
export interface SubdiagramProgress {
  /** Pasos de su nivel, sin Entrada ni Salida; un bucle u otro subdiagrama cuenta como uno. */
  total: number;
  done: number;
  active: ActiveInside[];
  /** Claves completas de lo que falló y de lo que espera respuesta, a cualquier profundidad. */
  failed: string[];
  waiting: string[];
  /** Pasos con avisos del Supervisor, a cualquier profundidad [R104.6]. */
  alerts: string[];
  usage: StepUsage;
  /** Se reutilizó entero al reanudar: dentro no se ejecutó nada [R104.13]. */
  reused?: true;
}

const isEnd = (n: DiagramNode) => n.kind === 'entry' || n.kind === 'output';
const isDone = (s: LiveNodeStatus | undefined) => s === 'succeeded' || s === 'skipped';
const under = (key: string, parent: string) => key.startsWith(`${parent}/`);
const isEndKey = (key: string) => /(^|\/)(entry|output)$/.test(key);
/** Solo el paso concreto: un contenedor que tiene otro de la lista dentro no dice dónde está. */
const deepest = (keys: readonly string[]) => keys.filter((k) => !keys.some((o) => under(o, k)));

/** Avance de un subdiagrama a partir de su diagrama y del estado en vivo; `path` es la ruta completa de su nodo [R104.4]. */
export function subdiagramProgress(diagram: Diagram, live: LiveView, path: readonly Id[]): SubdiagramProgress {
  const self = path.join('/');
  const steps = diagram.nodes.filter((n) => !isEnd(n));
  const reused = live.reused?.[self] === true;
  const active: ActiveInside[] = [];
  let done = 0;
  for (const n of steps) {
    const key = pathKey(path, n.id);
    const status = live.nodeStatus[key];
    if (isDone(status)) done++;
    if (isOpenStatus(status)) active.push({ key, label: n.label ?? n.id, status: status!, ...(live.loops[key] ? { loop: live.loops[key] } : {}) });
  }
  const usage: StepUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  for (const [key, u] of Object.entries(live.stepUsage ?? {})) {
    if (!under(key, self)) continue;
    usage.inputTokens += u.inputTokens;
    usage.outputTokens += u.outputTokens;
    usage.costUsd += u.costUsd;
    if (u.cachedTokens) usage.cachedTokens = (usage.cachedTokens ?? 0) + u.cachedTokens;
  }
  // Si al final salió bien (otra rama, otro intento), un fallo de dentro ya no necesita a nadie.
  const fine = isDone(live.nodeStatus[self]);
  const failed = fine ? [] : deepest(Object.keys(live.nodeStatus).filter((k) => under(k, self) && !isEndKey(k) && live.nodeStatus[k] === 'failed'));
  return {
    total: steps.length,
    done: reused ? steps.length : done,
    active,
    failed,
    waiting: live.pending.map((q) => pathKey(q.nodePath, q.nodeId)).filter((k) => under(k, self)),
    alerts: Object.keys(live.alerts).filter((k) => under(k, self)),
    usage,
    ...(reused ? { reused: true as const } : {}),
  };
}

/** Avance de todos los subdiagramas de una ejecución, por la clave de su nodo, a cualquier profundidad [R104.5]. */
export function runProgress(diagram: Diagram, live: LiveView, inner: InnerDiagram): Record<string, SubdiagramProgress> {
  const out: Record<string, SubdiagramProgress> = {};
  const walk = (level: Diagram, path: readonly Id[]) => {
    if (path.length > 12) return; // una copia que se contiene a sí misma no se ejecuta, pero tampoco puede colgar la vista
    for (const n of level.nodes) {
      if (n.kind !== 'loop' && n.kind !== 'subdiagram') continue;
      const inside = inner(n, path);
      if (!inside) continue;
      const own = [...path, n.id];
      if (n.kind === 'subdiagram') out[own.join('/')] = subdiagramProgress(inside, live, own);
      walk(inside, own);
    }
  };
  walk(diagram, []);
  return out;
}

const COLS = 4;
const FROM_EVENTS = 'eventos:';

/** Es un nivel sacado de los eventos: sin conexiones y solo con lo que empezó [R104.13]. */
export const isFromEvents = (level: Diagram): boolean => level.id.startsWith(FROM_EVENTS);

/**
 * Nivel dibujado solo con los eventos, para las ejecuciones que no guardaron la copia de sus subdiagramas: una rejilla
 * con los pasos que empezaron, en orden y sin conexiones [R104.13].
 */
export function levelFromEvents(events: readonly RunEvent[], path: readonly Id[], agentName: (agentId: Id) => string | undefined = () => undefined): Diagram {
  const at = path.join('/');
  const nodes = new Map<Id, DiagramNode>();
  for (const e of events) {
    if ((e.nodePath ?? []).join('/') !== at || !('nodeId' in e) || e.nodeId === undefined) continue;
    const id = e.nodeId;
    if (id === 'entry' || id === 'output') continue;
    if (e.type === 'node.started' && !nodes.has(id)) {
      const i = nodes.size;
      nodes.set(id, { id, kind: 'transform', label: id, position: { x: (i % COLS) * 280, y: Math.floor(i / COLS) * 180 } });
    }
    const n = nodes.get(id);
    if (!n) continue;
    if (e.type === 'agent.request') nodes.set(id, { ...n, kind: 'agent', agentId: e.agentId, label: agentName(e.agentId) ?? id });
    if (e.type === 'subdiagram.started') nodes.set(id, { ...n, kind: 'subdiagram', subdiagram: { templateId: e.templateId, version: e.version } });
  }
  return { schemaVersion: CURRENT_SCHEMA_VERSION, id: `${FROM_EVENTS}${at}`, name: path[path.length - 1] ?? '', nodes: [...nodes.values()], edges: [] };
}

/** Niveles de una ejecución: las copias que guardó y, donde falten, lo que digan sus eventos [R104.13]. */
export function runInner(copies: readonly Diagram[], events: () => readonly RunEvent[], agentName?: (agentId: Id) => string | undefined): InnerDiagram {
  const saved = innerFrom(copies);
  // Cada nivel se saca una vez por cada tanda de eventos: los nombres de los pasos lo piden muchas veces.
  let from: readonly RunEvent[] | undefined;
  let seen = new Map<string, Diagram>();
  return (n, path) => {
    const copy = saved(n, path);
    if (copy || n.kind !== 'subdiagram') return copy;
    const now = events();
    if (now !== from) [from, seen] = [now, new Map()];
    const own = [...path, n.id];
    const key = own.join('/');
    const level = seen.get(key) ?? levelFromEvents(now, own, agentName);
    seen.set(key, level);
    return level.nodes.length > 0 ? level : undefined;
  };
}

/** Lo primero que pide atención fuera del nivel que se mira: una pregunta o, si no, un fallo [R104.9]. */
export function attentionOutside(live: LiveView, path: readonly Id[]): { key: string; kind: 'waiting' | 'failed' } | undefined {
  if (live.status !== 'running') return undefined;
  const here = path.join('/');
  const away = (key: string) => path.length > 0 && !under(key, here);
  const waiting = live.pending.map((q) => pathKey(q.nodePath, q.nodeId)).find(away);
  if (waiting) return { key: waiting, kind: 'waiting' };
  const failed = deepest(Object.keys(live.nodeStatus).filter((k) => !isEndKey(k) && live.nodeStatus[k] === 'failed')).find(away);
  return failed ? { key: failed, kind: 'failed' } : undefined;
}

/** Paso activo a cualquier nivel: qué hace y desde cuándo [R104.11]. */
export interface ActiveStep {
  key: string;
  nodeId: Id;
  nodePath: Id[];
  status: LiveNodeStatus;
  sinceTs?: string;
  /** Última herramienta de esta pasada. */
  tool?: string;
}

/** Los pasos activos de cualquier nivel; un contenedor solo sale si dentro no trabaja nadie [R104.11]. */
export function activeSteps(events: readonly RunEvent[], live: LiveView): ActiveStep[] {
  const open = deepest(Object.keys(live.nodeStatus).filter((k) => isOpenStatus(live.nodeStatus[k]) && !isEndKey(k)));
  const want = new Map(open.map((key) => [key, { key, nodeId: key.split('/').pop()!, nodePath: key.split('/').slice(0, -1), status: live.nodeStatus[key]! } as ActiveStep]));
  for (const e of events) {
    if (e.type !== 'node.started' && e.type !== 'tool.called') continue;
    const s = want.get(pathKey(e.nodePath, e.nodeId));
    if (!s) continue;
    if (e.type === 'node.started') {
      s.sinceTs = e.ts;
      delete s.tool;
    } else s.tool = e.tool;
  }
  return [...want.values()];
}

/** Fila del cronograma, con su sangría y, si es un subdiagrama con pasos dentro, cuántos lleva [R104.12]. */
export interface TimelineRow {
  step: TimelineStep;
  depth: number;
  inside: number;
}

/** Ordena los pasos con los de cada subdiagrama debajo del suyo; los de un subdiagrama plegado no salen [R104.12]. */
export function groupTimeline(steps: readonly TimelineStep[], groups: ReadonlySet<string>, folded: ReadonlySet<string> = new Set()): TimelineRow[] {
  const keys = new Set(steps.map((s) => s.key).filter((k) => groups.has(k)));
  const children = new Map<string, TimelineStep[]>();
  for (const s of steps) {
    let parent = '';
    for (let i = s.nodePath.length; i > 0 && parent === ''; i--) {
      const k = s.nodePath.slice(0, i).join('/');
      if (keys.has(k)) parent = k;
    }
    children.set(parent, [...(children.get(parent) ?? []), s]);
  }
  const out: TimelineRow[] = [];
  const emit = (parent: string, depth: number) => {
    for (const step of children.get(parent) ?? []) {
      const inside = children.get(step.key)?.length ?? 0;
      out.push({ step, depth, inside });
      if (inside > 0 && !folded.has(step.key)) emit(step.key, depth + 1);
    }
  };
  emit('', 0);
  return out;
}
