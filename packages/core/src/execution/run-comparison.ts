import { templateIds, type Diagram } from '../diagrams';
import { redactString } from '../shared';
import type { RunEvent } from './events';
import { pathKey } from './replay';

/** Lectura local de una ejecución. Los textos de los registros y las copias quedan aquí [R226.5]. */
export interface RunSample {
  events: readonly RunEvent[] | null;
  diagram: Diagram | null;
  copies: readonly Diagram[] | null;
}

export interface RecordedControl {
  kind: 'check' | 'verify' | 'supervisor' | 'deliverable';
  step: string;
  id: string;
  ok: boolean;
  failures: number;
}

/** Solo se compara lo que quedó guardado. No se cargan la biblioteca ni el flujo actual. */
function snapshots({ diagram, copies, events }: RunSample) {
  if (!diagram || !events) return undefined;
  const start = events.find(e => e.type === 'run.started');
  if (!start) return undefined;
  const sub = [...(copies ?? [])].sort((a,b) => a.id.localeCompare(b.id));
  const ids = new Set(sub.map(d => d.id));
  if ([diagram, ...sub].some(d => [...templateIds(d)].some(id => !ids.has(id)))) return undefined;
  return { diagram, sub, deliverable: start.deliverable };
}

function entry({ diagram, events }: RunSample) {
  const id = diagram?.nodes.find(n => n.kind === 'entry')?.id;
  const event = events?.find(e => e.type === 'node.started' && e.nodeId === id && !e.nodePath?.length);
  return event?.type === 'node.started' ? event.input : undefined;
}

// Las claves de un objeto pueden guardarse en otro orden sin cambiar su contenido.
function stable(value: unknown) {
  return JSON.stringify(value, (_key, v: unknown) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b))) : v);
}
function compare(a: unknown, b: unknown): 'same' | 'different' | 'unknown' {
  return a === undefined || b === undefined ? 'unknown' : stable(a) === stable(b) ? 'same' : 'different';
}

/** Último resultado por control y ruta, sin ocultar fallos de intentos anteriores [R226.4]. */
function report({ events }: RunSample) {
  const checks = new Map<string, RecordedControl>();
  const models = new Set<string>();
  let requests = 0, retries = 0, human = false, skipped = 0;
  let input = 0, output = 0, cached = 0, turns = 0, measured = false, cacheKnown = true, turnsKnown = true;
  const control = (kind: RecordedControl['kind'], ok: boolean, step = '', id = '') => {
    const key = JSON.stringify([kind,step,id]);
    checks.set(key,{ kind, step: redactString(step), id: redactString(id), ok, failures: (checks.get(key)?.failures ?? 0) + (ok ? 0 : 1) });
  };
  for (const e of events ?? []) {
    switch (e.type) {
      case 'agent.request': requests++; break;
      case 'node.retrying': retries++; break;
      case 'agent.usage':
        measured = true;
        input += e.inputTokens;
        output += e.outputTokens;
        cached += e.cachedTokens ?? 0;
        if (e.turns === undefined) turnsKnown = false;
        else turns += e.turns;
        if (e.cachedTokens === undefined && e.inputTokens > 0) cacheKnown = false;
        break;
      case 'check.result': control('check', e.ok, pathKey(e.nodePath, e.nodeId), e.checkId); break;
      case 'verify.result': control('verify', e.met, pathKey(e.nodePath, e.nodeId)); break;
      case 'deliverable.done': control('deliverable', e.ok, pathKey(e.nodePath, e.nodeId)); break;
      case 'supervisor.verified':
        control('supervisor', e.met);
        human = !!e.forPerson?.trim();
        break;
      case 'supervisor.skipped': skipped += e.count; break;
    }
    if ((e.type === 'agent.request' || e.type === 'agent.session') && e.model) models.add(redactString(e.model));
  }
  const logged = !!events?.length;
  return {
    logged, models: [...models].sort(), requests: logged ? requests : null, retries: logged ? retries : null,
    turns: measured && turnsKnown ? turns : null,
    usage: measured ? { input, output, cached: cacheKnown ? cached : null } : null,
    controls: [...checks.values()], human, skipped,
  };
}

/** Proyección reducida para comparar sin enviar las dos transcripciones al renderer [R226.3]. */
export function compareRunSamples(a: RunSample, b: RunSample) {
  const before = report(a), after = report(b);
  return {
    before, after, flow: compare(snapshots(a), snapshots(b)), input: compare(entry(a), entry(b)),
    models: compare(before.models.length ? before.models : undefined, after.models.length ? after.models : undefined),
  };
}

export type RunComparison = ReturnType<typeof compareRunSamples>;
