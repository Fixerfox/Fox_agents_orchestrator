// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Diagram, RunEvent } from '@orquestador/core';
import { deriveLive, type RunSummary } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { RunsScreen } from '../src/runs/RunsScreen';
import type { RunsIndex } from '../src/runs/useRunsIndex';

const T0 = Date.parse('2026-12-10T10:00:00.000Z');
const FLOW: Diagram = { id: 'd', name: 'Juego', schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'ag', label: 'Documento' }, { id: 'output', kind: 'output' }], edges: [{ id: 'e0', from: 'entry', to: 'a' }, { id: 'e1', from: 'a', to: 'output' }] };
let seq = 0;
const ev = (body: Record<string, unknown>) => ({ runId: 'r1', seq: ++seq, ts: new Date(T0 + seq * 1000).toISOString(), ...body }) as unknown as RunEvent;
const OPTIONS = ['Repetir el paso', 'Seguir igualmente', 'Parar la ejecución'];
const START = [ev({ type: 'run.started', diagramId: 'd' }), ev({ type: 'node.started', nodeId: 'a' }), ev({ type: 'agent.question', nodeId: 'a', questionId: 'q-1', text: 'Falta la música', options: OPTIONS, kind: 'unfinished' })];
const DECIDING = [...START, ev({ type: 'delegate.started', nodeId: 'a', questionId: 'q-1' })];
const BACK = [...DECIDING, ev({ type: 'delegate.returned', nodeId: 'a', questionId: 'q-1', outcome: 'person', reason: 'Es contenido sensible', evidence: ['legal.md:3'] })];
const DECIDED = [...DECIDING, ev({ type: 'agent.answer', nodeId: 'a', questionId: 'q-1', text: 'Seguir igualmente', by: 'delegate', reason: 'Sí está hecho', evidence: ['gdd.md:40'] })];

function mount(events: RunEvent[], where: 'run' | 'inbox' = 'run') {
  const summary: RunSummary = { runId: 'r1', diagramId: 'd', diagramName: 'Juego', status: 'running', startedAt: new Date(T0).toISOString(), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, eventCount: events.length, order: 'x' };
  const api = createMemoryApi([FLOW], { pastRuns: [{ summary, events, diagram: FLOW }] });
  const delegateRun = vi.spyOn(api, 'delegateRun').mockResolvedValue({ ok: true, value: true });
  const index = (evs: RunEvent[]): RunsIndex => ({ runs: [summary], diagramNames: { d: 'Juego' }, pending: deriveLive(evs).pending.map((q) => ({ ...q, runId: 'r1' })), queue: [], loaded: true, refresh: vi.fn() });
  const props = { api, nav: where === 'run' ? { section: 'live' as const, runId: 'r1' } : { section: 'inbox' as const }, onNav: vi.fn(), subOpen: true, onToggleSub: vi.fn(), onControlMain: vi.fn(), onAnswerMain: vi.fn(), agentNames: { ag: 'Escritor' }, onExport: vi.fn(), now: () => T0 + 60_000 };
  const ui = (evs: RunEvent[]) => <RunsScreen {...props} index={index(evs)} main={{ runId: 'r1', version: evs.length, events: evs, live: deriveLive(evs) }} />;
  const view = render(ui(events));
  return { delegateRun, update: (evs: RunEvent[]) => view.rerender(ui(evs)) };
}
const panel = async () => within(await screen.findByRole('region', { name: /Documento/ }));
const card = async () => within(await screen.findByRole('article', { name: /Documento/ }));

describe('SPEC-106 · «Que decida un agente»', () => {
  it('[R106.1] está en la pregunta de la ejecución, en el panel del paso y en «Necesitan tu respuesta»', async () => {
    const { delegateRun } = mount(START);
    expect((await panel()).getByRole('button', { name: 'Que decida un agente' })).toBeTruthy();
    await userEvent.click((await card()).getByRole('button', { name: 'Que decida un agente' }));
    expect(delegateRun).toHaveBeenCalledWith({ runId: 'r1', questionId: 'q-1' });
  });

  it('[R106.1][R106.17] también en la lista de pendientes, y con el teclado', async () => {
    const { delegateRun } = mount(START, 'inbox');
    (await card()).getByRole('button', { name: 'Que decida un agente' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(delegateRun).toHaveBeenCalledTimes(1);
  });

  it('[R106.2] mientras decide lo dice, se puede cancelar y se puede responder igual', async () => {
    const { delegateRun } = mount(DECIDING);
    const c = await card();
    expect(c.getByText('Un agente está decidiendo…').closest('[role="status"]')).toBeTruthy();
    expect(c.queryByRole('button', { name: 'Que decida un agente' })).toBeNull();
    expect(c.getByRole('button', { name: 'Seguir igualmente' })).toBeTruthy();
    await userEvent.click(c.getByRole('button', { name: 'Cancelar' }));
    expect(delegateRun).toHaveBeenCalledWith({ runId: 'r1', questionId: 'q-1', cancel: true });
  });

  it('[R106.8] si la devuelve, enseña su opinión y sus pruebas, y la pregunta sigue abierta', async () => {
    mount(BACK);
    const c = await card();
    expect(c.getByText('El agente prefiere que decidas tú')).toBeTruthy();
    expect(c.getByText('Es contenido sensible')).toBeTruthy();
    expect(c.getByText('legal.md:3')).toBeTruthy();
    expect(c.getByRole('button', { name: 'Seguir igualmente' })).toBeTruthy();
    expect(c.getByRole('button', { name: 'Pedírselo otra vez' })).toBeTruthy();
  });

  it('[R106.10] a la tercera el botón no hace nada y dice por qué', async () => {
    const twice = ['q-1', 'q-2'].flatMap((q) => [ev({ type: 'agent.question', nodeId: 'a', questionId: q, text: 'Falta', options: OPTIONS, kind: 'unfinished' }), ev({ type: 'agent.answer', nodeId: 'a', questionId: q, text: 'Arréglalo', by: 'delegate', reason: 'x', evidence: ['y'] })]);
    const { delegateRun } = mount([...START.slice(0, 2), ...twice, ev({ type: 'agent.question', nodeId: 'a', questionId: 'q-3', text: 'Falta', options: OPTIONS, kind: 'unfinished' })]);
    const c = await card();
    const button = c.getByRole('button', { name: 'Que decida un agente' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(c.getByText(/ya decidió dos veces/).id).toBe(button.getAttribute('aria-describedby'));
    await userEvent.click(button);
    expect(delegateRun).not.toHaveBeenCalled();
  });

  it('[R106.11][R106.17] cuando decide, el panel dice quién, por qué y con qué pruebas, y se anuncia', async () => {
    const { update } = mount(DECIDING);
    await card();
    update(DECIDED);
    const p = await panel();
    expect(await p.findByText('Lo decidió un agente')).toBeTruthy();
    expect(p.getByText('gdd.md:40')).toBeTruthy();
    const said = screen.getByText('Un agente respondió por ti en Documento: Seguir igualmente. Sí está hecho');
    expect(said.getAttribute('role')).toBe('status');
  });
});
