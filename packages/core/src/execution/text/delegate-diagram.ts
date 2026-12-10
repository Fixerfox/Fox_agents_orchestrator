import type { Diagram, DiagramNode } from '../../diagrams';
import type { Id } from '../../shared';
import type { AgentProfile } from '../adapter';
import { pathKey } from '../replay';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, n: number) => {
  const t = oneLine(s);
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Tope del diagrama en texto: el nivel del paso va primero y entero. */
const DIAGRAM_CHARS = 24_000;

export interface DiagramTextArgs {
  root: Diagram;
  /** Paso por el que se pregunta. */
  path: readonly Id[];
  nodeId: Id;
  /** Diagrama de un subdiagrama, tal como lo usa la ejecución. */
  template(node: DiagramNode): Diagram | undefined;
  agent(node: DiagramNode): Promise<Pick<AgentProfile, 'name' | 'purpose'> | undefined>;
  /** Cómo va cada paso, por su ruta. */
  status: ReadonlyMap<string, string>;
}

interface Level {
  diagram: Diagram;
  path: Id[];
  title: string;
}

/** El diagrama de la ejecución para el Delegado: cada nivel, sus pasos, qué hace cada uno y a quién entrega [R106.4]. */
export async function diagramText(a: DiagramTextArgs): Promise<string> {
  const levels: Level[] = [];
  const walk = (diagram: Diagram, path: Id[], title: string) => {
    levels.push({ diagram, path, title });
    if (path.length >= 8) return;
    for (const n of diagram.nodes) {
      const inner = n.kind === 'loop' ? n.loop?.body : n.kind === 'subdiagram' ? a.template(n) : undefined;
      if (inner) walk(inner, [...path, n.id], `${title} › ${n.label?.trim() || n.id}`);
    }
  };
  walk(a.root, [], a.root.name);
  const own = a.path.join('/');
  levels.sort((x, y) => Number(y.path.join('/') === own) - Number(x.path.join('/') === own));
  const out: string[] = [];
  let size = 0;
  let omitted = 0;
  for (const l of levels) {
    const text = await levelText(a, l, l.path.join('/') === own);
    if (out.length > 0 && size + text.length > DIAGRAM_CHARS) {
      omitted++;
      continue;
    }
    size += text.length;
    out.push(text);
  }
  if (omitted > 0) out.push(`(${omitted} niveles más no caben aquí)`);
  return out.join('\n\n');
}

async function levelText(a: DiagramTextArgs, l: Level, own: boolean): Promise<string> {
  const label = (id: Id) => `«${l.diagram.nodes.find((n) => n.id === id)?.label?.trim() || id}»`;
  const lines = [`### ${l.title}${own ? ' (aquí está el paso)' : ''}`];
  for (const n of l.diagram.nodes) {
    const profile = n.kind === 'agent' && n.agentId ? await a.agent(n) : undefined;
    const to = l.diagram.edges.filter((e) => e.from === n.id).map((e) => label(e.to));
    const who = profile ? `, agente «${profile.name}»${profile.purpose ? ` (${clip(profile.purpose, 160)})` : ''}` : '';
    const state = a.status.get(pathKey(l.path, n.id)) ?? 'sin empezar';
    const mine = own && n.id === a.nodeId ? ' ← ESTE PASO' : '';
    lines.push(`- ${label(n.id)} [${n.kind}]${who} · ${state}${mine}${n.task?.trim() ? ` · tarea: ${clip(n.task, 240)}` : ''}${to.length > 0 ? ` → ${to.join(', ')}` : ''}`);
  }
  return lines.join('\n');
}
