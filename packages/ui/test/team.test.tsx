// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryApi } from '../src/memoryApi';
import { TeamPanel } from '../src/shell/TeamPanel';

it('[R122.4] [R120.1] muestra las tandas, permite inspeccionar una tarea y abrir su ejecución', async () => {
  const open = vi.fn();
  render(<TeamPanel agents={[{ id: 'a', name: 'Arte' }]} notify={vi.fn()} onRun={open} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Diseña', status: 'completed', tokens: 43, messages: [],
      limits: { mode: 'auto', parallel: 1, depth: 1, tokens: 500, rounds: 2, allowed: ['a'] },
      rounds: [{ runId: 'uno', verification: { status: 'met', detail: '', forPerson: 'Aprobar color' }, status: 'succeeded', tasks: [{ id: 't1', agentId: 'a', depth: 0, dependsOn: [], task: 'Diseña' }], records: [
        { schemaVersion: 1, runId: 'uno', id: 'uno:1', taskId: 't1', seq: 1, attempt: 1, path: [], agentId: 'a', summary: 'Boceto terminado', kind: 'result', supervisor: { status: 'reviewed', messages: [{ seq: 2, text: 'Contraste suficiente', decisions: [] }], alerts: [] } },
      ] }],
    },
  })}/>);
  fireEvent.click(await screen.findByText('Arte'));
  expect(screen.getByText(/Boceto terminado/, { selector: "summary" })).toBeTruthy();
  expect(screen.getByText('Contraste suficiente')).toBeTruthy();
  expect(screen.getByText(/Aprobar color/)).toBeTruthy();
  fireEvent.click(screen.getByText('Abrir ejecución'));
  expect(open).toHaveBeenCalledWith('uno');
});

it('[R121.5] el panel sin equipo no vuelve a consultar y nunca solapa solicitudes lentas', async () => {
  vi.useFakeTimers();
  try {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const call = vi.fn(async () => { await pending; return { global: false, projects: [], chat: null }; });
    render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(call).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await pending; });
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(call).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

it('[R123.1] el mensaje se revisa como contexto dirigido sin iniciar una tarea', async () => {
  const call = vi.fn(async (_request: import('@orquestador/editor').StudioRequest) => ({ global: false, projects: [], chat: null, contextText: '' }));
  render(<TeamPanel agents={[{ id: 'design', name: 'Diseño' }]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const field = await screen.findByLabelText('Objetivo del equipo');
  fireEvent.change(field, { target: { value: 'Guarda contexto para el proyecto para Diseño: usa centímetros' } });
  fireEvent.click(screen.getByText('Revisar contexto'));
  await waitFor(() => expect((screen.getByText('Guardar contexto') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText('Guardar contexto'));
  await waitFor(() => expect(call).toHaveBeenCalledWith({ action: 'context', scope: 'project', agentId: 'design', text: 'usa centímetros', replace: false }));
  expect(call.mock.calls.some(([r]) => r.action === 'start')).toBe(false);
});

it('[R124.1] [R124.2] [R124.3] muestra ficha, actividad y miniatura de una herramienta dentro del chat', async () => {
  const api = createMemoryApi();
  api.previewMedia = vi.fn(async () => ({ ok: true as const, value: { kind: 'image' as const, path: 'mini.png', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' } }));
  render(<TeamPanel api={api} agents={[]} notify={vi.fn()} onRun={vi.fn()} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Prepara la portada', status: 'running', tokens: 29, messages: [],
      limits: { mode: 'auto', parallel: 1, depth: 1, tokens: 500, rounds: 2, allowed: ['a'] },
      rounds: [{
        runId: 'uno', status: 'running', records: [],
        tasks: [{ id: 't2', agentId: 'a', depth: 1, parent: 't1', dependsOn: ['t1'], task: 'Ilustra', profile: {
          id: 'a', name: 'Ilustrador', description: 'Arte digital', permission: 'readonly', skills: ['acuarela'], model: 'codex-default',
        } }],
        activity: { t2: { stage: 'tool', attempt: 2, tokens: 29, recent: ['Herramienta · Render'] } },
        media: [{ type: 'tool.media', nodeId: 't2', runId: 'uno', seq: 4, ts: '2026-01-01', tool: 'Render', mime: 'image/png', size: 1, mediaId: 'media1' }],
      }],
    },
  })}/>);
  expect(await screen.findByText(/Codex · predeterminado · Solo lectura/)).toBeTruthy();
  expect(screen.getByText(/Subtarea de t1/)).toBeTruthy();
  expect(screen.getByText(/Intento 2 · 29 tokens · Herramienta/)).toBeTruthy();
  const thumb = await screen.findByRole('img');
  expect(thumb.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
  expect(api.previewMedia).toHaveBeenCalledWith({ runId: 'uno', mediaId: 'media1' });
  fireEvent.click(thumb);
  expect(await screen.findByRole('dialog')).toBeTruthy();
});
