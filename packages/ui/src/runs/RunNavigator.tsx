import { useMemo, useState } from 'react';
import { Undo2, LocateFixed } from 'lucide-react';
import { useReactFlow, type Viewport } from '@xyflow/react';
import { levelAt, pathKey, type Diagram, type InnerDiagram } from '@orquestador/core';
import { t, type LiveView } from '@orquestador/editor';
import './run-navigator.css';

type Target = { key: string; id: string; path: string[]; reason: string };
export type RunBookmark = { viewport: Viewport; path: readonly string[]; ids: string[]; picked: string | undefined };

/** Un destino por paso y ruta. No ofrecer saltos inexistentes si falta el diagrama archivado. */
export function runTargets(live: LiveView, diagram: Diagram, inner?: InnerDiagram): Target[] {
  const targets = new Map<string, Target>();
  const add = (key: string, reason: string) => {
    if (targets.has(key)) return;
    const path = key.split('/');
    const id = path.pop()!;
    if (levelAt(diagram, path, inner)?.nodes.some(node => node.id === id)) targets.set(key, { key, path, id, reason });
  };
  for (const q of live.pending) add(pathKey(q.nodePath, q.nodeId), t('canvas.tour.question'));
  for (const [key, state] of Object.entries(live.nodeStatus)) if (state === 'waiting_input') add(key, t('canvas.tour.question'));
  for (const [key, state] of Object.entries(live.nodeStatus)) if (state === 'failed') add(key, t('canvas.tour.failed'));
  return [...targets.values()];
}

interface Props {
  live: LiveView;
  diagram: Diagram;
  inner: InnerDiagram | undefined;
  path: readonly string[];
  picked: string | undefined;
  label: (key: string) => string;
  onJump: (target: Target) => void;
  onRestore: (saved: RunBookmark) => void;
}

/** El recorrido se inicia al pulsar el botón, nunca por la llegada de un evento [R229.3][R229.4]. */
export function RunNavigator({ live, diagram, inner, path, picked, label, onJump, onRestore }: Props) {
  const flow = useReactFlow();
  const targets = useMemo(() => runTargets(live, diagram, inner), [live, diagram, inner]);
  const [tour, setTour] = useState<{ origin: RunBookmark; last: string }>();
  if (!targets.length && !tour) return null;
  const index = (targets.findIndex(t => t.key === tour?.last) + 1) % (targets.length || 1);
  const next = targets[index];
  const jump = (target: Target) => {
    const origin = tour?.origin ?? {
      viewport: flow.getViewport(), path: [...path], picked,
      ids: flow.getNodes().filter(n => n.selected).map(n => n.id),
    };
    setTour({ origin, last: target.key });
    onJump(target);
  };
  return <div className="orq-run-navigator" role="group" aria-label={t('canvas.tour')}>
    {next ? <button type="button" className="orq-btn orq-btn--small" title={next.key} onClick={() => jump(next)}>
      <LocateFixed size={14} aria-hidden="true"/>
      <span>{next.reason} · {label(next.key)}{next.path.length ? ' · ' + next.path.join('/') : ''}</span>
      <small>{index + 1} / {targets.length}</small>
    </button> : <span className="orq-hint">{t('canvas.tour.clear')}</span>}
    {tour && <button type="button" className="orq-btn orq-btn--small" onClick={() => { onRestore(tour.origin); setTour(undefined); }}>
      <Undo2 size={14} aria-hidden="true"/>{t('canvas.tour.back')}
    </button>}
  </div>;
}
