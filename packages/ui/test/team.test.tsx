// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  expect(screen.queryByRole('button', { name: /Desglosar consumo/ })).toBeNull();
  expect(screen.getByText(/Boceto terminado/, { selector: "summary" })).toBeTruthy();
  expect(screen.getByText('Contraste suficiente')).toBeTruthy();
  expect(screen.getByText(/Aprobar color/)).toBeTruthy();
  fireEvent.click(screen.getByText('Abrir ejecución'));
  expect(open).toHaveBeenCalledWith('uno');
});

it('[R130.2] desglosa las lecturas de caché en la entrada y conserva el bruto del presupuesto', async () => {
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Calcula', status: 'completed', tokens: 107, messages: [], rounds: [],
      limits: { mode: 'auto', parallel: 1, depth: 1, tokens: 500, rounds: 2, allowed: [] },
      usage: { planner: { inputTokens: 20, cachedTokens: 5, outputTokens: 1 },
        agents: { inputTokens: 50, cachedTokens: 40, outputTokens: 10 },
        supervisor: { inputTokens: 15, cachedTokens: 5, outputTokens: 4 } },
    },
  })}/>);
  fireEvent.click(await screen.findByRole('button', { name: /Desglosar consumo/ }));
  const detail = within(screen.getByLabelText('Consumo del encargo'));
  expect(detail.getByText('107 tokens')).toBeTruthy();
  expect(detail.getByText('50 de caché')).toBeTruthy();
  expect(detail.getByText('7 sin desglose')).toBeTruthy();
  expect(detail.getByText('Supervisión')).toBeTruthy();
  expect(detail.queryByText('Otras consultas')).toBeNull();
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
  const field = await screen.findByLabelText('Mensaje al orquestador');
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

it('[R135.1] [R125.2] envío directo con Intro y continuación del hilo sin exigir agentes ni ajuste de modos', async () => {
  const limits = { mode: 'guided' as const, parallel: 3, depth: 2, rounds: 5, allowed: [] };
  const chat = { schemaVersion: 1 as const, id: 'mismo', goal: '¿Qué sabes?', status: 'completed' as const, tokens: 10, limits, rounds: [],
    messages: [{ by: 'user' as const, text: '¿Qué sabes?' }, { by: 'planner' as const, text: 'Tengo el **contexto**.' }] };
  const call = vi.fn(async (request: import('@orquestador/editor').StudioRequest) => ({
    projects: [], global: false, chat: request.action === 'start' ? chat : null,
  }));
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const editor = await screen.findByLabelText('Mensaje al orquestador');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.change(editor, { target: { value: '¿Qué sabes?' } });
  expect(fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true })).toBe(true);
  expect(call).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(editor, { key: 'Enter' });
  expect(await screen.findByText('contexto', {selector: 'strong'})).toBeTruthy();
  expect(call).toHaveBeenCalledWith({ action: 'start', goal: '¿Qué sabes?', limits });
  expect(screen.getByLabelText('Mensaje al orquestador')).toBe(editor);
  fireEvent.change(editor, { target: { value: '¿Y ahora?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() => expect(call).toHaveBeenCalledWith({ action: 'start', goal: '¿Y ahora?', limits, chatId: 'mismo' }));
  fireEvent.click(screen.getByText('Nuevo chat'));
  expect(screen.queryByText('contexto', {selector: 'strong'})).toBeNull();
});

it('[R125.2] [R125.5] intercala llamadas, resultados y mensajes y separa una indicación de la respuesta al agente', async () => {
  const call = vi.fn(async (_request: import('@orquestador/editor').StudioRequest): Promise<import('@orquestador/editor').StudioView> => ({
    projects: [], global: false,
    pending: [{ questionId: 'q1', nodeId: 't2', nodePath: [], text: '¿Qué color?' }],
    chat: {
      schemaVersion: 1, id: 'chat', goal: 'Ilustra', status: 'running', tokens: 111,
      limits: { mode: 'guided', parallel: 2, depth: 1, tokens: 2000, rounds: 4, allowed: ['dis', 'art'] },
      messages: [{ by: 'user', text: 'Prepara el diseño.' }, { by: 'planner', text: 'Voy a repartirlo.', round: 0 }, { by: 'user', text: 'Sin fondo.' }],
      rounds: [{ status: 'running', runId: 'uno', tasks: [
        { id: 't1', depth: 0, agentId: 'dis', task: 'Boceto', dependsOn: [] },
        { id: 't2', depth: 0, agentId: 'art', task: 'Paleta', dependsOn: [] },
      ], records: [
        { schemaVersion: 1, runId: 'uno', id: 'uno:1', taskId: 't1', seq: 1, attempt: 1, path: [], agentId: 'dis', summary: '**Tres iconos**', kind: 'result', status: 'succeeded' },
      ] }],
    },
  }));
  render(<TeamPanel agents={[{ id: 'dis', name: 'Diseño' }, { id: 'art', name: 'Ilustración' }]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  const editor = await screen.findByLabelText('Mensaje al orquestador');
  expect(screen.getByText(/2 tareas · 1 completada · 1 pregunta/)).toBeTruthy();
  expect(screen.queryByText(/2 en paralelo/)).toBeNull();
  const timeline = screen.getByRole('log').textContent!;
  expect(screen.getByText('Tres iconos').closest('.orq-thread-outcome .orq-md')).toBeTruthy();
  expect(timeline.indexOf('Voy a repartirlo.')).toBeLessThan(timeline.indexOf('Tres iconos'));
  expect(timeline.indexOf('Tres iconos')).toBeLessThan(timeline.indexOf('Sin fondo.'));
  fireEvent.change(editor, { target: { value: 'Añade variantes' } });
  fireEvent.change(screen.getByLabelText('Respuesta para Ilustración'), { target: { value: 'Azul' } });
  fireEvent.click(screen.getByText('Responder al agente'));
  await waitFor(() => expect(call).toHaveBeenCalledWith({ action: 'reply', chatId: 'chat', text: 'Azul', questionId: 'q1' }));
  fireEvent.keyDown(editor, { key: 'Enter' });
  await waitFor(() => expect(call).toHaveBeenCalledWith({ action: 'reply', chatId: 'chat', text: 'Añade variantes' }));
});

function renderSessions(active: boolean) {
  const limits = { mode: 'guided' as const, parallel: 3, depth: 2, rounds: 5, tokens: 200000, allowed: [] };
  const chats = [
    { id: 'primera', updatedAt: '2026-01-15T12:15:00Z', title: 'Entrega de hoy', status: 'completed' as const },
    { id: 'anterior', updatedAt: '2026-01-14T11:00:00Z', title: 'Sesión anterior', status: 'blocked' as const },
  ];
  const call = vi.fn(async (request: import('@orquestador/editor').StudioRequest): Promise<import('@orquestador/editor').StudioView> => {
    const base = { projects: [], global: false };
    if (request.action === 'history') return { ...base, chats };
    const previous = request.action === 'selectChat';
    return { ...base, chat: {
      schemaVersion: 1, id: previous ? 'anterior' : 'primera', status: active ? 'running' : previous ? 'blocked' : 'completed',
      tokens: 4, limits, rounds: [], goal: '¿Qué hay?',
      messages: [{ by: 'planner', text: previous ? 'Borrador recuperado' : 'Respuesta original' }],
    } };
  });
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  return call;
}

it('[R126.2] identifica la conversación actual, selecciona una anterior y permite continuarla', async () => {
  const call = renderSessions(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Conversaciones' }));
  expect((await screen.findByText('Entrega de hoy')).closest('button')?.getAttribute('aria-current')).toBe('true');
  expect(screen.getByText('anterior').closest('li')?.querySelector('time')?.dateTime).toBe('2026-01-14T11:00:00Z');
  fireEvent.click(screen.getByText('Sesión anterior'));
  expect(await screen.findByText('Borrador recuperado')).toBeTruthy();
  expect(screen.queryByText('Respuesta original')).toBeNull();
  expect(call).toHaveBeenCalledWith({ action: 'selectChat', id: 'anterior' });
  expect(call.mock.calls.some(([r]) => r.action === 'start')).toBe(false);
  fireEvent.change(screen.getByLabelText('Mensaje al orquestador'), { target: { value: 'Continúa' } });
  fireEvent.click(screen.getByText('Enviar'));
  await waitFor(() => expect(call).toHaveBeenCalledWith(expect.objectContaining({ action: 'start', chatId: 'anterior', goal: 'Continúa' })));
});

it('[R126.2] consulta sesiones sin cambiar de hilo mientras haya trabajo activo', async () => {
  const call = renderSessions(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Conversaciones' }));
  const target = await screen.findByText('Sesión anterior');
  expect(target.closest('button')?.disabled).toBe(true);
  expect(screen.getByText('Nuevo chat').closest('button')?.disabled).toBe(true);
  expect(screen.getByText(/Termina o cancela el trabajo/)).toBeTruthy();
  fireEvent.click(target);
  expect(call.mock.calls.some(([r]) => r.action === 'selectChat')).toBe(false);
});

it('[R123.1] [R125.5] explica que el contexto del encargo no puede cambiar durante una tarea activa', async () => {
  renderSessions(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Contexto' }));
  expect(screen.getByText(/espera a que el orquestador te pregunte/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Duración del contexto'), { target: { value: 'project' } });
  expect(screen.getByText(/siguientes flujos y tandas de este proyecto/)).toBeTruthy();
});

const delivery = '[{"taskId":"t1", "kind":"result", "declared":{"outputs":{"defensa":86},"pending":["Teclado"],"risks":["Carga"]}, "truncated":true, "supervisor":{"status":"reviewed","alerts":[{"detail":"Revisar el límite"}]}}]';

function renderDelivery(phase: 'approval' | 'completed', received = delivery) {
  const agent = {
    id: 'validator', name: 'Verificación', description: 'Verificar cálculos', permission: 'readonly' as const,
    skills: [], mcp: ['calc'], servers: [{ id: 'calc', name: 'Calculadora', description: 'Cálculo' }],
  };
  const task = {
    id: 't3', depth: 0, agentId: agent.id, task: 'Verifica valores', dependsOn: ['t1','t2'], profile: agent,
    temporary: { name: 'Revisor de fórmulas', instructions: 'Comprueba la fórmula una vez.' },
    received, requiredMcp: 'calc', outputTypes: { valid: 'boolean' as const },
  };
  render(<TeamPanel agents={[agent, { id: 'a', name: 'Fortaleza' }]} notify={vi.fn()} onRun={vi.fn()} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Calcula', status: phase, tokens: 10, messages: [],
      limits: { mode: 'guided', parallel: 2, depth: 1, tokens: 500, rounds: 2, allowed: ['a','b',agent.id] },
      rounds: [
        { runId: 'primera', status: 'succeeded', tasks: [
          { id: 't1', depth: 0, agentId: 'a', task: 'Defensa', dependsOn: [] },
          { id: 't2', depth: 0, agentId: 'b', task: 'Ataque', dependsOn: [] },
        ], records: [
          { schemaVersion: 1, runId: 'primera', id: 'primera:1', taskId: 't2', seq: 1, attempt: 1, path: [], agentId: 'b', summary: 'Dato omitido', kind: 'result' },
        ] },
        { status: phase === 'approval' ? 'approval' : 'succeeded', tasks: [task], records: phase === 'approval' ? [] : [
          { schemaVersion: 1, runId: 'segunda', id: 'segunda:1', taskId: 't3', seq: 1, attempt: 1, path: [], agentId: agent.id, summary: 'mcp__calc__check', kind: 'action' },
        ], ...(phase === 'completed' && { runId: 'segunda' }) },
      ],
    },
  })}/>);
}

it('[R198.1] [R199.1] [R127.3] solo muestra los campos y avisos entregados al destinatario, con acceso al JSON exacto', async () => {
  renderDelivery('completed');
  fireEvent.click(await screen.findByText('Revisor de fórmulas'));
  const details = screen.getByLabelText('Datos recibidos');
  expect(within(details).getByText('Fortaleza · t1')).toBeTruthy();
  expect(screen.getByText('Campos requeridos · valid')).toBeTruthy();
  expect(within(details).getByText('Riesgos').parentElement?.textContent).toContain('Carga');
  expect(within(details).getByText('Comprobaciones pendientes').parentElement?.textContent).toContain('Teclado');
  expect(within(details).getByText('defensa').parentElement?.textContent).toContain('86');
  expect(within(details).getByText(/recortada por el límite/)).toBeTruthy();
  expect(within(details).getByText(/Revisar el límite/, { selector: 'p' })).toBeTruthy();
  expect(details.textContent).not.toContain('Dato omitido');
  expect(screen.queryByText('Antecedentes estimados')).toBeNull();
  fireEvent.click(within(details).getByText('Ver JSON exacto'));
  expect(details.querySelector('pre')?.textContent).toBe(delivery);
});

it('[R127.3] una entrega vacía prevalece sobre las dependencias de la tarea', async () => {
  renderDelivery('completed', '[]');
  fireEvent.click(await screen.findByText('Revisor de fórmulas'));
  expect(screen.getByText('Sin registros de otros agentes.')).toBeTruthy();
  expect(screen.queryByText('Antecedentes estimados')).toBeNull();
});

it('[R128.1] [R128.4] antes de aprobar se ven nombre temporal, agente base, instrucciones y MCP habilitado', async () => {
  renderDelivery('approval');
  expect(await screen.findByText('Aprobar tanda')).toBeTruthy();
  expect(screen.getByText('Revisor de fórmulas')).toBeTruthy();
  expect(screen.getByText(/Agente base · Verificación/)).toBeTruthy();
  expect(screen.getByText(/Comprueba la fórmula una vez/)).toBeTruthy();
  expect(screen.getByText('MCP solicitado · Calculadora (calc)')).toBeTruthy();
  fireEvent.click(screen.getByText('Revisor de fórmulas'));
  expect(screen.getByLabelText('Entrega prevista')).toBeTruthy();
  fireEvent.click(screen.getByText('Revisor de fórmulas'));
  fireEvent.click(screen.getByText('Equipo y permisos'));
  expect(screen.getByText('MCP habilitados · Calculadora (calc)')).toBeTruthy();
});

it('[R128.3] [R128.4] distingue el servidor pedido de la herramienta y evita exportar el especialista temporal', async () => {
  renderDelivery('completed');
  expect(await screen.findByText('MCP solicitado · Calculadora (calc)')).toBeTruthy();
  expect(screen.getByText('Herramientas · mcp__calc__check')).toBeTruthy();
  expect(screen.queryByText('Guardar flujo')).toBeNull();
  expect(screen.getByText(/no se puede guardar como flujo/)).toBeTruthy();
});

it('[R131.5] consulta, busca, pausa y olvida desde el panel de recuerdos', async () => {
  const item = { id: 'm1', kind: 'resource' as const, file: 'arte/atlas.png', text: 'Escudos', agentId: 'arte', at: '2026-12-01', source: 'r' };
  const recall = { enabled: true, items: [item] };
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={async request => {
    if (request.action === 'recall') {
      if (request.enabled !== undefined) recall.enabled = request.enabled;
      if (request.forget === item.id) recall.items = [];
    }
    return { projects: [], global: false, recall: structuredClone(recall) };
  }}/>);
  fireEvent.click(await screen.findByText('Memoria'));
  expect(await screen.findByText('arte/atlas.png')).toBeTruthy();
  const search = screen.getByLabelText('Buscar recuerdos');
  fireEvent.change(search, { target: { value: 'música' } });
  expect(screen.queryByText('Escudos')).toBeNull();
  fireEvent.change(search, { target: { value: 'atlas' } });
  fireEvent.click(screen.getByLabelText('Recordar automáticamente'));
  expect(await screen.findByText(/En pausa/)).toBeTruthy();
  fireEvent.click(screen.getByText('Olvidar'));
  await waitFor(() => expect(screen.queryByText('Escudos')).toBeNull());
});

it('[R132.5] el equipo elige modelos del motor y muestra por qué se pidió otra opinión', async () => {
  const agent = { id: 'a', name: 'Arte', engine: 'codex', model: 'gpt-5.4' };
  render(<TeamPanel agents={[agent]} notify={vi.fn()} onRun={vi.fn()} call={async () => ({
    projects: [], global: false, chat: {
      schemaVersion: 1, id: 'chat', goal: 'Revisa', status: 'completed', tokens: 10, messages: [],
      limits: { mode: 'auto', parallel: 1, depth: 1, tokens: 100, rounds: 2, allowed: ['a'] },
      rounds: [{ status: 'succeeded', records: [], tasks: [{ agentId: 'a', id: 't2', depth: 0, dependsOn: ['t1'],
        reviewOf: 't1', rationale: 'Hay mediciones contradictorias', difficulty: 'complex', task: 'Contrasta' }] }],
    },
  })}/>);
  expect(await screen.findByText(/Segunda opinión sobre/)).toBeTruthy();
  expect(screen.getByText('Hay mediciones contradictorias')).toBeTruthy();
  fireEvent.click(screen.getByText('Equipo y permisos'));
  fireEvent.click(screen.getByText('Modelos por dificultad'));
  const model = screen.getByLabelText('Tareas sencillas') as HTMLSelectElement;
  expect(model.textContent).not.toContain('Claude');
  fireEvent.change(model, { target: { value: 'gpt-5.4-mini' } });
  expect(model.value).toBe('gpt-5.4-mini');
});

it('[R135.1] deja el tope vacío por defecto y permite ponerlo y quitarlo', async () => {
  const call = vi.fn(async () => ({ projects: [], global: false, chat: null }));
  render(<TeamPanel agents={[]} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  fireEvent.click(await screen.findByText('Equipo y permisos'));
  fireEvent.click(screen.getByText('Límites por encargo'));
  const box = screen.getByPlaceholderText('Sin límite') as HTMLInputElement;
  expect(box.value).toBe('');
  fireEvent.change(box, { target: { value: '550000' } });
  expect(box.value).toBe('550000');
  fireEvent.change(box, { target: { value: '' } });
  expect(box.value).toBe('');
});
