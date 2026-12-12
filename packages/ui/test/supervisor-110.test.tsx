// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { RunEvent } from '@orquestador/core';
import { summarizeRun, supervisorAlerts } from '@orquestador/editor';
import { MetricsPanel } from '../src/runs/MetricsPanel';
import { SupervisorPanel } from '../src/runs/SupervisorTab';

let seq = 0;
const ev = (b: Record<string, unknown>) => ({ runId: 'r', seq: ++seq, ts: '2026-12-12T10:00:00.000Z', ...b }) as unknown as RunEvent;

describe('SPEC-110 · en la interfaz', () => {
  it('[R110.7] el aviso dice si se comprobó leyendo, con lo confirmado y lo que quedó sin verificar', () => {
    const events = [
      ev({ type: 'supervisor.started', review: true }),
      ev({ type: 'supervisor.alert', nodeId: 'a', rule: 'ai-review', severity: 'warning', detail: 'Falta smoke.sh', gravity: 'high', evidence: ['Falta smoke.sh — ci/deploy.yml:40', 'Sin verificar: otra cosa'], confirmed: true, unverified: 1 }),
      ev({ type: 'supervisor.alert', nodeId: 'b', rule: 'ai-review', severity: 'warning', detail: 'No hay tests', gravity: 'high', confirmed: false }),
    ];
    const alerts = supervisorAlerts(events, (id) => id);
    expect(alerts.map((a) => [a.confirmed, a.unverified])).toEqual([[true, 1], [false, undefined]]);
    render(<SupervisorPanel watch={summarizeRun(events, (id) => id).supervisor!} alerts={alerts} onPick={vi.fn()} />);
    expect(screen.getByText('Comprobado leyendo los archivos')).toBeTruthy();
    expect(screen.getByText('Sin confirmar')).toBeTruthy();
    expect(within(screen.getAllByRole('list', { name: 'Evidencia' })[0]!).getByText('Sin verificar: otra cosa')).toBeTruthy();
  });

  it('[R110.12] Rendimiento enseña los avisos de las revisiones, los confirmados y los falsos', () => {
    const events = [
      ev({ type: 'run.started', diagramId: 'd' }),
      ev({ type: 'node.started', nodeId: 'a' }),
      ev({ type: 'agent.request', nodeId: 'a', agentId: 'dev', attempt: 1, input: { text: '', files: [] } }),
      ev({ type: 'supervisor.alert', nodeId: 'a', rule: 'ai-review', severity: 'warning', detail: 'x', confirmed: true }),
      ev({ type: 'supervisor.alert', nodeId: 'a', rule: 'out-of-scope', severity: 'info', detail: 'y' }),
      ev({ type: 'node.finished', nodeId: 'a', status: 'succeeded' }),
    ];
    const marked = [...events, ev({ type: 'supervisor.feedback', alertSeq: events[4]!.seq, verdict: 'false-alarm' })];
    render(<MetricsPanel events={marked} label={(id) => id} runId="r" />);
    expect(screen.getByText('Avisos de las revisiones: 2 · confirmados leyendo los archivos: 1 · marcados como falsos: 1')).toBeTruthy();
  });
});
