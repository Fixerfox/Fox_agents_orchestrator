import { branchesOf, type RunBranches } from './branches';
import type { KnowledgeState } from './knowledge';
import { delegateViews, observerAdvice, pathKey, type DelegateView, type ObserverAdvice, type Id, type NodeStatus, type Payload, type ReviewQuestion, type RunEvent, type RunStatus } from '@orquestador/core';

export interface PendingItem {
  questionId: string;
  nodeId: Id;
  nodePath: Id[];
  text: string;
  options?: string[];
  /** Confirmación del paso antes de terminar [R43.9]. */
  confirm?: { round: number };
  /** Pregunta de una revisión humana [R53.15]. */
  review?: ReviewQuestion;
  /** Cómo va «Que decida un agente», en las del Supervisor [R106.2]. */
  delegate?: DelegateView;
  /** Opinión del Observador [R105.11]. */
  advice?: ObserverAdvice;
}

export interface LoopInfo {
  n: number;
  max: number;
  verdict: 'continue' | 'done';
  reason?: string;
}

/** Última decisión de una revisión [R34.18]. */
export interface ReviewInfo {
  n: number;
  max: number;
  verdict: 'approved' | 'rejected' | 'exhausted';
  reason?: string;
}

/**
 * Estado de un paso tal como se muestra. `interrupted`: quedó abierto (en cola, ejecutando o esperando)
 * en una ejecución que ya no está en marcha; no lo emite el motor, lo deduce `settleLive` (R35.14).
 */
export type LiveNodeStatus = NodeStatus | 'interrupted';

export interface LiveView {
  /** Último intento de cada paso: qué skills, contextos y MCP se incluyeron, usaron o faltaron (`nodo` → `skill:id`…) [R36.18]. */
  knowledge: Record<string, Record<string, KnowledgeState>>;
  status: RunStatus | 'idle';
  reason?: string;
  /** La persona o el asistente la dio por buena [R65.8]. */
  accepted?: { by: 'user' | 'assistant'; reason: string; previousReason?: string };
  paused: boolean;
  /** Estado por nodo; la clave es la ruta completa (`bucle/nodo`). */
  nodeStatus: Record<string, LiveNodeStatus>;
  /** Aristas recorridas (`bucle/arista`). */
  edges: Set<string>;
  /** Último estado de cada bucle (`bucle`). */
  loops: Record<string, LoopInfo>;
  /** Última decisión de cada revisión (`bucle/revisión`) [R34.18]. */
  reviews: Record<string, ReviewInfo>;
  /** Revisiones que acabaron por ⏱ Agotado, con su ruta [R34.18]. */
  exhausted: { nodeId: Id; nodePath: Id[] }[];
  usage: { inputTokens: number; outputTokens: number; costUsd: number; /** Leídos de la caché, ya incluidos en la entrada [R83.5]. */ cachedTokens?: number; /** Escritos en caché [R109.1]. */ cacheWriteTokens?: number };
  /** Lo mismo por paso, para sumar lo de dentro de un subdiagrama [R104.4]. */
  stepUsage?: Record<string, LiveView['usage']>;
  /** Pasos que no se ejecutaron: al reanudar se reutilizó lo de antes [R104.13]. */
  reused?: Record<string, true>;
  budgetReached?: { limit: 'tokens' | 'cost'; used: number; max: number };
  pending: PendingItem[];
  /** Texto de salida de la ejecución (nodo `output` raíz). */
  finalOutput?: string;
  produced: { nodeId: Id; path: string; nodePath: Id[] }[];
  /** Ramas de git de cada paso, por orden de uso [R58.6]. */
  branches: Record<string, string[]>;
  /** Lo que hizo cada paso en las ramas: commit, push… [R58.12]. */
  gitActions: RunBranches['actions'];
  /** PR o merge request que creó cada paso [R58.15]. */
  gitLinks: RunBranches['links'];
  /** Avisos del Supervisor de cada paso [R60.9]. */
  alerts: Record<string, string[]>;
  /** Pasos sin señales de vida (minutos) o cortados por el motor y a punto de reintentarse [R70.20]. */
  health: Record<string, StepHealth>;
  /** Ramas en paralelo: «aislada» en sus pasos y, al juntarse, «fusionada» o «conflicto» en lo que las junta [R73.20]. */
  isolation: Record<string, 'isolated' | 'merged' | 'conflict'>;
  needsAttention: boolean;
  /** Pasos esperando hueco en toda la app (agentes trabajando) y cómo van en la pausa [R77.3][R77.13]. */
  waits: Record<string, StepWait>;
  /** El proveedor pidió esperar hasta esa hora [R77.5]. */
  cooldown?: { provider: string; untilTs: string };
  /** Se pasó del 80 % del presupuesto [R77.6]. */
  budgetWarning?: { limit: 'tokens' | 'cost'; used: number; max: number };
}

/** Por qué está quieto un paso que ya empezó [R77.3][R77.13]. */
export interface StepWait {
  /** Esperando hueco: agentes trabajando en toda la app. */
  queuedBehind?: number;
  /** En pausa: terminando lo que hace, o ya retenido. */
  pause?: 'pausing' | 'paused';
}

/** Cómo va un paso en marcha: sin actividad desde hace N minutos, o cortado y a punto de reintentarse [R70.20]. */
export interface StepHealth {
  stalledMinutes?: number;
  cut?: 'idle' | 'tool' | 'total' | 'loop';
}

/** Eventos que dicen que un paso sigue vivo [R70.1]. */
const ALIVE = new Set<RunEvent['type']>(['token.stream', 'tool.called', 'tool.result', 'tool.media', 'file.produced', 'agent.usage', 'knowledge.used', 'knowledge.unmet', 'agent.answer']);

export const EMPTY_LIVE: LiveView = {
  knowledge: {},
  status: 'idle',
  paused: false,
  nodeStatus: {},
  edges: new Set(),
  loops: {},
  reviews: {},
  exhausted: [],
  usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
  pending: [],
  produced: [],
  branches: {},
  gitActions: {},
  gitLinks: {},
  alerts: {},
  health: {},
  isolation: {},
  needsAttention: false,
  waits: {},
};

const textOf = (p: Payload | undefined): string | undefined => (p ? p.text : undefined);

/** Estado visible de una ejecución, reconstruido solo con sus eventos (vivo o replay). */
export function deriveLive(events: readonly RunEvent[]): LiveView {
  if (events.length === 0) return EMPTY_LIVE;
  const v: LiveView = { ...EMPTY_LIVE, knowledge: {}, status: 'running', nodeStatus: {}, edges: new Set(), loops: {}, reviews: {}, exhausted: [], usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, pending: [], produced: [], alerts: {}, health: {}, isolation: {}, waits: {}, stepUsage: {}, reused: {} };
  const agentSteps = new Set<string>();
  let held = new Set<string>();
  const open = new Map<string, PendingItem>();
  // Orden en que empezó cada paso y se recorrió cada conexión, para reiniciar la vuelta al volver atrás [R38.18].
  const startedAt = new Map<string, number>();
  const edgeAt = new Map<string, number>();
  /** Revisiones que han mandado volver: su «correcto» sería engañoso, así que no se pinta [R38.18]. */
  const sentBack = new Set<string>();
  let idx = 0;
  for (const e of events) {
    idx++;
    const np = e.nodePath ?? [];
    if (ALIVE.has(e.type) && 'nodeId' in e && e.nodeId !== undefined) delete v.health[pathKey(np, e.nodeId)];
    switch (e.type) {
      case 'run.finished':
        v.status = e.status;
        if (e.reason !== undefined) v.reason = e.reason;
        v.paused = false;
        break;
      // Dada por buena: se ve terminada bien, con el motivo; el fallo original queda en `accepted` [R65.8].
      case 'run.accepted':
        v.status = 'succeeded';
        v.reason = e.reason;
        v.accepted = { by: e.by, reason: e.reason, ...(e.previousReason !== undefined ? { previousReason: e.previousReason } : {}) };
        break;
      case 'run.paused':
        v.paused = true;
        held = new Set();
        break;
      case 'run.resumed':
        v.paused = false;
        held = new Set();
        break;
      case 'node.paused':
        held.add(pathKey(np, e.nodeId));
        break;
      case 'provider.cooldown':
        if (!v.cooldown || v.cooldown.untilTs < e.untilTs) v.cooldown = { provider: e.provider, untilTs: e.untilTs };
        break;
      case 'run.budget_warning':
        v.budgetWarning = { limit: e.limit, used: e.used, max: e.max };
        break;
      case 'run.budget_reached':
        v.budgetReached = { limit: e.limit, used: e.used, max: e.max };
        break;
      case 'agent.request':
        // Cada intento empieza de cero: lo que se ve es el estado del último [R36.18].
        v.knowledge[pathKey(np, e.nodeId)] = {};
        agentSteps.add(pathKey(np, e.nodeId));
        // Ya tiene hueco en toda la app [R77.3].
        if (v.waits[pathKey(np, e.nodeId)]?.queuedBehind !== undefined) {
          delete v.waits[pathKey(np, e.nodeId)];
          if (v.nodeStatus[pathKey(np, e.nodeId)] === 'queued') v.nodeStatus[pathKey(np, e.nodeId)] = 'running';
        }
        delete v.health[pathKey(np, e.nodeId)];
        break;
      case 'node.timeout':
        v.health[pathKey(np, e.nodeId)] = { cut: e.kind };
        break;
      case 'knowledge.used':
        (v.knowledge[pathKey(np, e.nodeId)] ??= {})[`${e.kind}:${e.id}`] = e.via === 'inline' ? 'included' : 'used';
        break;
      case 'knowledge.unmet':
        (v.knowledge[pathKey(np, e.nodeId)] ??= {})[`${e.kind}:${e.id}`] = 'missing';
        break;
      case 'node.queued':
        v.nodeStatus[pathKey(np, e.nodeId)] = 'queued';
        if (e.others !== undefined) v.waits[pathKey(np, e.nodeId)] = { queuedBehind: e.others };
        break;
      case 'node.started':
        v.nodeStatus[pathKey(np, e.nodeId)] = 'running';
        startedAt.set(pathKey(np, e.nodeId), idx);
        break;
      case 'node.finished':
        if (sentBack.delete(pathKey(np, e.nodeId)) && e.status === 'succeeded') delete v.nodeStatus[pathKey(np, e.nodeId)];
        else v.nodeStatus[pathKey(np, e.nodeId)] = e.status;
        delete v.health[pathKey(np, e.nodeId)];
        delete v.waits[pathKey(np, e.nodeId)];
        if (np.length === 0 && e.nodeId === 'output') {
          const t = textOf(e.output);
          if (t !== undefined) v.finalOutput = t;
        }
        break;
      case 'agent.question': {
        const item: PendingItem = { questionId: e.questionId, nodeId: e.nodeId, nodePath: [...np], text: e.text, ...(e.options ? { options: e.options } : {}), ...(e.confirm ? { confirm: e.confirm } : {}), ...(e.review ? { review: e.review } : {}) };
        open.set(e.questionId, item);
        v.nodeStatus[pathKey(np, e.nodeId)] = 'waiting_input';
        break;
      }
      case 'agent.answer':
        open.delete(e.questionId);
        v.nodeStatus[pathKey(np, e.nodeId)] = 'running';
        break;
      case 'agent.usage':
        for (const u of [v.usage, (v.stepUsage![pathKey(np, e.nodeId)] ??= { inputTokens: 0, outputTokens: 0, costUsd: 0 })]) {
          u.inputTokens += e.inputTokens;
          u.outputTokens += e.outputTokens;
          u.costUsd += e.costUsd ?? 0;
          if (e.cachedTokens) u.cachedTokens = (u.cachedTokens ?? 0) + e.cachedTokens;
          if (e.cacheWriteTokens) u.cacheWriteTokens = (u.cacheWriteTokens ?? 0) + e.cacheWriteTokens;
        }
        break;
      case 'node.reused':
        v.reused![pathKey(np, e.nodeId)] = true;
        break;
      case 'edge.traversed':
        v.edges.add(pathKey(np, e.edgeId));
        edgeAt.set(pathKey(np, e.edgeId), idx);
        break;
      case 'loop.iteration':
        v.loops[pathKey(np, e.loopId)] = { n: e.n, max: e.max, verdict: e.verdict, ...(e.reason !== undefined ? { reason: e.reason } : {}) };
        break;
      case 'review.decided':
        v.reviews[pathKey(np, e.nodeId)] = { n: e.round, max: e.max, verdict: e.verdict, ...(e.reason !== undefined ? { reason: e.reason } : {}) };
        if (e.verdict === 'exhausted') v.exhausted.push({ nodeId: e.nodeId, nodePath: [...np] });
        if (e.verdict === 'rejected' && e.returnTo !== undefined) {
          // Vuelve atrás: lo recorrido desde que empezó el paso de destino es de la vuelta anterior; se borra para
          // que no parezca que la nueva ya ha pasado por ahí. La decisión de la revisión se sigue viendo [R38.18].
          const back = startedAt.get(pathKey(np, e.returnTo));
          if (back !== undefined) {
            for (const [k, at] of edgeAt) {
              if (at <= back) continue;
              v.edges.delete(k);
              edgeAt.delete(k);
            }
            for (const [k, at] of startedAt) {
              if (at <= back) continue;
              delete v.nodeStatus[k];
              startedAt.delete(k);
            }
            delete v.nodeStatus[pathKey(np, e.returnTo)];
          }
          sentBack.add(pathKey(np, e.nodeId));
        }
        break;
      case 'file.produced':
        v.produced.push({ nodeId: e.nodeId, path: e.path, nodePath: [...np] });
        break;
      case 'workspace.opened':
        for (const id of e.branchNodeIds) v.isolation[pathKey(np, id)] = 'isolated';
        break;
      case 'workspace.merged':
        if (e.regionId !== undefined && v.isolation[pathKey(np, e.nodeId)] !== 'conflict') v.isolation[pathKey(np, e.nodeId)] = 'merged';
        break;
      case 'workspace.conflict':
        v.needsAttention = true;
        for (const id of e.nodeIds) v.isolation[pathKey(np, id)] = 'conflict';
        break;
      case 'workspace.resolved':
        for (const id of e.nodeIds) v.isolation[pathKey(np, id)] = 'merged';
        v.needsAttention = false;
        break;
      case 'supervisor.alert':
        if (e.nodeId !== undefined) {
          const key = pathKey(np, e.nodeId);
          v.alerts[key] = [...(v.alerts[key] ?? []), e.detail];
          // «Sin actividad desde hace N min» [R70.20].
          const m = e.rule === 'stalled' ? /(\d+) min/.exec(e.detail) : null;
          if (m) v.health[key] = { stalledMinutes: Number(m[1]) };
        }
        break;
      default:
        break;
    }
  }
  const delegates = open.size > 0 ? delegateViews(events) : undefined;
  const advice = open.size > 0 ? observerAdvice(events) : undefined;
  v.pending = [...open.values()].map((q) => ({ ...q, ...(delegates?.has(q.questionId) ? { delegate: delegates.get(q.questionId)! } : {}), ...(advice?.has(q.questionId) ? { advice: advice.get(q.questionId)! } : {}) }));
  // En pausa, los pasos de agente en marcha terminan lo que hacen y quedan retenidos [R77.13].
  if (v.paused && v.status === 'running') {
    for (const k of agentSteps) if (v.nodeStatus[k] === 'running') v.waits[k] = { ...v.waits[k], pause: held.has(k) ? 'paused' : 'pausing' };
  }
  if (v.status !== 'running') delete v.cooldown;
  const git = branchesOf(events);
  v.branches = git.byStep;
  v.gitActions = git.actions;
  v.gitLinks = git.links;
  return v;
}

const OPEN: readonly LiveNodeStatus[] = ['queued', 'running', 'waiting_input'];

/** ¿Sigue abierto este estado (en cola, ejecutando o esperando respuesta)? */
export const isOpenStatus = (s: LiveNodeStatus | undefined): boolean => s !== undefined && OPEN.includes(s);

/**
 * Estado de una ejecución que ya no está en marcha: ningún paso queda «ejecutando», «en cola» ni
 * «esperando tu respuesta» (pasan a `interrupted`), no hay preguntas que contestar ni pausa (R35.14).
 */
export function settleLive(live: LiveView): LiveView {
  const nodeStatus: Record<string, LiveNodeStatus> = {};
  for (const [k, s] of Object.entries(live.nodeStatus)) nodeStatus[k] = isOpenStatus(s) ? 'interrupted' : s;
  return { ...live, nodeStatus, pending: [], paused: false };
}

export interface BudgetLimits {
  maxTokens?: number;
  maxCostUsd?: number;
}

/** Lo que queda de presupuesto (R15.9). `undefined` en lo que no tiene límite. */
export function budgetRemaining(live: LiveView, limits: BudgetLimits): { tokens?: number; costUsd?: number } {
  const used = live.usage.inputTokens + live.usage.outputTokens;
  return {
    ...(limits.maxTokens !== undefined ? { tokens: Math.max(0, limits.maxTokens - used) } : {}),
    ...(limits.maxCostUsd !== undefined ? { costUsd: Math.max(0, limits.maxCostUsd - live.usage.costUsd) } : {}),
  };
}

export { stepOverview, transcriptItems, type StepOverview, type TranscriptItem } from './transcript-items';
export { conversationBlocks, toolTarget, type ConversationBlock } from './live-blocks';
