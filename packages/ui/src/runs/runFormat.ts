import { History, MessageCircleQuestion, Radio } from 'lucide-react';
import type { RunsNav, RunsSection } from './runsTypes';
import { levelAt, type Diagram, type InnerDiagram } from '@orquestador/core';
import { t, type MessageKey, type HistoryRow } from '@orquestador/editor';

export const statusLabel = (status: string, paused = false) =>
  paused && status === 'running' ? t('run.status.paused') : t(`run.status.${status}` as MessageKey);

export const money = (usd: number) => `${usd.toFixed(3).replace('.', ',')} $`;

export const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export const diagramLabel = (row: Pick<HistoryRow, 'diagramName'> | undefined) => row?.diagramName ?? t('runs.deleted');

/** Nombre visible de un nodo de una ejecución: entra por su ruta en los bucles y, con `inner`, en los subdiagramas [R104.3]. */
export function nodeLabel(diagram: Diagram | undefined, nodeId: string, nodePath: readonly string[] = [], inner?: InnerDiagram): string {
  return (diagram && levelAt(diagram, nodePath, inner)?.nodes.find((n) => n.id === nodeId)?.label) ?? nodeId;
}

export const SECTIONS: { id: RunsSection; label: MessageKey; icon: typeof Radio }[] = [
  { id: 'live', label: 'runs.sec.live', icon: Radio },
  { id: 'inbox', label: 'runs.sec.inbox', icon: MessageCircleQuestion },
  { id: 'history', label: 'runs.sec.history', icon: History },
];

/** Sección a la que pertenece lo que se ve: una ejecución terminada ya no está «En directo» [R63.26]. */
export function crumbSection(nav: RunsNav, row: { status: string } | undefined): RunsNav['section'] {
  return nav.runId && nav.section === 'live' && row && row.status !== 'running' ? 'history' : nav.section;
}
