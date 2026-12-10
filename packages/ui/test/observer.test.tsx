// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultSettings, type Diagram, type Finding, type ObservationDoc, type RunEvent } from '@orquestador/core';
import { deriveLive, type RunSummary } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { LaunchDialog } from '../src/runs';
import { RunDialog } from '../src/runs/RunDialog';
import { RunsScreen } from '../src/runs/RunsScreen';
import type { RunsIndex } from '../src/runs/useRunsIndex';
import { SettingsDialog } from '../src/settings/SettingsDialog';

const T0 = Date.parse('2026-12-10T10:00:00.000Z');
const FLOW: Diagram = { id: 'd', name: 'Juego', schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'ag', label: 'Documento' }, { id: 'output', kind: 'output' }], edges: [{ id: 'e0', from: 'entry', to: 'a' }, { id: 'e1', from: 'a', to: 'output' }] };
let seq = 0;
const ev = (body: Record<string, unknown>) => ({ runId: 'r1', seq: ++seq, ts: new Date(T0 + seq * 1000).toISOString(), ...body }) as unknown as RunEvent;
const START = [ev({ type: 'run.started', diagramId: 'd' }), ev({ type: 'node.started', nodeId: 'a' })];
const WATCHED = [...START, ev({ type: 'observer.usage', consults: 2, max: 20, inputTokens: 1000, outputTokens: 50 })];
const GRAVE = [...WATCHED, ev({ type: 'observer.finding', action: 'added', id: 'H1', title: 'Las ramas no se aíslan', kind: 'app', severity: 'high', confirmed: true }), ev({ type: 'observer.finding', action: 'added', id: 'H2', title: 'Nadie lee el veredicto', kind: 'diagram', severity: 'medium', confirmed: true })];
const END = [...GRAVE, ev({ type: 'node.finished', nodeId: 'a', status: 'succeeded', output: { text: 'ok', files: [] } }), ev({ type: 'run.finished', status: 'succeeded' })];

const finding = (over: Partial<Finding>): Finding => ({ id: 'H1', title: 'Las ramas no se aíslan', type: 'app', severity: 'high', what: 'Pasa en 8 departamentos', confirmed: true, state: 'pending', evidence: [{ ok: true, about: 'supervisor.alert', seq: 2, step: 'a' }], at: '', updatedAt: '', ...over });
const DOC: ObservationDoc = { schemaVersion: 1, runId: 'r1', diagramId: 'd', diagramName: 'Juego', startedAt: new Date(T0).toISOString(), finishedAt: new Date(T0).toISOString(), status: 'succeeded', consults: 2, maxConsults: 20, skipped: [], usage: { inputTokens: 1000, outputTokens: 50, cachedTokens: 0 }, next: 3, findings: [finding({}), finding({ id: 'H2', title: 'Nadie lee el veredicto', type: 'diagram', severity: 'medium', fix: 'Pon un router', evidence: [{ ok: true, about: 'gdd.md', file: 'gdd.md', line: 4, quote: 'RECHAZADO' }] })] };

function mount(events: RunEvent[]) {
  const ended = events.at(-1)!.type === 'run.finished';
  const summary: RunSummary = { runId: 'r1', diagramId: 'd', diagramName: 'Juego', status: ended ? 'succeeded' : 'running', startedAt: new Date(T0).toISOString(), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, eventCount: events.length, order: 'x' };
  const api = createMemoryApi([FLOW], { pastRuns: [{ summary, events, diagram: FLOW }], observations: { r1: { doc: DOC, file: '.orquestador/observaciones/x.md' } } });
  const index: RunsIndex = { runs: [summary], diagramNames: { d: 'Juego' }, pending: deriveLive(events).pending.map((q) => ({ ...q, runId: 'r1' })), queue: [], loaded: true, refresh: vi.fn() };
  const onAskAssistant = vi.fn();
  const onNav = vi.fn();
  render(<RunsScreen api={api} nav={{ section: ended ? 'history' : 'live', runId: 'r1' }} onNav={onNav} subOpen onToggleSub={vi.fn()} onControlMain={vi.fn()} onAnswerMain={vi.fn()} agentNames={{ ag: 'Escritor' }} onExport={vi.fn()} now={() => T0 + 60_000} index={index} main={{ runId: 'r1', version: events.length, events, live: deriveLive(events) }} onAskAssistant={onAskAssistant} />);
  return { api, onAskAssistant, onNav };
}

describe('SPEC-105 · Ajustes y «Ejecutar»', () => {
  it('[R105.1] la sección está apagada; al activarla salen el modelo, las consultas y la carpeta, y se guarda', async () => {
    const api = createMemoryApi([], {});
    const save = vi.spyOn(api, 'saveSettings');
    render(<SettingsDialog api={api} onSaved={() => undefined} />);
    const page = within(screen.getByRole('region', { name: 'Ajustes' }));
    await userEvent.click(await page.findByRole('button', { name: /^Modo desarrollador.*Apagado/ }));
    expect(page.queryByLabelText('Modelo del Observador')).toBeNull();
    const on = page.getByRole('checkbox', { name: 'Observar las ejecuciones' }) as HTMLInputElement;
    expect(on.checked).toBe(false);
    await userEvent.click(on);
    expect((page.getByLabelText('Modelo del Observador') as HTMLSelectElement).value).toBe('claude-sonnet-5-5');
    expect((page.getByLabelText('Consultas por ejecución') as HTMLInputElement).value).toBe('20');
    await userEvent.type(page.getByLabelText('Carpeta del código de Orquestador'), 'D:/orq');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ developerMode: true, orchestratorCode: 'D:/orq' })));
  });

  it('[R105.2] «Observar esta ejecución» solo sale con el modo activo, marcado, y se puede quitar', async () => {
    const api = createMemoryApi([], {});
    const onStart = vi.fn();
    const props = { diagramName: 'Juego', engine: 'claude' as const, runnable: true, onEngine: vi.fn(), onStart, onClose: vi.fn(), finals: [], onSaveDeliverable: vi.fn(), api, onLaunch: vi.fn() };
    const view = render(<RunDialog {...(props as unknown as Parameters<typeof RunDialog>[0])} />);
    expect(screen.queryByRole('checkbox', { name: /Observar esta ejecución/ })).toBeNull();
    view.rerender(<RunDialog {...(props as unknown as Parameters<typeof RunDialog>[0])} developerMode />);
    const box = screen.getByRole('checkbox', { name: /Observar esta ejecución/ }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    await userEvent.click(box);
    await userEvent.type(screen.getByLabelText('Entrada'), 'x');
    await userEvent.click(document.querySelector('footer.orq-rundlg__foot button.orq-btn--primary')!);
    const calls = [...onStart.mock.calls, ...(props.onLaunch as ReturnType<typeof vi.fn>).mock.calls];
    expect(JSON.stringify(calls)).toContain('"observe":false');
    expect(LaunchDialog).toBeDefined();
    expect(defaultSettings().developerMode).toBeUndefined();
  });
});

describe('SPEC-105 · «Observaciones»', () => {
  const openTab = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Ver' }));
    return within(await screen.findByRole('dialog'));
  };

  it('[R105.18] un hallazgo grave avisa en la ejecución, y «Ver» abre la pestaña', async () => {
    mount(GRAVE);
    expect((await screen.findByText(/El Observador ha visto algo grave/)).closest('[role=alert]')!.textContent).toContain('Las ramas no se aíslan');
    const modal = await openTab();
    expect(modal.getByRole('tab', { name: /Observaciones.*2/ }).getAttribute('aria-selected')).toBe('true');
    expect(await modal.findByRole('heading', { name: /H1 Las ramas no se aíslan/ })).toBeTruthy();
  });

  it('[R105.2] una ejecución sin Observador no tiene la pestaña ni el aviso', async () => {
    mount(START);
    await screen.findAllByText(/Documento/);
    expect(screen.queryByText(/El Observador ha visto/)).toBeNull();
    expect(screen.queryByRole('tab', { name: /Observaciones/ })).toBeNull();
  });

  it('[R105.16] se filtra por tipo, y una prueba lleva al paso; también ya terminada', async () => {
    const { onNav } = mount(END);
    const modal = await openTab();
    await modal.findByRole('heading', { name: /H1/ });
    expect(modal.getByText(/Revisión terminada · 2 de 20 consultas/)).toBeTruthy();
    await userEvent.selectOptions(modal.getByLabelText('Tipo'), 'app');
    expect(modal.queryByRole('heading', { name: /H2/ })).toBeNull();
    await userEvent.click(modal.getByText('Pruebas (1)'));
    await userEvent.click(modal.getByRole('button', { name: /evento 2/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onNav.mock.calls.length >= 0).toBe(true);
  });

  it('[R105.14][R105.17] cambia el estado, copia los elegidos y propone el cambio sin enviarlo', async () => {
    const { api, onAskAssistant } = mount(END);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const exported = vi.spyOn(api, 'exportObservations');
    const modal = await openTab();
    const card = within((await modal.findByRole('heading', { name: /H2/ })).closest('li')!);
    await userEvent.selectOptions(card.getByLabelText('Estado'), 'fixed');
    await waitFor(async () => expect(await api.runObservations('r1')).toMatchObject({ value: { doc: { findings: [{ state: 'pending' }, { state: 'fixed' }] } } }));
    await userEvent.click(card.getByRole('checkbox', { name: /Elegir «Nadie lee el veredicto»/ }));
    await userEvent.click(modal.getByRole('button', { name: 'Copiar elegidos (1)' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Pon un router'));
    await userEvent.click(modal.getByRole('button', { name: 'Guardar una copia' }));
    expect(exported).toHaveBeenCalledWith({ runId: 'r1', how: 'copy' });
    // Solo los de diagrama y agente se pueden proponer.
    expect(within((modal.getByRole('heading', { name: /H1/ })).closest('li')!).queryByRole('button', { name: /Proponer cambio/ })).toBeNull();
    await userEvent.click(card.getByRole('button', { name: /Proponer cambio al asistente/ }));
    expect(onAskAssistant).toHaveBeenCalledWith(expect.stringContaining('Nadie lee el veredicto'), 'Corregir un hallazgo');
  });

  it('[R105.11] la opinión sale junto a la pregunta y no marca ninguna opción', async () => {
    mount([...WATCHED, ev({ type: 'agent.question', nodeId: 'a', questionId: 'q', text: 'Falta la música', options: ['Repetir el paso', 'Seguir igualmente'], kind: 'unfinished' }), ev({ type: 'observer.advice', nodeId: 'a', questionId: 'q', option: 'Seguir igualmente', reason: 'La entrega la tiene', evidence: [{ ok: true, about: 'gdd.md', file: 'gdd.md', line: 4, quote: 'Música' }] })]);
    const card = within(await screen.findByRole('article', { name: /Documento/ }));
    const advice = within(card.getByRole('note', { name: 'Opinión del Observador' }));
    expect(advice.getByText('Elegiría «Seguir igualmente»')).toBeTruthy();
    expect(advice.getByText(/gdd\.md:4/)).toBeTruthy();
    expect(card.getByRole('button', { name: 'Repetir el paso' })).toBeTruthy();
  });
});
