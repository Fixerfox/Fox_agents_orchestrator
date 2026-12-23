// @vitest-environment jsdom
import './setup';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ok, type StudioRequest, type StudioView } from '@orquestador/editor';
import { App } from '../src/App';
import { createMemoryApi } from '../src/memoryApi';
import { StudioPanel } from '../src/shell/StudioPanel';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const recent = { id: 'primero', name: 'Bosque', folder: 'Juegos / Bosque', missing: false, openedAt: '2026-01-01' };
const project: StudioView = {
  global: false, projects: [{ id: 'bosque', recentId: recent.id, name: recent.name, current: true, running: 0 }],
  profiles: [{ id: 'a', name: 'Diseño', description: 'Diseñar', permission: 'readonly', skills: [] }],
  config: { version: 0, roles: [], context: 'Escena de entrenamiento' },
};

it('[R125.1] [R125.2] abre Chat desde Inicio y, al elegir un proyecto reciente, recupera su equipo, contexto e hilo', async () => {
  const api = createMemoryApi([], { recent: [recent] });
  let opened = false;
  const open = api.openRecent;
  api.openRecent = async request => { opened = true; return open(request); };
  const studio = vi.fn(async (r: StudioRequest) => {
    if (r.action === 'team') return ok<StudioView>({ projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat-bosque', goal: '¿Qué escena usas?', status: 'completed', tokens: 10,
      limits: { mode: 'guided', parallel: 3, depth: 2, rounds: 5, tokens: 200000, allowed: ['a'] },
      messages: [{ by: 'planner', text: 'Uso la escena de entrenamiento.' }], rounds: [],
    } });
    return ok<StudioView>(opened ? { ...project, engine: 'codex' } : { projects: [], global: false });
  });
  api.studio = studio;
  render(<App api={api}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  const chooser = within(await screen.findByLabelText('Chat del orquestador'));
  expect(await chooser.findByText('Crear proyecto')).toBeTruthy();
  expect(chooser.getByText('Abrir carpeta')).toBeTruthy();
  expect(studio).not.toHaveBeenCalledWith({ action: 'team' });
  fireEvent.click(await chooser.findByText('Bosque'));
  expect(await screen.findByText('Uso la escena de entrenamiento.')).toBeTruthy();
  expect(screen.getByText('Contexto cargado')).toBeTruthy();
  expect(screen.getByLabelText('Chat del orquestador').textContent).toContain('Codex');
  expect(screen.getByText('1 agente')).toBeTruthy();
  expect(screen.getByLabelText('Cambiar proyecto').textContent).toBe('Bosque');
  expect(screen.getByLabelText('Mensaje al orquestador')).toBeTruthy();
  expect(sessionStorage.getItem('orq:reopen-project-chat')).toBeNull();
});

it('[R125.1] filtra la biblioteca y los recientes duplicados. Protege el diagrama al cambiar de proyecto', async () => {
  const api = createMemoryApi([], { recent: [recent, { ...recent, id: 'perdido', name: 'Isla', missing: true }] });
  const studio = vi.fn(async (r: StudioRequest) => ok<StudioView>(r.action === 'team' ? { global: false, projects: [], chat: null } : {
    ...project, projects: [
      ...project.projects,
      { id: 'mar', name: 'Mar', current: false, running: 1 },
      { id: 'biblioteca', name: 'Mi biblioteca global', global: true, current: false, running: 0 },
    ],
  }));
  api.studio = studio;
  render(<StudioPanel api={api} tab="team" select={vi.fn()} onRun={vi.fn()} beforeSwitch={async () => false}/>);
  fireEvent.click(await screen.findByLabelText('Cambiar proyecto'));
  expect(screen.queryByText('Mi biblioteca global')).toBeNull();
  expect(screen.getAllByText('Bosque')).toHaveLength(1);
  expect(screen.getByText('Isla').closest('button')?.disabled).toBe(true);
  fireEvent.click(screen.getByText('Mar'));
  expect(await screen.findByText('Guarda el diagrama antes de cambiar de proyecto.')).toBeTruthy();
  expect(studio).not.toHaveBeenCalledWith({ action: 'switch', id: 'mar' });
});

it('[R125.1] la biblioteca global ofrece elegir proyecto y no inicia chat sobre ella', async () => {
  const api = createMemoryApi();
  const studio = vi.fn(async () => ok<StudioView>({ global: true, projects: [
    { id: 'biblioteca', name: 'Mi biblioteca global', current: true, global: true, running: 0 },
    { id: 'mar', name: 'Mar', current: false, running: 0 },
  ] }));
  api.studio = studio;
  render(<StudioPanel api={api} tab="team" select={vi.fn()} onRun={vi.fn()} beforeSwitch={async () => true}/>);
  expect(await screen.findByText('Elige un proyecto')).toBeTruthy();
  expect(screen.getByText('Mar')).toBeTruthy();
  expect(screen.queryByLabelText('Mensaje al orquestador')).toBeNull();
  expect(studio).toHaveBeenCalledTimes(1);
});

it('[R126.1] [R126.5] el Chat del rail distingue proyectos homónimos y comparte destino con el diseñador y el lanzamiento', async () => {
  const api = createMemoryApi();
  api.currentProject = async () => ok({ name: 'Bosque', folder: 'Juegos / Bosque' });
  api.studio = async r => ok<StudioView>(r.action === 'team' ? { global: false, projects: [], chat: null } : {
    ...project, projects: [
      { ...project.projects[0]!, folder: 'Juegos / Bosque' },
      { id: 'otro', name: 'Bosque', folder: 'Pruebas / Bosque', current: false, running: 0 },
    ],
  });
  render(<App api={api}/>);
  const rail = within(await screen.findByRole('navigation', { name: 'Secciones' }));
  const designer = within(screen.getByRole('toolbar'));
  expect(designer.getByText('Juegos / Bosque')).toBeTruthy();
  fireEvent.click(rail.getByRole('button', { name: 'Chat' }));
  const chat = within(await screen.findByLabelText('Chat del orquestador'));
  fireEvent.click(await chat.findByLabelText('Cambiar proyecto'));
  expect(chat.getByText('Pruebas / Bosque')).toBeTruthy();
  expect(chat.getByText('Juegos / Bosque')).toBeTruthy();
  fireEvent.click(chat.getByLabelText('Cerrar chat'));
  fireEvent.click(designer.getByRole('button', { name: 'Lanzar…' }));
  const dialog = within(await screen.findByRole('dialog', { name: /^Ejecutar «/ }));
  expect(dialog.getByText('Se ejecutará en')).toBeTruthy();
  expect(dialog.getByText('Juegos / Bosque')).toBeTruthy();
  expect(dialog.getByText('Bosque')).toBeTruthy();
});

it('[R126.1] en la biblioteca global se distingue el ámbito y no se puede lanzar desde el diseñador', async () => {
  const api = createMemoryApi([{
    id: 'pasos', name: 'Pasos', schemaVersion: 1,
    nodes: [{ id: 'entrada', kind: 'entry' }, { id: 'paso', kind: 'agent', agentId: 'arte', task: 'Dibuja' }, { id: 'salida', kind: 'output' }],
    edges: [{ id: 'uno', from: 'entrada', to: 'paso' }, { id: 'dos', from: 'paso', to: 'salida' }],
  }]);
  await api.openProject();
  api.currentProject = async () => ok({ name: 'Mi biblioteca', global: true });
  render(<App api={api}/>);
  const bar = within(await screen.findByRole('toolbar'));
  expect(bar.getByRole('button', { name: 'Biblioteca global' })).toBeTruthy();
  expect((bar.getByRole('button', { name: 'Lanzar…' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Trabajos' }));
  expect((await screen.findByRole('button', { name: 'Lanzar «Pasos»' }) as HTMLButtonElement).disabled).toBe(true);
});

it('[R126.4] Inicio conserva el editor sin cerrar el proyecto ni cancelar ejecuciones y confirma antes de cambiar', async () => {
  const api = createMemoryApi();
  const close = vi.spyOn(api, 'closeProject');
  const create = vi.spyOn(api, 'createProject');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App api={api} initialProject="Bosque"/>);
  const editor = screen.getByTestId('content');
  fireEvent.click(screen.getByRole('button', { name: 'Inicio' }));
  const home = within(screen.getByLabelText('Inicio y proyectos'));
  expect(home.getByText('¿Qué vas a orquestar?')).toBeTruthy();
  fireEvent.click(home.getByText('Crear proyecto'));
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(home.getByText('Volver al proyecto'));
  expect(screen.queryByLabelText('Inicio y proyectos')).toBeNull();
  expect(screen.getByTestId('content')).toBe(editor);
  expect(close).not.toHaveBeenCalled();
});
