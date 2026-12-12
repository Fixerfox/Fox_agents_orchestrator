import type { Diagram } from '../../diagrams';
import { clipOutline, type Id, type Payload } from '../../shared';
import type { FileChange } from '../adapter';
import type { EvidenceSource } from '../checks-port';
import type { RunEvent } from '../events';

/** Tope total del diff que recibe el paso siguiente [R109.10]. */
export const UPSTREAM_DIFF_CHARS = 8_000;
/** Archivos que se listan como mucho; del resto se dice cuántos son. */
export const UPSTREAM_FILES_MAX = 60;

export const UPSTREAM_TITLE = '## Cambios de los pasos anteriores';

/** Nodos de los que recibe el paso: los anteriores directos, saltando enrutadores, transformaciones y revisiones [R109.10]. */
export function feedingNodes(diagram: Diagram, nodeId: Id): Set<Id> {
  const kinds = new Map(diagram.nodes.map((n) => [n.id, n.kind]));
  const out = new Set<Id>();
  const seen = new Set<Id>([nodeId]);
  const queue = diagram.edges.filter((e) => e.to === nodeId).map((e) => e.from);
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = kinds.get(id);
    if (kind === 'agent' || kind === 'subdiagram' || kind === 'loop') out.add(id);
    else if (kind === 'router' || kind === 'transform' || kind === 'review') queue.push(...diagram.edges.filter((e) => e.to === id).map((e) => e.from));
  }
  return out;
}

interface Touched {
  path: string;
  change?: FileChange;
  via?: string;
  uncertain?: boolean;
}

/** Lo que tocaron esos nodos en este nivel, o dentro de ellos si son subdiagramas o bucles; el último cambio manda. */
export function upstreamFiles(events: readonly RunEvent[], from: ReadonlySet<Id>, path: readonly Id[]): Touched[] {
  const level = path.join('/');
  const files = new Map<string, Touched>();
  for (const e of events) {
    if (e.type !== 'file.produced') continue;
    const p = (e.nodePath ?? []).join('/');
    const own = p === level && from.has(e.nodeId);
    const inside = [...from].some((id) => p === (level ? `${level}/${id}` : id) || p.startsWith(level ? `${level}/${id}/` : `${id}/`));
    if (!own && !inside) continue;
    const prev = files.get(e.path);
    files.set(e.path, {
      path: e.path,
      ...(prev?.change === 'created' || e.change === 'created' ? { change: 'created' as const } : e.change ? { change: e.change } : {}),
      ...(e.via ? { via: e.via } : {}),
      ...(e.uncertain && (!prev || prev.uncertain) ? { uncertain: true } : {}),
    });
  }
  return [...files.values()];
}

const changeLabel = (f: Touched) => (f.change === 'created' ? 'creado' : f.change === 'modified' ? 'modificado' : 'cambiado');

/**
 * El bloque «Cambios de los pasos anteriores»: qué archivos tocaron, con sus líneas, y un diff recortado. Así el paso
 * no vuelve a explorar la carpeta para saber qué ha cambiado [R109.10].
 */
export async function upstreamChanges(o: { events: readonly RunEvent[]; diagram: Diagram; nodeId: Id; path: readonly Id[]; runId: string; evidence?: EvidenceSource; dir?: string }): Promise<string | undefined> {
  const files = upstreamFiles(o.events, feedingNodes(o.diagram, o.nodeId), o.path);
  if (files.length === 0) return undefined;
  const sure = files.filter((f) => !f.uncertain);
  const unsure = files.filter((f) => f.uncertain);
  let diff = '';
  let lines = new Map<string, { added: number; removed: number }>();
  if (o.evidence && sure.length > 0) {
    try {
      const d = await o.evidence.diff({ runId: o.runId, files: sure.map((f) => ({ path: f.path, ...(f.change ? { change: f.change } : {}), ...(f.via ? { via: f.via } : {}) })), priority: [], maxChars: UPSTREAM_DIFF_CHARS, ...(o.dir ? { dir: o.dir } : {}) });
      diff = clipOutline(d.diff, UPSTREAM_DIFF_CHARS);
      lines = new Map(d.lines.map((l) => [l.path, { added: l.added, removed: l.removed }]));
    } catch {
      diff = '';
    }
  }
  const row = (f: Touched) => {
    const l = lines.get(f.path);
    return `- ${f.path} (${changeLabel(f)}${l ? `, +${l.added} −${l.removed}` : ''})`;
  };
  const listed = sure.slice(0, UPSTREAM_FILES_MAX).map(row);
  if (sure.length > UPSTREAM_FILES_MAX) listed.push(`- … y ${sure.length - UPSTREAM_FILES_MAX} archivos más`);
  const parts = [UPSTREAM_TITLE, 'Esto es lo que cambiaron los pasos de los que recibes. No hace falta que vuelvas a explorar la carpeta para saberlo.'];
  if (listed.length > 0) parts.push(listed.join('\n'));
  // Lo que cambió mientras otro paso trabajaba a la vez: puede no ser de ellos [R107.6].
  if (unsure.length > 0) parts.push(`Autor sin confirmar (cambió mientras otro paso trabajaba a la vez):\n${unsure.map((f) => `- ${f.path}`).join('\n')}`);
  if (diff.trim()) parts.push(`\`\`\`diff\n${diff.trimEnd()}\n\`\`\``);
  return parts.join('\n\n');
}

/** La entrada con el bloque de cambios al final. */
export const withUpstreamChanges = (input: Payload, block: string | undefined): Payload => (block ? { ...input, text: input.text ? `${input.text}\n\n${block}` : block } : input);
