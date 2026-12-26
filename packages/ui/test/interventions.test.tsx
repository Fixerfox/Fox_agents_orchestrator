// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDiagram, EMPTY_LIVE, ok, type RunSummary } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { App } from '../src/App';
import { RunsScreen } from '../src/runs/RunsScreen';
import type { RunsNav } from '../src/runs/runsTypes';
import type { RunsIndex } from '../src/runs/useRunsIndex';

const diagrams = [createDiagram('d', 'Inventario'), createDiagram('e', 'Tarifas')];
const summary = (runId: string, diagramId: string): RunSummary => ({
  runId, diagramId, startedAt: '2026-01-01T10:00:00Z', order: 'Entrada ' + runId,
  usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, status: 'running', eventCount: 1,
});
const q = (runId: string) => ({ runId, questionId: 'q', nodeId: 'entrada', nodePath: [], text: '¿Pregunta de ' + runId + '?', options: ['Adelante'] });
const rows = [summary('r1','d'),summary('r2','d'),summary('r3','e'),summary('r4','d'),summary('r5','e')];
const queue = diagrams.map(d => ({ diagramName: d.name, diagramId: d.id, at: '2026-01-01T10:01:00Z', order: 'Cola ' + d.name, queuedId: d.id }));
function mount(nav: RunsNav) {
  const api = createMemoryApi(diagrams);
  const index: RunsIndex = { runs: rows, pending: ['r1','r2','r3'].map(q), loaded: true, queue, diagramNames: { d: 'Inventario', e: 'Tarifas' }, refresh: vi.fn() };
  const props = { nav, api, index, main: { version: 0, events: [], live: EMPTY_LIVE }, onNav: vi.fn(), subOpen: false, onToggleSub: vi.fn(),
    onControlMain: vi.fn(), onAnswerMain: vi.fn(), agentNames: {}, onExport: vi.fn() };
  const view = render(<RunsScreen {...props}/>);
  return { ...props, update: (next: RunsNav, pending = index.pending) => view.rerender(<RunsScreen {...props} nav={next} index={{ ...index, pending }}/>) };
}
describe('Intervenciones desde Trabajos', () => {
  it('[R225.1] en marcha excluye preguntas y cola, acota al diagrama y permite quitar el filtro', async () => {
    const { update, onNav } = mount({ section:'live', jobs:'running', diagramId:'d' });
    expect(screen.getByText('Entrada r4')).toBeTruthy();
    expect(screen.queryAllByText(/^Entrada /)).toHaveLength(1);
    expect(screen.queryByText('Cola Inventario')).toBeNull();
    update({ section:'live', jobs:'queued', diagramId:'e' });
    expect(screen.getByText('Cola Tarifas')).toBeTruthy();
    expect(screen.queryByText('Cola Inventario')).toBeNull();
    expect(screen.queryByText(/^Entrada /)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Quitar filtro/ }));
    expect(onNav).toHaveBeenLastCalledWith({ section:'live' });
    update({ section:'live', jobs:'queued' });
    expect(screen.getAllByText(/^Cola /)).toHaveLength(2);
  });
  it('[R225.2][R225.3] dos ejecuciones con el mismo id de pregunta responden por separado y el grupo se vacía sin mezclar diagramas', async () => {
    const nav = { section:'inbox', jobs:'needs', diagramId:'d' } as const;
    const { api, update } = mount(nav);
    const answer = vi.spyOn(api,'answerRun').mockResolvedValue(ok(true));
    expect(screen.getAllByText(/^¿Pregunta de/)).toHaveLength(2);
    expect(screen.queryByText('¿Pregunta de r3?')).toBeNull();
    expect(answer).not.toHaveBeenCalled();
    await userEvent.click(screen.getAllByRole('button',{name:'Adelante'})[1]!);
    expect(answer).toHaveBeenCalledWith({runId:'r2',questionId:'q',text:'Adelante'});
    update(nav,[q('r3')]);
    expect(screen.getByText('No hay preguntas pendientes.')).toBeTruthy();
    expect(screen.queryByText(/^¿Pregunta de/)).toBeNull();
  });
  it('[R225.1][R225.2][R225.3] Intro abre la única pregunta del trabajo sin responder y volver conserva la búsqueda', async () => {
    const api = createMemoryApi(diagrams);
    vi.spyOn(api,'listRuns').mockResolvedValue(ok(rows));
    vi.spyOn(api,'pendingQuestions').mockImplementation(async id => ok(['r1','r3'].includes(id) ? [q(id)] : []));
    const answer = vi.spyOn(api,'answerRun');
    const launch = vi.spyOn(api,'startRun');
    render(<App api={api} initialProject="Aurora"/>);
    const rail = within(screen.getByRole('navigation',{name:'Secciones'}));
    await userEvent.click(rail.getByRole('button',{name:'Trabajos'}));
    await userEvent.type(await screen.findByRole('searchbox'), 'Inven');
    const pending = await screen.findByRole('button',{name:'1 espera respuesta · Inventario'});
    pending.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(()=>expect(document.activeElement?.textContent).toBe('¿Pregunta de r1?'));
    expect(screen.queryByText('¿Pregunta de r3?')).toBeNull();
    await userEvent.click(screen.getByRole('button',{name:'Volver a Trabajos'}));
    expect((await screen.findByRole('searchbox') as HTMLInputElement).value).toBe('Inven');
    expect(answer).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });
});
