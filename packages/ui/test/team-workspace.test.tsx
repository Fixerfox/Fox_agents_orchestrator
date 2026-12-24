// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TeamChat, TeamRound } from '@orquestador/core';
import { TeamWorkspace } from '../src/shell/TeamWorkspace';
import { createMemoryApi } from '../src/memoryApi';

const agents = [{ id: 'a', name: 'Arte' }, { id: 'b', name: 'Luz' }];
function project(): TeamChat {
  const rounds: TeamRound[] = agents.map(({id}, i) => {
    const task = 't' + (i + 1);
    const runId = 'r' + i;
    const event = { type: 'file.produced' as const, nodeId: task, path: 'escena/guia.md', ts: '2026-12-01', runId, seq: 1 };
    return {
      runId, status: i ? 'running' : 'succeeded', activity: { [task]: { stage: i ? 'working' : 'succeeded', attempt: 1, tokens: 15, recent: ['Luz frontal'] } },
      tasks: [{ id: task, agentId: id, task: 'Tarea de ' + id, depth: i, dependsOn: i ? ['t1'] : [], ...(i && { parent: 't1', inputs: [{ taskId: 't1', outputs: ['tono'] }] }) }],
      records: i ? [] : [{ schemaVersion: 1, kind: 'result', agentId: id, runId, taskId: task, id: 'rec1', seq: 2, attempt: 1, summary: 'Guía lista', path: [],
        declared: { decisions: ['Usar ámbar'] }, supervisor: { status: 'reviewed', alerts: [], messages: [] } }],
      media: [event, { ...event, seq: 2 }, ...(!i ? [
        { ...event, seq: 3, path: 'cubo.glb' },
        { ...event, seq: 4, path: 'foto.png' },
        { ...event, type: 'tool.media' as const, tool: 'visor', seq: 5, mediaId: 'm', mime: 'image/png', size: 20 },
      ] : [])],
    };
  });
  return { schemaVersion: 1, id: 'chat', goal: 'Diseñar', limits: { allowed: ['a','b'], parallel: 2, tokens: 500, mode: 'auto', depth: 2, rounds: 3 },
    messages: [], status: 'running', tokens: 99, rounds };
}
const click = (name: string) => fireEvent.click(screen.getByText(name));

it('[R133.1][R133.4][R133.6] recorre el árbol en ambos sentidos, conserva selección, dirige al agente y filtra decisiones', async () => {
  const chat = project();
  const guide = vi.fn(async () => true);
  const component = () => <TeamWorkspace chat={chat} agents={agents} pending={false} busy={false} guide={guide}>Chat</TeamWorkspace>;
  const view = render(component());
  click('Mapa de agentes');
  expect(screen.getByText('Arte · t1 · Delegación · tono')).toBeTruthy();
  click('Arte · t1 · Delegación · tono');
  chat.rounds[0]!.activity!['t1']!.tokens = 89;
  view.rerender(component());
  expect(screen.getByText(/89 tokens/)).toBeTruthy();
  click('Luz · t2 · Delegación · tono');
  fireEvent.change(screen.getByLabelText('Indicación para Luz'), { target: { value: 'Usa luces cálidas' } });
  click('Enviar a Luz');
  await waitFor(() => expect(guide).toHaveBeenCalledWith({ action: 'guide', text: 'Usa luces cálidas', taskId: 't2', chatId: 'chat', runId: 'r1' }));
  click('Decisiones');
  fireEvent.change(screen.getByLabelText('Buscar decisiones'), { target: { value: 'ámbar' } });
  expect(screen.getByText('Usar ámbar')).toBeTruthy();
  expect(screen.queryByText('Guía lista')).toBeNull();
  click('Arte · t1');
  expect(within(screen.getByLabelText('Detalle de la tarea')).getByText('Guía lista')).toBeTruthy();
});

it('[R133.2][R133.3] usa las versiones de cada paso, con archivos, imagen, herramienta y visor aislado', async () => {
  const api = createMemoryApi();
  api.previewFile = vi.fn(async ({runId, key, path}) => ({ ok: true as const, value: {
    path, source: 'run' as const, fromRunId: runId,
    ...(path.endsWith('.glb') ? { kind: 'model' as const, url: 'orq-preview://run/r0/t1/cubo.glb', format: 'glb' as const }
      : path.endsWith('.png') ? { kind: 'image' as const, dataUrl: 'data:image/png;base64,QQ==' }
      : { kind: 'text' as const, text: runId + '/' + key }),
  } }));
  api.previewMedia = vi.fn(async () => ({ ok: true as const, value: { kind: 'image' as const, path: 'foto.png', dataUrl: 'data:image/png;base64,Qg==' } }));
  const view = render(<TeamWorkspace chat={project()} agents={agents} api={api} guide={vi.fn()} pending={false} busy={false}>Chat</TeamWorkspace>);
  click('Archivos');
  expect(await screen.findByText('r1/t2')).toBeTruthy();
  expect(screen.getByText('2 versiones')).toBeTruthy();
  click('Comparar versiones');
  expect(await screen.findByText('r0/t1')).toBeTruthy();
  expect(screen.getByText('r1/t2')).toBeTruthy();
  click('cubo.glb');
  await waitFor(() => expect(view.container.querySelector('iframe')?.getAttribute('sandbox')).toBe('allow-scripts'));
  click('foto.png');
  expect(await screen.findByRole('img')).toBeTruthy();
  click('visor · imagen 5');
  await waitFor(() => expect(api.previewMedia).toHaveBeenCalledWith({runId: 'r0', mediaId: 'm'}));
});

it('[R133.3] evita presentar el archivo vivo como una copia antigua', async () => {
  const api = createMemoryApi();
  api.previewFile = async ({path}) => ({ ok: true, value: { path, kind: 'text', source: 'live', text: 'ACTUAL' } });
  render(<TeamWorkspace chat={project()} agents={agents} api={api} guide={vi.fn()} pending={false} busy={false}>Chat</TeamWorkspace>);
  click('Archivos');
  expect(await screen.findByText('ACTUAL')).toBeTruthy();
  click('Comparar versiones');
  await waitFor(() => expect(screen.getAllByText(/No hay una copia confirmada/)).toHaveLength(2));
  expect(screen.queryByText('ACTUAL')).toBeNull();
});
