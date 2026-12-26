// @vitest-environment jsdom
import './setup';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { RecallIndex, TeamChat } from '@orquestador/core';
import type { StudioRequest, StudioView } from '@orquestador/editor';
import { TeamPanel } from '../src/shell/TeamPanel';

const thread = (id: string, status: TeamChat['status'] = 'completed'): TeamChat => ({
  schemaVersion: 1, id, status, goal: 'Encargo de ' + id, tokens: 0, messages: [], rounds: [],
  limits: { mode: 'guided', parallel: 3, depth: 2, rounds: 5, allowed: [] },
});
const base: StudioView = { global: false, projects: [] };
const histories: StudioView['chats'] = Array.from({ length: 30 }, (_, i) => ({
  id: 'h' + i, status: i === 1 ? 'blocked' : 'completed', title: i > 27 ? 'Revisión técnica' : 'Tema ' + i,
  updatedAt: new Date(2026, 11, 30 - i).toISOString(),
}));
const input = () => screen.getByLabelText<HTMLTextAreaElement>('Mensaje al orquestador');
const write = (value: string) => fireEvent.change(input(), { target: { value } });
const region = (name: string) => within(screen.getByRole('region', { name }));
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
async function history() {
  fireEvent.click(await screen.findByRole('button', { name: 'Conversaciones' }));
  await screen.findByText('Tema 0');
}
function fixture(data: Partial<StudioView> = {}) {
  const onRun = vi.fn();
  let selected = data.chat ?? thread('h0');
  const call = vi.fn(async (r: StudioRequest) => {
    if (r.action === 'selectChat') {
      if (r.id === 'missing') return;
      selected = thread(r.id);
    }
    return { ...base, chats: histories, ...data, chat: selected };
  });
  const open = (project: string) => render(<TeamPanel projectId={project} projectName={project} call={call} onRun={onRun} agents={[]} notify={vi.fn()}/>);
  return { open, call, onRun };
}

it('[R227.1] [R227.2] busca entre treinta conversaciones y conserva fecha, detalle e identidad de cada coincidencia', async () => {
  const { open, call } = fixture();
  open('Aurora');
  await history();
  expect(screen.getByText('Proyecto · Aurora')).toBeTruthy();
  expect(region('Pendientes').getByText('Tema 1')).toBeTruthy();
  expect(region('Recientes').getAllByRole('listitem')).toHaveLength(29);
  const query = screen.getByLabelText('Buscar conversaciones');
  fireEvent.change(query, { target: { value: '  REVISION TECNICA ' } });
  const found = region('Recientes').getAllByRole('listitem');
  expect(found.map(li => li.querySelector('code')?.textContent)).toEqual(['h28', 'h29']);
  expect(found[0]!.querySelector('time')?.dateTime).toBe(histories[28]!.updatedAt);
  fireEvent.change(query, { target: { value: 'inventario' } });
  expect(screen.getByText('No hay conversaciones con ese título.')).toBeTruthy();
  expect(call.mock.calls.filter(([r]) => r.action === 'history')).toHaveLength(1);
});

it('[R227.2] [R227.3] la pregunta del agente prevalece sobre la instantánea sin perder la marca de borrador', async () => {
  const { open, call } = fixture({ chat: thread('h0', 'running'), pending: [
    { questionId: 'pregunta', text: '¿Tarifa?', nodePath: [], nodeId: 't1' },
  ] });
  open('Aurora');
  await screen.findByText('¿Tarifa?');
  write('Mi indicación privada');
  await history();
  const selected = region('Pendientes').getByText('Tema 0').closest('button')!;
  expect(selected.getAttribute('aria-current')).toBe('true');
  expect(selected.textContent).toContain('Necesita una respuesta');
  expect(selected.textContent).toContain('Borrador');
  expect(screen.queryByRole('region', { name: 'Borradores' })).toBeNull();
  expect(region('Recientes').getByText('Tema 2').closest('button')?.disabled).toBe(true);
  expect(call.mock.calls.every(([r]) => r.action === 'history' || r.action === 'team')).toBe(true);
});

it('[R227.3] recupera borradores del primer mensaje y del hilo sin exponer texto ni mezclar proyectos homónimos', async () => {
  const { open, call } = fixture();
  const aurora = open('Aurora');
  fireEvent.click(await screen.findByText('Nuevo chat'));
  write('Primer mensaje privado');
  await history();
  fireEvent.click(screen.getByText('Tema 0'));
  await waitFor(() => expect(input().value).toBe(''));
  write('Texto reservado');
  input().setSelectionRange(1, 4);
  await history();
  const drafts = region('Borradores');
  expect(drafts.getAllByRole('listitem')).toHaveLength(2);
  expect(drafts.queryByText(/reservado|privado/)).toBeNull();
  fireEvent.click(drafts.getByText('Nuevo chat'));
  expect(input().value).toBe('Primer mensaje privado');
  await history();
  fireEvent.click(region('Borradores').getByText('Tema 0'));
  await waitFor(() => expect(input().value).toBe('Texto reservado'));
  expect([input().selectionStart, input().selectionEnd]).toEqual([1, 4]);
  aurora.unmount();
  open('Isla');
  await history();
  expect(input().value).toBe('');
  expect(screen.queryByRole('region', { name: 'Borradores' })).toBeNull();
  expect(JSON.stringify(call.mock.calls)).not.toMatch(/reservado|privado/);
});

it('[R227.1] separa historial vacío de fallo de lectura', async () => {
  const empty = fixture({ chats: [] }).open('Aurora');
  fireEvent.click(await screen.findByText('Conversaciones'));
  expect(await screen.findByText(/al enviar el primer mensaje/)).toBeTruthy();
  empty.unmount();
  fixture({ chats: undefined }).open('Isla');
  fireEvent.click(await screen.findByText('Conversaciones'));
  expect(await screen.findByText(/No se pudo cargar el historial/)).toBeTruthy();
});

const origin = { at: '2026-11-30', source: 'h1' };
const recall: RecallIndex = { enabled: true, items: [
  { ...origin, id: 'a', kind: 'preference', text: 'Formato CSV', version: 2 },
  { ...origin, id: 'b', kind: 'preference', text: 'Formato PDF', supersededBy: 'a', version: 1, replacementReason: 'Nueva decisión' },
  { ...origin, id: 'c', kind: 'resource', text: 'Formato de la tabla', file: 'datos.csv', stale: true, source: 'run' },
  { ...origin, id: 'd', kind: 'procedure', text: 'Validar los datos', control: 'datos', source: 'r2', origins: ['r1','r2'] },
  { ...origin, id: 'e', kind: 'decision', text: 'Acuerdo de la tarea', source: 'r3', agentId: 'logistica', taskId: 't1' },
  { ...origin, id: 'f', kind: 'conversation', text: 'Último plan', source: 'h0' },
  { ...origin, id: 'g', kind: 'decision', text: 'Acuerdo de la persona', source: 'missing' },
] };
const item = (text: string) => within(screen.getByText(text).closest('article')!);
async function memory() {
  fireEvent.click(await screen.findByText('Memoria'));
  await screen.findByText('Formato CSV');
}
it('[R228.1] [R228.3] distingue estado, motivo, búsqueda y uso real del recuerdo en el encargo abierto', async () => {
  fixture({ recall, chat: { ...thread('h0'), recallUsage: { coordinator: ['a'] } } }).open('Aurora');
  await memory();
  const filter = screen.getByLabelText('Estado de los recuerdos');
  fireEvent.change(screen.getByLabelText('Buscar recuerdos'), { target: { value: 'fórmato' } });
  fireEvent.change(filter, { target: { value: 'active' } });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(item('Formato CSV').getByText(/Incluido en el contexto de coordinación/)).toBeTruthy();
  fireEvent.change(filter, { target: { value: 'replaced' } });
  expect(screen.getByText('Nueva decisión')).toBeTruthy();
  expect(screen.queryByText(/Incluido en el contexto/)).toBeNull();
  fireEvent.change(filter, { target: { value: 'excluded' } });
  expect(screen.getByText(/Archivo cambiado o no disponible/)).toBeTruthy();
  expect(screen.getByText('datos.csv')).toBeTruthy();
  expect(screen.getAllByRole('article')).toHaveLength(1);
});

it('[R228.2] [R228.3] abre la ejecución, otras fuentes y el chat original preservando el borrador ante errores', async () => {
  const { open, onRun, call } = fixture({ recall, chat: { ...thread('h0'), recallUsage: { local: 'a' } } });
  open('Aurora');
  await screen.findByText('Memoria');
  write('Mi nota');
  await memory();
  expect(item('Formato CSV').getByText(/Usado en la respuesta local/)).toBeTruthy();
  fireEvent.click(item('Acuerdo de la tarea').getByText('Abrir ejecución'));
  fireEvent.click(item('Validar los datos').getByText('Procedencia'));
  fireEvent.click(item('Validar los datos').getByText('Ejecución · r1'));
  expect(onRun.mock.calls).toEqual([['r3'], ['r1']]);
  fireEvent.click(item('Último plan').getByText('Volver a esta conversación'));
  expect(input().value).toBe('Mi nota');
  expect(call).not.toHaveBeenCalledWith({ action: 'selectChat', id: 'h0' });
  await memory();
  fireEvent.click(item('Acuerdo de la persona').getByText('Abrir conversación'));
  await waitFor(() => expect(item('Formato CSV').getByText('Abrir conversación').closest('button')?.disabled).toBe(false));
  expect(input().value).toBe('Mi nota');
  fireEvent.click(item('Formato CSV').getByText('Abrir conversación'));
  await waitFor(() => expect(input().value).toBe(''));
  expect(call).toHaveBeenCalledWith({ action: 'selectChat', id: 'h1' });
  await memory();
  expect(screen.queryByText(/Usado en la respuesta local/)).toBeNull();
  fireEvent.click(item('Último plan').getByText('Abrir conversación'));
  await waitFor(() => expect(input().value).toBe('Mi nota'));
});

it('[R228.1] [R228.2] una pausa excluye los recuerdos y un encargo activo impide cambiar de conversación', async () => {
  fixture({ recall: { ...recall, enabled: false }, chat: thread('h0', 'running') }).open('Aurora');
  await memory();
  expect(item('Formato CSV').getByText('Memoria en pausa')).toBeTruthy();
  expect(item('Formato PDF').getByText('Nueva decisión')).toBeTruthy();
  expect(item('Formato CSV').getByText('Abrir conversación').closest('button')?.disabled).toBe(true);
  expect(button('Volver a esta conversación').disabled).toBe(false);
  expect(screen.queryByText(/Incluido en el contexto/)).toBeNull();
});
