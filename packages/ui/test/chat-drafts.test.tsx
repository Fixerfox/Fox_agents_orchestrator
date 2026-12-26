// @vitest-environment jsdom
import './setup';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { TeamChat } from '@orquestador/core';
import { ok, type StudioRequest, type StudioView } from '@orquestador/editor';
import { App } from '../src/App';
import { createMemoryApi } from '../src/memoryApi';
import { StudioPanel } from '../src/shell/StudioPanel';
import { TeamPanel } from '../src/shell/TeamPanel';

// jsdom no implementa showModal. Exponer el diálogo a las consultas por rol como en Chromium.
beforeAll(() => {
  const original = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  return () => { HTMLDialogElement.prototype.showModal = original; };
});

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const marker = 'Recuerda mi clave de prueba\n🦊 línea privada';
const editor = () => screen.findByLabelText<HTMLTextAreaElement>('Mensaje al orquestador');
const write = (node: HTMLTextAreaElement, value: string) => fireEvent.change(node, { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });
const chat = (id: string, status: TeamChat['status'] = 'completed'): TeamChat => ({
  schemaVersion: 1, id, status, goal: 'Encargo', tokens: 10, messages: [], rounds: [],
  limits: { mode: 'guided', parallel: 3, depth: 2, rounds: 5, allowed: [] },
});
const data = (id: string, status?: TeamChat['status']): StudioView => ({ projects: [], global: false, chat: chat(id, status) });

function setup() {
  const api = createMemoryApi();
  let project = 'juegos';
  let current = 'a';
  const studio = vi.fn(async (request: StudioRequest) => {
    if (request.action === 'selectChat') current = request.id;
    return ok<StudioView>({
      ...data(current),
      projects: [
        { id: project, name: 'Bosque', folder: project + ' / Bosque', current: true, running: 0 },
        { id: 'isla', name: 'Isla', current: false, running: 0 },
      ],
      chats: ['a', 'b'].map(id => ({ id, title: 'Hilo ' + id, updatedAt: '2026-01-01', status: 'completed' })),
    });
  });
  api.studio = studio;
  const open = () => render(<StudioPanel api={api} tab="team" select={vi.fn()} onRun={vi.fn()} beforeSwitch={async () => true}/>);
  return { api, studio, open, changeProject: (id: string) => { project = id; } };
}

it('[R221.1] [R221.2] [R221.3] cruz, Escape y secciones recuperan texto y selección sin guardar ni enviar datos', async () => {
  const { api, studio } = setup();
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  render(<App api={api} initialProject="Bosque"/>);
  const navigation = within(await screen.findByRole('navigation', { name: 'Secciones' }));
  const open = () => fireEvent.click(navigation.getByRole('button', { name: 'Chat' }));
  open();
  const field = await editor();
  write(field, marker);
  field.setSelectionRange(3, 10, 'backward');
  for (const action of ['close', 'escape', 'section']) {
    if (action === 'escape') fireEvent(screen.getByLabelText('Chat del orquestador'), new Event('cancel', { cancelable: true }));
    else fireEvent.click(button('Cerrar chat'));
    expect(screen.queryByLabelText('Mensaje al orquestador')).toBeNull();
    if (action === 'section') fireEvent.click(navigation.getByRole('button', { name: 'Trabajos' }));
    open();
    const restored = await editor();
    expect(restored.value).toBe(marker);
    expect([restored.selectionStart, restored.selectionEnd, restored.selectionDirection]).toEqual([3, 10, 'backward']);
    expect(document.activeElement).toBe(restored);
    expect(screen.getByText('Borrador recuperado')).toBeTruthy();
  }
  expect(studio.mock.calls.some(([r]) => ['context', 'start', 'reply', 'approve'].includes(r.action))).toBe(false);
  expect(JSON.stringify(storage.mock.calls)).not.toContain('línea privada');
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('línea privada');
  fireEvent.click(button('Descartar borrador'));
  expect((await editor()).value).toBe('');
  fireEvent.click(button('Cerrar chat'));
  open();
  expect((await editor()).value).toBe('');
  expect(screen.queryByText('Borrador recuperado')).toBeNull();
});

it('[R221.1] [R221.2] separa proyectos homónimos, dos conversaciones y el primer mensaje de una nueva', async () => {
  const { open, changeProject } = setup();
  const select = async (id: string, expected: string) => {
    fireEvent.click(button('Conversaciones'));
    fireEvent.click(await screen.findByText('Hilo ' + id));
    await waitFor(() => expect(screen.queryByText('Hilo ' + id)).toBeNull());
    expect((await editor()).value).toBe(expected);
  };
  const first = open();
  write(await editor(), 'mensaje A');
  await select('b', '');
  write(await editor(), 'mensaje B');
  fireEvent.click(button('Nuevo chat'));
  expect((await editor()).value).toBe('');
  write(await editor(), marker);
  first.unmount();
  const second = open();
  expect((await editor()).value).toBe(marker);
  await select('a', 'mensaje A');
  second.unmount();
  changeProject('pruebas');
  const third = open();
  expect((await editor()).value).toBe('');
  write(await editor(), 'otro proyecto');
  fireEvent.click(button('Nuevo chat'));
  expect((await editor()).value).toBe('');
  third.unmount();
  changeProject('juegos');
  open();
  expect((await editor()).value).toBe('mensaje A');
  await select('b', 'mensaje B');
  fireEvent.click(button('Nuevo chat'));
  expect((await editor()).value).toBe(marker);
});

it('[R221.1] [R221.3] si el orquestador pasa a pedir aprobación ofrece recuperar sin insertar ni aprobar', async () => {
  let view = data('a');
  const call = vi.fn(async () => view);
  const open = () => render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const first = open();
  const before = await editor();
  write(before, marker);
  before.setSelectionRange(3, 5);
  first.unmount();
  view = data('a', 'approval');
  open();
  const after = await editor();
  expect(after.value).toBe('');
  fireEvent.click(button('Recuperar borrador'));
  expect(after.value).toBe(marker);
  expect([after.selectionStart, after.selectionEnd]).toEqual([3, 5]);
  expect(document.activeElement).toBe(after);
  expect(call.mock.calls).toEqual([[{ action: 'team' }], [{ action: 'team' }]]);
});

it('[R221.3] fallo, éxito tardío tras editar incluso a texto idéntico y envío confirmado', async () => {
  const view = data('a');
  let complete!: (result?: StudioView) => void;
  const call = vi.fn(async (r: StudioRequest) => r.action === 'start'
    ? new Promise<StudioView | undefined>(resolve => { complete = resolve; }) : view);
  const open = () => render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const first = open();
  const field = await editor();
  write(field, 'mensaje');
  fireEvent.click(button('Enviar'));
  await act(async () => complete(undefined));
  expect(field.value).toBe('mensaje');
  fireEvent.click(button('Enviar'));
  write(field, 'nueva versión');
  await act(async () => complete(view));
  expect(field.value).toBe('nueva versión');
  fireEvent.click(button('Enviar'));
  first.unmount();
  open();
  const next = await editor();
  write(next, 'edición');
  write(next, 'nueva versión');
  await act(async () => complete(view));
  expect(next.value).toBe('nueva versión');
  fireEvent.click(button('Enviar'));
  await act(async () => complete(view));
  expect(next.value).toBe('');
});

it('[R221.1] [R221.3] al crear un hilo, la edición posterior se queda en Nuevo chat sin pasar al hilo creado', async () => {
  let complete!: (result: StudioView) => void;
  const call = vi.fn(async (r: StudioRequest) => r.action === 'start'
    ? new Promise<StudioView>(resolve => { complete = resolve; }) : { projects: [], global: false, chat: null });
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const field = await editor();
  write(field, 'mensaje');
  fireEvent.click(button('Enviar'));
  write(field, 'otra petición');
  await act(async () => complete(data('creado')));
  expect(field.value).toBe('');
  expect(screen.getByText('Borrador en «Nuevo chat»')).toBeTruthy();
  fireEvent.click(button('Nuevo chat'));
  expect(field.value).toBe('otra petición');
  expect(screen.getByText('Borrador recuperado')).toBeTruthy();
});

it('[R221.1] [R221.3] cancelar un encargo conserva la indicación para recuperarla de forma explícita', async () => {
  const call = vi.fn(async (r: StudioRequest) => data('a', r.action === 'cancel' ? 'cancelled' : 'running'));
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const field = await editor();
  write(field, marker);
  fireEvent.click(button('Cancelar'));
  const recover = await screen.findByText('Recuperar borrador');
  expect(field.value).toBe('');
  fireEvent.click(recover);
  expect(field.value).toBe(marker);
  expect(call.mock.calls.map(([r]) => r.action)).toEqual(['team', 'cancel']);
});

it('[R221.4] cuenta borradores, prioriza Volver y Escape, protege la selección si se cancela la apertura', async () => {
  const { api, open } = setup();
  const pick = vi.spyOn(api, 'openProject').mockResolvedValue(ok(null));
  open();
  const field = await editor();
  write(field, 'primer hilo');
  fireEvent.click(button('Nuevo chat'));
  write(field, marker);
  field.setSelectionRange(2, 8);
  for (const action of ['back', 'escape', 'continue']) {
    fireEvent.click(button('Cambiar proyecto'));
    fireEvent.click(screen.getByText('Abrir carpeta'));
    const dialog = await screen.findByRole('dialog', { name: 'Se perderán 2 borradores del chat' });
    expect(dialog.textContent).not.toContain('línea privada');
    expect(document.activeElement).toBe(button('Volver'));
    if (action === 'escape') fireEvent.keyDown(dialog, { key: 'Escape' });
    else fireEvent.click(button(action === 'back' ? 'Volver' : 'Descartar y continuar'));
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(pick).toHaveBeenCalledTimes(action === 'continue' ? 1 : 0);
    expect(field.getAttribute('aria-description')).toBe('juegos / Bosque · Nueva conversación');
    expect(screen.getByRole('form', { name: 'juegos / Bosque · Nueva conversación' }).contains(field)).toBe(true);
    expect(field.value).toBe(marker);
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 8]);
  }
});

it('[R221.4] Inicio también confirma y permite volver al editor sin abrir otro proyecto', async () => {
  const { api, open } = setup();
  const create = vi.spyOn(api, 'createProject');
  const first = open();
  write(await editor(), marker);
  first.unmount();
  render(<App api={api} initialProject="Bosque"/>);
  fireEvent.click(button('Inicio'));
  const home = within(screen.getByLabelText('Inicio y proyectos'));
  fireEvent.click(home.getByText('Crear proyecto'));
  const dialog = await screen.findByRole('dialog', { name: 'Se perderá 1 borrador del chat' });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  const field = await editor();
  expect(field.value).toBe(marker);
  expect(document.activeElement).toBe(field);
  expect(create).not.toHaveBeenCalled();
});

it('[R220.3] [R221.4] Volver prioriza el borrador y el acceso del rail enfoca la pregunta sin contestar', async () => {
  const { api, open } = setup();
  const view: StudioView = {
    ...data('hilo', 'running'),
    projects: [{ id: 'juegos', name: 'Bosque', current: true, running: 1 }],
    pending: [{ questionId: 'q1', nodeId: 'arte', nodePath: [], text: '¿Qué color?' }],
  };
  const studio = vi.fn(async (_request: StudioRequest) => ok(view));
  api.studio = studio;
  const first = open();
  const field = await editor();
  write(field, marker);
  field.setSelectionRange(2, 10);
  first.unmount();
  render(<App api={api} initialProject="Bosque"/>);
  fireEvent.click(button('Inicio'));
  fireEvent.click(within(screen.getByLabelText('Inicio y proyectos')).getByText('Crear proyecto'));
  fireEvent.click(await screen.findByRole('button', { name: 'Volver' }));
  const restored = await editor();
  expect(document.activeElement).toBe(restored);
  expect([restored.selectionStart, restored.selectionEnd]).toEqual([2, 10]);
  fireEvent.click(button('Cerrar chat'));
  fireEvent.click(button('Chat'));
  const question = await screen.findByLabelText('Respuesta para arte');
  expect(document.activeElement).toBe(question);
  expect((await editor()).value).toBe(marker);
  expect(studio.mock.calls.some(([r]) => ['context', 'reply', 'approve', 'start'].includes(r.action))).toBe(false);
});
