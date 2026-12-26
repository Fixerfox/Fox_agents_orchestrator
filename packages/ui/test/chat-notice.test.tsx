// @vitest-environment jsdom
import './setup';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { chatStatusOf, ok, type ProjectApi, type StudioRequest, type StudioView } from '@orquestador/editor';
import type { TeamChat } from '@orquestador/core';
import { App } from '../src/App';
import { createMemoryApi } from '../src/memoryApi';
import { ChatMonitor, ChatMonitorContext, useChatNotice } from '../src/shell/chatNotice';
import { NavRail } from '../src/shell/NavRail';

afterEach(() => { vi.useRealTimers(); });
beforeAll(() => {
  const original = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  return () => { HTMLDialogElement.prototype.showModal = original; };
});

const view = (status: TeamChat['status'], count = 0): StudioView => ({
  projects: [{ id: 'uno', current: true, name: 'Proyecto', running: 1 }], global: false,
  chat: {
    schemaVersion: 1, id: 'privado', goal: '/ruta/privada', status, tokens: 0,
    messages: [{ by: 'planner', text: 'Dato confidencial' }],
    limits: { mode: 'guided', allowed: ['arte'], depth: 1, rounds: 2, parallel: 2 },
    rounds: [{ status: 'approval', tasks: [{ agentId: 'arte', task: 'Dibuja', id: 'arte', dependsOn: [], depth: 0 }], records: [] }],
  },
  pending: Array.from({ length: count }, (_, i) => ({ nodeId: 'n' + i, nodePath: [], questionId: 'p' + i, text: 'Dato privado ' + i })),
});

function summary(data: StudioView) {
  return ok<StudioView>({ projects: [], global: false, chatStatus: chatStatusOf(data.chat, data.pending?.length) });
}

function Rail({ api }: { api: ProjectApi }) {
  const notice = useChatNotice(api, true);
  return <NavRail section="diagrams" onGo={vi.fn()} onHome={vi.fn()} onChat={vi.fn()} notice={notice} runsBadge={2}/>;
}

const rail = () => screen.getByRole('button', { name: 'Chat' });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it('[R220.1] [R220.2] [R220.4] anuncia solo transiciones, sin mover el foco ni duplicar la bandeja', async () => {
  vi.useFakeTimers();
  const api = createMemoryApi();
  let data = view('planning');
  let offline = false;
  api.studio = async () => {
    if (offline) throw new Error('Dato confidencial');
    return summary(data);
  };
  render(<><input aria-label="Edición"/><Rail api={api}/></>);
  const button = rail();
  const live = document.getElementById(button.getAttribute('aria-describedby')!)!;
  expect(live.getAttribute('aria-live')).toBe('polite');
  const changes = vi.fn();
  const observer = new MutationObserver(changes);
  observer.observe(live, { characterData: true, subtree: true, childList: true });
  const field = screen.getByLabelText('Edición');
  field.focus();
  await advance(0);
  expect(live.textContent).toBe('Chat · En curso');
  data = view('running');
  await advance(7000);
  expect(changes).toHaveBeenCalledTimes(1);
  data = view('approval');
  await advance(1500);
  expect(live.textContent).toMatch(/aprobación/);
  expect(button.querySelector('[data-attention="true"]')).toBeTruthy();
  data = view('paused');
  await advance(1500);
  expect(live.textContent).toMatch(/pausa/);
  expect(button.querySelector('[data-attention="true"]')).toBeFalsy();
  data = view('running', 2);
  await advance(1500);
  expect(live.textContent).toMatch(/2 preguntas pendientes/);
  expect(screen.getByRole('button', { name: /Ejecuciones \(2\)/ })).toBeTruthy();
  offline = true;
  await advance(1500);
  expect(live.textContent).toMatch(/desconocido/);
  offline = false;
  data = view('completed');
  await advance(1500);
  expect(live.textContent).toMatch(/Completado/);
  expect(button.querySelector('[data-attention]')).toBeFalsy();
  expect(document.activeElement).toBe(field);
  expect(document.body.innerHTML).not.toMatch(/privad|confidencial/);
  expect(changes).toHaveBeenCalledTimes(6);
  observer.disconnect();
});

it('[R220.2] ignora la lectura de A al cambiar de proyecto y serializa el relevo de barra y diálogo', async () => {
  vi.useFakeTimers();
  const api = createMemoryApi();
  const first = new ChatMonitor();
  const second = new ChatMonitor();
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  api.studio = vi.fn(async () => { await slow; return summary(view('blocked')); });
  const renderRail = (monitor: ChatMonitor) => <ChatMonitorContext.Provider value={monitor}><Rail api={api}/></ChatMonitorContext.Provider>;
  const ui = render(renderRail(first));
  await advance(8000);
  expect(api.studio).toHaveBeenCalledTimes(1);
  api.studio = async () => summary(view('approval'));
  ui.rerender(renderRail(second));
  await advance(0);
  expect(rail().title).toMatch(/aprobación/);
  const stale = vi.fn();
  const stop = first.watch(stale, vi.fn());
  stop();
  const detail = vi.fn(async () => view('running'));
  const end = first.watch(detail, vi.fn());
  expect(detail).not.toHaveBeenCalled();
  release();
  await advance(0);
  expect(detail).toHaveBeenCalledTimes(1);
  expect(stale).not.toHaveBeenCalled();
  expect(first.snapshot().label).toBe('');
  expect(rail().title).toMatch(/aprobación/);
  end();
});

it('[R220.1] [R220.2] consultar un bloqueo no oculta los de otra conversación ni un bloqueo posterior', () => {
  const monitor = new ChatMonitor();
  const blocked = chatStatusOf(view('blocked').chat)!;
  monitor.report(blocked, true);
  monitor.report({ ...blocked, id: 'otro' });
  expect(monitor.snapshot().attention).toBe(true);
  monitor.report({ ...blocked, id: 'otro' }, true);
  monitor.report(undefined);
  monitor.report(blocked);
  expect(monitor.snapshot().attention).toBe(false);
  monitor.report({ ...blocked, revision: blocked.revision + 1 });
  expect(monitor.snapshot().attention).toBe(true);
});

it.each([
  ['approval', 0, '{Enter}', 'Tanda 1'],
  ['running', 2, ' ', 'Respuesta para n0'],
  ['question', 0, 'click', 'Pregunta del orquestador'],
  ['blocked', 0, 'click', 'Motivo del bloqueo'],
] as const)('[R220.1] [R220.3] abre %s con %i preguntas mediante %s, sin responder ni aprobar', async (status, count, key, target) => {
  const user = userEvent.setup();
  const data = view(status, count);
  const api = createMemoryApi();
  const calls: string[] = [];
  api.studio = async (request: StudioRequest) => {
    calls.push(request.action);
    if (request.action === 'approve') data.chat = { ...data.chat!, status: 'completed' };
    return request.action === 'chatStatus' ? summary(data) : ok(data);
  };
  render(<App api={api} initialProject="Proyecto"/>);
  const button = rail();
  await waitFor(() => expect(button.querySelector('[data-attention="true"]')).toBeTruthy());
  expect(button.outerHTML).not.toMatch(/privad|confidencial/);
  button.focus();
  if (key === 'click') await user.click(button);
  else await user.keyboard(key);
  await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe(target));
  if (count) expect(screen.getByLabelText('Respuesta para n1')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Cerrar chat'));
  expect(document.activeElement).toBe(button);
  await waitFor(() => expect(calls.filter(action => action === 'chatStatus').length).toBeGreaterThan(1));
  if (status === 'blocked') {
    expect(button.title).toMatch(/Bloqueo consultado/);
    expect(button.querySelector('[data-attention="false"]')).toBeTruthy();
  } else expect(button.querySelector('[data-attention="true"]')).toBeTruthy();
  expect(calls.filter(action => !['overview', 'team', 'chatStatus'].includes(action))).toEqual([]);
  if (status === 'approval') {
    await user.keyboard('{Enter}');
    const approve = await screen.findByRole('button', { name: 'Aprobar tanda' });
    for (let i = 0; i < 10 && document.activeElement !== approve; i++) await user.tab();
    expect(document.activeElement).toBe(approve);
    expect(calls).not.toContain('approve');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button.title).toMatch(/Completado/));
    expect(calls.filter(action => action === 'approve')).toHaveLength(1);
  }
});
