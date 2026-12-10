import type { Id } from '../shared';
import type { Diagram, DiagramNode } from './model';

/** Diagrama que hay dentro de un nodo: el cuerpo de un bucle o la copia de un subdiagrama [R104.3]. */
export type InnerDiagram = (node: DiagramNode, path: readonly Id[]) => Diagram | undefined;

const sameLevel: InnerDiagram = (n) => n.loop?.body;

/** Lo de dentro de cada nodo con las copias de los subdiagramas de una ejecución [R104.1]. */
export function innerFrom(copies: readonly Diagram[]): InnerDiagram {
  const byId = new Map(copies.map((d) => [d.id, d]));
  return (n) => n.loop?.body ?? (n.subdiagram ? byId.get(n.subdiagram.templateId) : undefined);
}

/** Nivel al que lleva una ruta, entrando en bucles y subdiagramas en cualquier combinación; nada si no se conoce [R104.3]. */
export function levelAt(root: Diagram, path: readonly Id[], inner: InnerDiagram = sameLevel): Diagram | undefined {
  let level: Diagram | undefined = root;
  for (let i = 0; i < path.length && level; i++) {
    const node: DiagramNode | undefined = level.nodes.find((n) => n.id === path[i]);
    level = node && inner(node, path.slice(0, i));
  }
  return level;
}

/** Ids de los subdiagramas de un diagrama, también dentro de bucles. */
export function templateIds(d: Diagram, out: Set<Id> = new Set()): Set<Id> {
  for (const n of d.nodes) {
    if (n.kind === 'subdiagram' && n.subdiagram) out.add(n.subdiagram.templateId);
    if (n.kind === 'loop' && n.loop) templateIds(n.loop.body, out);
  }
  return out;
}
