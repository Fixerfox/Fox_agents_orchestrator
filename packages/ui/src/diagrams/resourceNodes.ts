import type { Edge as FlowEdge } from '@xyflow/react';
import type { Diagram, KnowledgeExtra } from '@orquestador/core';
import { isForcedOnStep, isRequired, knowledgeKey, type LiveView } from '@orquestador/editor';
import type { OrqFlowNode } from './OrqNode';
import type { ResFlowNode, ResNodeData } from './ResNode';

/** Callbacks de los conectores de un agente [R33.10]. */
export interface PortHandlers {
  onPort?: ((nodeId: string, port: 'know' | 'mcp') => void) | undefined;
  onRemove?: ((stepId: string, kind: ResNodeData['kind'], itemId: string) => void) | undefined;
  /** Marca o desmarca una ficha como obligatoria [R36.16]. */
  onToggleRequired?: ((stepId: string, kind: ResNodeData['kind'], itemId: string) => void) | undefined;
  /** Conocimiento del diagrama: lo que sea obligatorio allí lo es en todos los pasos [R36.19]. */
  diagramExtra?: KnowledgeExtra | undefined;
}

export type CanvasNode = OrqFlowNode | ResFlowNode;
const RES_W = 150;
const RES_GAP = 12;

/** Obligatoriedad y estado en vivo de una ficha [R36.16–R36.19]. */
function ficha(n: Diagram['nodes'][number], k: ResNodeData['kind'], id: string, more: { ports?: PortHandlers; live?: LiveView; key?: string }): Partial<ResNodeData> {
  const forced = isForcedOnStep(k);
  const own = forced || isRequired(n.extra, k, id);
  const byDiagram = !forced && isRequired(more.ports?.diagramExtra, k, id);
  const known = more.live?.knowledge?.[more.key ?? n.id]?.[knowledgeKey(k, id)];
  const status = more.live?.nodeStatus[more.key ?? n.id];
  const state = known ?? (status === 'succeeded' || status === 'failed' ? ('unused' as const) : undefined);
  return {
    ...(own || byDiagram ? { required: true } : {}),
    ...(byDiagram ? { byDiagram: true } : {}),
    ...(forced ? { plugged: true } : {}),
    ...(state ? { state } : {}),
    // Lo enchufado (skills y MCP) no se puede desmarcar [R36.22].
    ...(more.ports?.onToggleRequired && !forced ? { onToggleRequired: more.ports.onToggleRequired } : {}),
  };
}

/**
 * Lo añadido a un paso (SPEC-033) dibujado como fichas enchufadas: skills y contextos encima del agente y MCP debajo.
 * Son hijos del nodo en React Flow, así que se mueven con él; no se guardan como nodos del diagrama [R33.10].
 */
export function resourceNodes(n: Diagram['nodes'][number], names: Readonly<Record<string, string>> = {}, onRemove?: PortHandlers['onRemove'], more: { ports?: PortHandlers; live?: LiveView; key?: string } = {}): ResFlowNode[] {
  if (n.kind !== 'agent' || !n.extra) return [];
  const row = (kinds: ResNodeData['kind'][], y: number) => {
    const items = kinds.flatMap((k) => (n.extra?.[k] ?? []).map((id) => ({ k, id })));
    const width = items.length * RES_W + (items.length - 1) * RES_GAP;
    return items.map(({ k, id }, i): ResFlowNode => ({
      id: `res:${n.id}:${k}:${id}`,
      type: 'res',
      parentId: n.id,
      position: { x: 112 - width / 2 + i * (RES_W + RES_GAP), y },
      draggable: false,
      selectable: false,
      deletable: false,
      // React Flow desactiva el ratón en nodos que no se seleccionan ni arrastran: la × tiene que funcionar.
      style: { pointerEvents: 'all' },
      data: { kind: k, itemId: id, label: names[id] ?? id, stepId: n.id, ...(onRemove ? { onRemove } : {}), ...ficha(n, k, id, more) },
    }));
  };
  return [...row(['skillIds', 'contextIds'], -96), ...row(['mcpIds'], 168)];
}

/** Conexiones discontinuas de cada ficha a su conector [R33.10]. */
export function resourceEdges(nodes: readonly CanvasNode[]): FlowEdge[] {
  return nodes
    .filter((n): n is ResFlowNode => n.type === 'res')
    .map((n) => ({
      id: `res-edge:${n.id}`,
      source: n.id,
      target: n.data.stepId,
      targetHandle: n.data.kind === 'mcpIds' ? 'mcp' : 'know',
      className: `${n.data.kind === 'mcpIds' ? 'orq-res-edge is-mcp' : 'orq-res-edge'}${n.data.required ? ' is-required' : ''}`,
      selectable: false,
      deletable: false,
      focusable: false,
    }));
}
