import type { Diagram, DiagramNode } from '../../diagrams';
import type { Id } from '../../shared';
import type { AgentProfile } from '../adapter';
import type { RunEvent } from '../events';
import { pathKey } from '../replay';
import { diagramText } from '../text/delegate-diagram';
import type { ObserverSignal } from './signals';
import type { Finding, ObservationDoc, ObserveOptions, ObserverRequest } from './types';

const OUTPUT_CHARS = 6000;
const TASK_CHARS = 3000;
const INVOLVED_MAX = 12;
const SIGNALS_MAX = 80;

export interface ObserverRequestArgs {
  observe: ObserveOptions;
  final: boolean;
  events: readonly RunEvent[];
  signals: readonly ObserverSignal[];
  root: Diagram;
  template(node: DiagramNode): Diagram | undefined;
  agent(agentId: Id): Promise<Pick<AgentProfile, 'name' | 'purpose'> | undefined>;
  labelOf(nodeId: Id, path: readonly Id[]): string;
  doc: ObservationDoc;
  others: readonly { doc: ObservationDoc; file: string }[];
  runDir: string;
  question?: { text: string; options: string[]; nodeId: Id; path: Id[] };
}

interface StepInfo {
  nodeId: Id;
  path: Id[];
  state: string;
  started: number;
  ended?: number;
  passes: number;
  retries: number;
  files: number;
  agentId?: Id;
  task?: string;
  output?: { text: string; files: string[]; seq: number };
}

const STATES: Partial<Record<string, string>> = { succeeded: 'terminado', failed: 'falló', skipped: 'saltado' };

/** Los pasos de la ejecución hasta ahora, sacados de sus eventos. */
function stepsOf(events: readonly RunEvent[]): Map<string, StepInfo> {
  const steps = new Map<string, StepInfo>();
  for (const e of events) {
    if (!('nodeId' in e) || e.nodeId === undefined) continue;
    const key = pathKey(e.nodePath, e.nodeId);
    const s = steps.get(key);
    if (e.type === 'node.started') {
      steps.set(key, { ...(s ?? { retries: 0, files: 0 }), nodeId: e.nodeId, path: [...(e.nodePath ?? [])], state: 'en marcha', started: Date.parse(e.ts), passes: (s?.passes ?? 0) + 1 });
      continue;
    }
    if (!s) continue;
    if (e.type === 'node.retrying') s.retries++;
    if (e.type === 'file.produced') s.files++;
    if (e.type === 'agent.request' && !e.kind) {
      s.agentId = e.agentId;
      if (e.task) s.task = e.task;
    }
    if (e.type === 'node.finished') {
      s.ended = Date.parse(e.ts);
      s.state = STATES[e.status] ?? 'cancelado';
      if (e.output) s.output = { text: e.output.text, files: e.output.files, seq: e.seq };
    }
  }
  return steps;
}

const findingLine = (f: Finding) => `- ${f.id} [${f.type}/${f.severity}${f.confirmed ? '' : ', sin confirmar'}, ${f.state}] ${f.title}: ${f.what.slice(0, 400)}`;

function findingsText(doc: ObservationDoc, others: ObserverRequestArgs['others']): string {
  const mine = doc.findings.filter((f) => f.state !== 'dismissed').map(findingLine);
  const open = others.filter((o) => o.doc.diagramId === doc.diagramId).slice(0, 5).flatMap((o) => o.doc.findings.filter((f) => f.state === 'pending').map((f) => `- [${f.type}/${f.severity}] ${f.title}`));
  const dismissed = [...doc.findings, ...others.flatMap((o) => o.doc.findings)].filter((f) => f.state === 'dismissed').map((f) => `- [${f.type}] ${f.title}${f.note ? ` (la persona dice: ${f.note.slice(0, 200)})` : ''}`);
  const list = (title: string, lines: string[]) => (lines.length > 0 ? [`${title}\n${[...new Set(lines)].slice(0, 40).join('\n')}`] : []);
  return [
    `Tus hallazgos de esta ejecución:\n${mine.join('\n') || '(ninguno)'}`,
    ...list('Abiertos en otras ejecuciones de este diagrama; si vuelven a pasar, usa el mismo título:', open),
    ...list('Descartados por la persona; no los propongas otra vez:', dismissed),
  ].join('\n\n');
}

/** Todo lo que recibe el Observador en una consulta; lo recortado se marca y dice dónde leerlo entero [R105.7]. */
export async function observerRequest(a: ObserverRequestArgs): Promise<ObserverRequest> {
  const steps = stepsOf(a.events);
  const log = `${a.runDir}/events.jsonl`;
  const entryId = a.root.nodes.find((n) => n.kind === 'entry')?.id;
  const entry = a.events.find((e): e is Extract<RunEvent, { type: 'node.started' }> => e.type === 'node.started' && e.nodeId === entryId && !e.nodePath?.length);
  const correction = a.events.find((e): e is Extract<RunEvent, { type: 'correction.applied' }> => e.type === 'correction.applied')?.text;
  const clip = (s: string, max: number, seq: number) => (s.length > max ? `${s.slice(0, max)}\n[RECORTADO: faltan ${s.length - max} caracteres; está entero en ${log}, en la línea con "seq":${seq}]` : s);
  const name = (nodeId: Id, path: readonly Id[]) => `${pathKey(path, nodeId)} «${a.labelOf(nodeId, path)}»`;

  const stepLines = [...steps.values()].map((s) => {
    const took = s.ended !== undefined ? ` · ${Math.round((s.ended - s.started) / 1000)} s` : '';
    const extra = [s.agentId ? `agente ${s.agentId}` : '', s.passes > 1 ? `${s.passes} pasadas` : '', s.retries > 0 ? `${s.retries} reintentos` : '', s.files > 0 ? `${s.files} archivos` : ''].filter(Boolean);
    return `- ${name(s.nodeId, s.path)} · ${s.state}${took}${extra.length > 0 ? ` · ${extra.join(', ')}` : ''}`;
  });

  const signals = a.signals.slice(-SIGNALS_MAX).map((s) => `- [${s.kind}${s.grave ? ', grave' : ''}] ${s.nodeId !== undefined ? `${name(s.nodeId, s.path ?? [])}: ` : ''}${s.text} (evento ${s.seqs.join(', ')})`);
  if (a.signals.length > SIGNALS_MAX) signals.unshift(`(RECORTADO: hay ${a.signals.length - SIGNALS_MAX} señales anteriores; sus eventos están en ${log})`);

  const ofSignals = [...a.signals].reverse().flatMap((s) => (s.nodeId !== undefined ? [pathKey(s.path, s.nodeId)] : []));
  const keys = [...new Set([...(a.question ? [pathKey(a.question.path, a.question.nodeId)] : []), ...ofSignals])].filter((k) => steps.get(k)?.agentId);
  const involved = await Promise.all(
    keys.slice(0, INVOLVED_MAX).map(async (k) => {
      const s = steps.get(k)!;
      const profile = await a.agent(s.agentId!).catch(() => undefined);
      const given = s.output ? `Entregó (evento ${s.output.seq}):\n${clip(s.output.text, OUTPUT_CHARS, s.output.seq)}${s.output.files.length > 0 ? `\nArchivos: ${s.output.files.slice(0, 60).join(', ')}` : ''}` : 'Todavía no ha entregado nada.';
      return [
        `### ${name(s.nodeId, s.path)}`,
        ...(profile ? [`Agente «${profile.name}»${profile.purpose ? `: ${profile.purpose.slice(0, 1500)}` : ''}`] : []),
        ...(s.task ? [`Tarea: ${s.task.slice(0, TASK_CHARS)}${s.task.length > TASK_CHARS ? `\n[RECORTADO: faltan ${s.task.length - TASK_CHARS} caracteres; está en ${log}]` : ''}`] : []),
        given,
      ].join('\n');
    }),
  );
  if (keys.length > INVOLVED_MAX) involved.push(`(RECORTADO: hay ${keys.length - INVOLVED_MAX} pasos más con señales; lo suyo está en ${log})`);

  return {
    ...a.observe,
    final: a.final,
    order: clip(entry?.input?.text ?? '', 8000, entry?.seq ?? 1),
    ...(correction ? { correction: correction.slice(0, 4000) } : {}),
    diagram: await diagramText({
      root: a.root,
      // Sin pregunta no hay un paso que señalar: ninguna ruta coincide con esta.
      path: a.question?.path ?? ['-'],
      nodeId: a.question?.nodeId ?? '',
      status: new Map([...steps].map(([k, s]) => [k, s.state])),
      template: (n) => a.template(n),
      agent: async (n) => (n.agentId ? a.agent(n.agentId).catch(() => undefined) : undefined),
    }),
    steps: stepLines.join('\n'),
    signals: signals.join('\n') || '(ninguna)',
    involved: involved.join('\n\n'),
    findings: findingsText(a.doc, a.others),
    ...(a.question ? { question: { text: a.question.text, options: a.question.options, step: name(a.question.nodeId, a.question.path) } } : {}),
    runDir: a.runDir,
  };
}
