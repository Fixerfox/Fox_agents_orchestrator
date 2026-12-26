import { parallelRegions, validateDiagram, type Diagram, type Id, type ValidationIssue } from '@orquestador/core';
import { getLevel } from './ops';
import { t, type MessageKey } from './i18n';

export interface LocalizedProblem {
  code: string;
  message: string;
  /** Nodo del nivel actual al que se atribuye (el propio nodo o el bucle que contiene el problema). */
  nodeId?: Id;
  /** Cadena de bucles donde ocurre, en texto legible. */
  where: string;
  path: Id[];
  /** `warning`: diagrama a medio montar; `error`: el resto [R32.10]. */
  severity: 'warning' | 'error';
}

/** Problemas normales mientras se monta un diagrama: avisos, no errores [R32.10]. */
export const WARNING_CODES: ReadonlySet<string> = new Set(['unreachable', 'router-no-outgoing', 'review-no-approved', 'extra-without-task', 'shared-fan', 'verdict-unread', 'model-switch']);

/**
 * Pasos con skills, contextos o MCP añadidos pero sin tarea [R36.15]. Es un aviso del editor y no de la validación
 * del motor: no impide ejecutar.
 */
export function extraWithoutTask(level: Diagram, path: Id[] = []): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const n of level.nodes) {
    const e = n.extra;
    if (n.kind === 'agent' && e && (e.skillIds?.length || e.contextIds?.length || e.mcpIds?.length) && !(n.task ?? '').trim()) {
      out.push({ code: 'extra-without-task', message: `${n.label ?? n.id} tiene conocimiento añadido y no tiene tarea`, nodeId: n.id, path });
    }
    if (n.kind === 'loop' && n.loop) out.push(...extraWithoutTask(n.loop.body, [...path, n.id]));
  }
  return out;
}

/** Abanicos cuyas ramas comparten carpeta porque el aislamiento está apagado [R73.21]. */
export function sharedFans(level: Diagram, path: Id[] = []): ValidationIssue[] {
  const out: ValidationIssue[] = parallelRegions(level).map((r) => ({ code: 'shared-fan', message: 'Estas ramas comparten carpeta', nodeId: r.id, path }));
  for (const n of level.nodes) if (n.kind === 'loop' && n.loop) out.push(...sharedFans(n.loop.body, [...path, n.id]));
  return out;
}

const WRITTEN_VERDICT = /\b(?:VEREDICTO|VERDICT|RUTA)\s*:\s*[*_`"«]*[A-ZÁÉÍÓÚÑ]{4,}/;

/**
 * Pasos cuya tarea pide un veredicto escrito que ninguna conexión usa: si rechaza, el flujo sigue igual [R107.18]. En
 * un bucle lo puede leer el evaluador.
 */
export function unreadVerdicts(level: Diagram): ValidationIssue[] {
  const kinds = new Map(level.nodes.map((n) => [n.id, n.kind]));
  return level.nodes
    .filter((n) => n.kind === 'agent' && WRITTEN_VERDICT.test(n.task ?? ''))
    .filter((n) => !level.edges.some((e) => e.from === n.id && ['router', 'review'].includes(kinds.get(e.to) ?? '')))
    .map((n) => ({ code: 'verdict-unread', message: `${n.label ?? n.id} pide un veredicto que nadie lee`, nodeId: n.id, path: [] }));
}

/**
 * Dos pasos seguidos del mismo agente con modelos distintos: no comparten la caché, y el segundo vuelve a pagar todo
 * su contexto [R109.19]. Sin modelo en el paso vale el de la ficha.
 */
export function modelSwitches(level: Diagram, path: Id[] = []): ValidationIssue[] {
  const byId = new Map(level.nodes.map((n) => [n.id, n]));
  const out: ValidationIssue[] = [];
  for (const e of level.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (a?.kind !== 'agent' || b?.kind !== 'agent' || !a.agentId || a.agentId !== b.agentId) continue;
    if ((a.model ?? '') === (b.model ?? '')) continue;
    out.push({ code: 'model-switch', message: `${a.label ?? a.id} y ${b.label ?? b.id} usan modelos distintos`, nodeId: b.id, path });
  }
  for (const n of level.nodes) if (n.kind === 'loop' && n.loop) out.push(...modelSwitches(n.loop.body, [...path, n.id]));
  return out;
}

export interface ProblemsView {
  all: LocalizedProblem[];
  /** Mensajes por nodo del nivel actual. */
  byNode: Record<Id, string[]>;
  /** Nodos del nivel actual cuyos problemas son todos avisos. */
  warningOnly: Record<Id, true>;
  count: number;
  warnings: number;
  errors: number;
  runnable: boolean;
}

const nameOf = (level: Diagram, id: Id | undefined): string => {
  if (id === undefined) return '';
  const n = level.nodes.find((x) => x.id === id);
  return n?.label ?? id;
};

function describe(root: Diagram, issue: ValidationIssue): { message: string; where: string } {
  let level = root;
  const names: string[] = [];
  for (const id of issue.path) {
    names.push(nameOf(level, id));
    try {
      level = getLevel(level, [id]);
    } catch {
      break;
    }
  }
  const key = `problem.${issue.code}` as MessageKey;
  const message = t(key, { node: nameOf(level, issue.nodeId), message: issue.message });
  return { message, where: names.join(' › ') };
}

/** Valida todo el diagrama y reparte los problemas entre los nodos del nivel que se está viendo. */
export function computeProblems(root: Diagram, path: readonly Id[], opts: { sharedFans?: boolean; launch?: boolean } = {}): ProblemsView {
  const core = validateDiagram(root);
  const issues = [...core, ...extraWithoutTask(root), ...unreadVerdicts(root), ...modelSwitches(root), ...(opts.sharedFans ? sharedFans(root) : [])];
  const all: LocalizedProblem[] = [];
  const byNode: Record<Id, string[]> = {};
  const nodeErrors = new Set<Id>();
  for (const issue of issues) {
    // Durante el montaje se toleran pasos aún sin conectar. Al lanzar, cada incidencia del motor bloquea [R222.1].
    const severity = opts.launch ? (all.length < core.length ? 'error' : 'warning') : WARNING_CODES.has(issue.code) ? 'warning' : 'error';
    const { message, where } = describe(root, issue);
    let nodeId: Id | undefined;
    const sameLevel = issue.path.length === path.length && issue.path.every((id, i) => id === path[i]);
    const insideChild = issue.path.length > path.length && path.every((id, i) => id === issue.path[i]);
    if (sameLevel) nodeId = issue.nodeId;
    else if (insideChild) nodeId = issue.path[path.length];
    if (opts.launch) nodeId = issue.nodeId; // La navegación salta al nivel del fallo, no al bucle contenedor.
    const shown = insideChild && !opts.launch ? t('problems.inside', { where, message }) : message;
    all.push({ code: issue.code, message: shown, ...(nodeId !== undefined ? { nodeId } : {}), where, path: issue.path, severity });
    if (nodeId !== undefined) {
      (byNode[nodeId] ??= []).push(shown);
      if (severity === 'error') nodeErrors.add(nodeId);
    }
  }
  const warningOnly: Record<Id, true> = {};
  for (const id of Object.keys(byNode)) if (!nodeErrors.has(id)) warningOnly[id] = true;
  const warnings = all.filter((p) => p.severity === 'warning').length;
  return { all, byNode, warningOnly, count: all.length, warnings, errors: all.length - warnings, runnable: core.length === 0 };
}
