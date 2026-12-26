import { useState } from 'react';
import { ControlButton, Controls, MiniMap, useStore, type Node, type ReactFlowState } from '@xyflow/react';
import { Map as MapIcon } from 'lucide-react';
import type { Diagram } from '@orquestador/core';
import { t, type LiveView } from '@orquestador/editor';
import { FIT_VIEW, offscreen } from './canvasView';
import './canvas-orientation.css';

/** Un selector booleano evita repintar el lienzo durante cada desplazamiento. */
export function hasHiddenSteps({ width, height, transform: [x, y, zoom], nodeLookup }: Pick<ReactFlowState, 'width' | 'height' | 'transform' | 'nodeLookup'>) {
  if (!width || !height) return false;
  for (const n of nodeLookup.values()) {
    if (n.type !== 'orq' || n.hidden || !n.measured.width || !n.measured.height) continue;
    const rect = { ...n.internals.positionAbsolute, width: n.measured.width, height: n.measured.height };
    if (offscreen(rect, { x, y, zoom }, { width, height }, 0)) return true;
  }
  return false;
}

export function stepColor(n: Node): string {
  if (n.type === 'branch') return 'transparent';
  if (n.data.asking || n.data.runStatus === 'waiting_input') return 'var(--accent)';
  if (n.data.runStatus === 'failed') return 'var(--neg)';
  if (n.data.runStatus === 'running') return 'var(--req)';
  return n.type === 'orq' ? 'var(--muted)' : 'var(--wire)';
}

export function CanvasControls() {
  const [shown, show] = useState(false);
  const overflow = useStore(hasHiddenSteps);
  const small = useStore(s => s.width < 520 || s.height < 330);
  const label = t(shown ? 'canvas.overview.off' : 'canvas.overview.on');
  return <>
    <Controls showInteractive={false} fitViewOptions={FIT_VIEW} aria-label={t('canvas.controls')}>
      {(overflow || shown) && <ControlButton type="button" onClick={() => show(!shown)} aria-pressed={shown} aria-label={label} title={label}>
        <MapIcon size={15} aria-hidden="true"/>
      </ControlButton>}
    </Controls>
    {shown && <MiniMap
      position="top-right" pannable zoomable ariaLabel={t('canvas.overview')}
      style={small ? { width: 120, height: 75 } : { width: 180, height: 112 }}
      bgColor="var(--card)" nodeColor={stepColor}
      nodeStrokeColor={n => n.selected ? 'var(--text)' : 'transparent'} nodeStrokeWidth={4}
      maskColor="color-mix(in srgb, var(--raised) 45%, transparent)" maskStrokeColor="var(--accent)" maskStrokeWidth={2}
    />}
  </>;
}

/** Sigue solo aristas recorridas en este nivel. Un paso se visita una sola vez, incluso en los retornos de revisión. */
export function activeRoute(level: Diagram, path: readonly string[], live?: LiveView) {
  const route = new Set<string>();
  if (!live || live.status !== 'running') return route;
  const prefix = path.length ? path.join('/') + '/' : '';
  const inputs = new Map<string, Diagram['edges']>();
  for (const e of level.edges) {
    if (!live.edges.has(prefix + e.id)) continue;
    if (!inputs.has(e.to)) inputs.set(e.to, []);
    inputs.get(e.to)!.push(e);
  }
  const queue = level.nodes.filter(n => ['running', 'waiting_input'].includes(live.nodeStatus[prefix + n.id] ?? '')).map(n => n.id);
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of inputs.get(id) ?? []) {
      route.add(e.id);
      queue.push(e.from);
    }
  }
  return route;
}
