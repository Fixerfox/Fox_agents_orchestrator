// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Diagram, DiagramNode, RunEvent } from '@orquestador/core';
import { deriveLive, type RunSummary } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { RunsScreen } from '../src/runs/RunsScreen';
import type { RunsIndex } from '../src/runs/useRunsIndex';

const T0 = Date.parse('2026-12-10T10:00:00.000Z');
const agent = (id: string, label: string, x: number): DiagramNode => ({ id, kind: 'agent', agentId: 'ag', label, position: { x, y: 0 } });
const flow = (id: string, name: string, nodes: DiagramNode[]): Diagram => ({ id, name, schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry', label: 'Entrada', position: { x: 0, y: 0 } }, ...nodes, { id: 'output', kind: 'output', label: 'Salida', position: { x: 900, y: 0 } }], edges: [] });
const sub = (id: string, label: string, templateId: string, x: number): DiagramNode => ({ id, kind: 'subdiagram', label, subdiagram: { templateId, version: 'latest' }, position: { x, y: 0 } });

// Los dos departamentos tienen un `agent-1`: todo va por la ruta completa.
const DISENO = flow('diseno', 'Diseño', [agent('agent-1', 'Economía', 200), agent('agent-2', 'Niveles', 400), agent('agent-3', 'Textos', 600), agent('agent-4', 'Mapas', 700)]);
const ARTE = flow('arte', 'Arte', [agent('agent-1', 'Bocetos', 200)]);
const MAIN = flow('main', 'Juego', [sub('d1', 'Dept. Diseño', 'diseno', 200), sub('d2', 'Dept. Arte', 'arte', 500)]);

let seq = 0;
const ev = (s: number, path: string, body: Record<string, unknown>) => ({ runId: 'r1', seq: ++seq, ts: new Date(T0 + s * 1000).toISOString(), ...(path ? { nodePath: path.split('/') } : {}), ...body }) as unknown as RunEvent;
const start = (s: number, path: string, nodeId: string) => ev(s, path, { type: 'node.started', nodeId });
const end = (s: number, path: string, nodeId: string, status = 'succeeded') => ev(s, path, { type: 'node.finished', nodeId, status });
const RUNNING: RunEvent[] = [
  ev(0, '', { type: 'run.started', diagramId: 'main' }),
  start(1, '', 'd1'),
  start(1, '', 'd2'),
  start(2, 'd1', 'agent-1'),
  ev(2, 'd1', { type: 'agent.request', nodeId: 'agent-1', agentId: 'ag', attempt: 1, input: { text: 'x' } }),
  end(4, 'd1', 'agent-1'),
  start(4, 'd1', 'agent-2'),
  ev(5, 'd1', { type: 'tool.called', nodeId: 'agent-2', tool: 'Edit', input: {} }),
  start(4, 'd1', 'agent-3'),
  start(4, 'd1', 'agent-4'),
  start(2, 'd2', 'agent-1'),
  ev(6, 'd2', { type: 'agent.question', nodeId: 'agent-1', questionId: 'q1', text: '¿Pixel art?' }),
];
const FINISHED: RunEvent[] = [...RUNNING.slice(0, -1), end(8, 'd2', 'agent-1', 'failed'), end(9, '', 'd2', 'failed'), ev(9, '', { type: 'run.finished', status: 'failed', reason: 'no pudo' })];

function mount(events: RunEvent[], opts: { copies?: Diagram[]; status?: RunSummary['status'] } = {}) {
  const status = opts.status ?? 'running';
  const summary: RunSummary = { runId: 'r1', diagramId: 'main', diagramName: 'Juego', status, startedAt: new Date(T0).toISOString(), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, eventCount: events.length, order: 'Haz un juego' };
  // El proyecto tiene otra versión de «Diseño»: la ejecución enseña la suya.
  const api = createMemoryApi([MAIN, { ...DISENO, nodes: [] }], { pastRuns: [{ summary, events, diagram: MAIN, copies: opts.copies ?? [DISENO, ARTE] }] });
  const index: RunsIndex = { runs: [summary], diagramNames: { main: 'Juego' }, pending: [], queue: [], loaded: true, refresh: vi.fn() };
  const onAnswerMain = vi.fn();
  const onControlMain = vi.fn();
  const props = { api, index, nav: { section: 'live' as const, runId: 'r1' }, onNav: vi.fn(), subOpen: true, onToggleSub: vi.fn(), onControlMain, onAnswerMain, agentNames: { ag: 'Dibujante' }, onExport: vi.fn(), now: () => T0 + 60_000 };
  const main = (evs: RunEvent[]) => ({ runId: 'r1', version: evs.length, events: evs, live: deriveLive(evs) });
  const view = render(<RunsScreen {...props} main={main(events)} />);
  return { api, onControlMain, update: (evs: RunEvent[]) => view.rerender(<RunsScreen {...props} main={main(evs)} />) };
}
const dept = (name: string) => screen.findByRole('group', { name: new RegExp(`^Subdiagrama «${name}»`) });
const ready = async (name: string) => {
  const node = await dept(name);
  await within(node).findByRole('button', { name: 'Ver por dentro' });
  return dept(name);
};
const trail = () => within(screen.getByRole('navigation', { name: 'Ruta de navegación' }));

describe('SPEC-104 · ver por dentro un subdiagrama', () => {
  it('[R104.5][R104.14] el nodo dice «1 de 4», dos pasos activos y cuántos más, también en su nombre accesible', async () => {
    mount(RUNNING);
    const node = await dept('Dept. Diseño');
    expect(await within(node).findByText('1 de 4')).toBeTruthy();
    expect(within(node).getByText('Niveles')).toBeTruthy();
    expect(within(node).getByText('Textos')).toBeTruthy();
    expect(within(node).queryByText('Mapas')).toBeNull();
    expect(within(node).getByText('+1 más trabajando')).toBeTruthy();
    expect(node.getAttribute('aria-label')).toMatch(/1 de 4 pasos hechos, Niveles: ejecutando/i);
  });

  it('[R104.6] una pregunta de dentro sube al nodo y pulsarla lleva al paso', async () => {
    mount(RUNNING);
    const node = await dept('Dept. Arte');
    await userEvent.click(await within(node).findByRole('button', { name: 'Te pregunta' }));
    expect(trail().getByText('Dept. Arte').getAttribute('aria-current')).toBe('page');
    expect(await screen.findByRole('complementary', { name: 'Bocetos' })).toBeTruthy();
  });

  it('[R104.7][R104.8][R104.14] se entra con doble clic o con Intro, se vuelve con Escape o por las migas', async () => {
    mount(RUNNING);
    fireEvent.doubleClick(await ready('Dept. Diseño'));
    expect(await screen.findByRole('group', { name: /^Agente «Economía».*correcto/i })).toBeTruthy();
    expect(screen.getByText('Dentro de «Dept. Diseño»').getAttribute('role')).toBe('status');
    expect(trail().getByText('Dept. Diseño')).toBe(document.activeElement);
    expect(trail().getAllByText(/ejecutando|en curso|en marcha/i).length).toBeGreaterThan(0);
    await userEvent.keyboard('{Escape}');
    const node = await dept('Dept. Diseño');
    expect(screen.queryByRole('navigation', { name: 'Ruta de navegación' })).toBeNull();
    fireEvent.keyDown(node, { key: 'Enter' });
    expect(await screen.findByRole('group', { name: /^Agente «Niveles»/ })).toBeTruthy();
    await userEvent.click(trail().getByRole('button', { name: 'Juego' }));
    expect(await dept('Dept. Arte')).toBeTruthy();
  });

  it('[R104.9][R104.10] los eventos nunca cambian de nivel: avisa y ofrece ir; los controles siguen igual', async () => {
    const { update, onControlMain } = mount(RUNNING.slice(0, -1));
    const node = await dept('Dept. Diseño');
    await userEvent.click(await within(node).findByRole('button', { name: 'Ver por dentro' }));
    await screen.findByRole('group', { name: /^Agente «Economía»/ });
    update(RUNNING);
    expect(await screen.findByText(/«Bocetos» te pregunta en otro nivel/)).toBeTruthy();
    expect(screen.getByRole('group', { name: /^Agente «Economía»/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(onControlMain).toHaveBeenCalledWith('pause');
    await userEvent.click(screen.getByRole('button', { name: 'Ir al paso' }));
    expect(await screen.findByRole('group', { name: /^Agente «Bocetos»/ })).toBeTruthy();
  });

  it('[R104.3][R104.11] «Ahora mismo» lista los activos con su ruta y lleva a su nivel', async () => {
    mount(RUNNING);
    const list = (await screen.findByText('Ahora mismo')).closest('details')!;
    await userEvent.click(within(list).getByText('Ahora mismo'));
    expect(within(list).getByText('4 pasos trabajando')).toBeTruthy();
    const row = await within(list).findByRole('button', { name: /Dept\. Diseño ›.*Niveles/ });
    expect(row.textContent).toContain('Edit');
    expect(row.textContent).toContain('56 s');
    await userEvent.click(row);
    expect(await screen.findByRole('complementary', { name: 'Niveles' })).toBeTruthy();
    expect(trail().getByText('Dept. Diseño')).toBeTruthy();
  });

  it('[R104.12] el cronograma agrupa por subdiagrama y, plegado, dice su avance y su coste', async () => {
    mount(FINISHED, { status: 'failed' });
    await userEvent.click(await screen.findByRole('button', { name: 'Ver resumen' }, { timeout: 4000 }));
    const box = within(await screen.findByRole('dialog', { name: /^Resultado de «/ }));
    await userEvent.click(box.getByRole('tab', { name: 'Cronograma' }));
    expect(await box.findByRole('button', { name: /^Niveles:/ })).toBeTruthy();
    await userEvent.click(box.getByRole('button', { name: 'Plegar «Dept. Diseño»' }));
    expect(box.queryByRole('button', { name: /^Niveles:/ })).toBeNull();
    expect(box.getByRole('button', { name: /^Bocetos:/ })).toBeTruthy();
    expect(box.getByRole('button', { name: /^Dept\. Diseño:/ }).textContent).toMatch(/1 de 4 · .* · 0,000 \$/);
    expect(box.getByRole('button', { name: 'Desplegar «Dept. Diseño»' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('[R104.13] terminada se ve como era al ejecutarse, aunque el diagrama haya cambiado', async () => {
    mount(FINISHED, { status: 'failed' });
    fireEvent.doubleClick(await ready('Dept. Diseño'));
    expect(await screen.findByRole('group', { name: /^Agente «Mapas»/ })).toBeTruthy();
    expect(screen.queryByText('Ahora mismo')).toBeNull();
  });

  it('[R104.13] de una ejecución sin copias se ven sus pasos y por qué no hay diagrama', async () => {
    mount(FINISHED, { status: 'failed', copies: [] });
    const node = await dept('Dept. Diseño');
    await userEvent.click(await within(node).findByRole('button', { name: 'Ver por dentro' }));
    expect(await screen.findByText(/no guardó la copia de este subdiagrama/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('group', { name: /^Agente «Dibujante»/ })).toBeTruthy());
  });
});
