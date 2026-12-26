import { expect, it, vi } from 'vitest';
import type { RunEvent, TeamLimits } from '@orquestador/core';
import { TeamSession } from '../src';

it('[R142.2] [R122.3] [R118.1] el coordinador aclara el objetivo y delega según los resultados observados', async () => {
  const inputs: string[] = [];
  const plans = [
    { action: 'ask', message: '¿Plataforma?' },
    { action: 'work', message: 'Analizar', tasks: [{ agentId: 'dev', task: 'Investiga' }] },
    { action: 'work', message: 'Verificar', tasks: [{ agentId: 'dev', task: 'Verifica', parent: 't1' }] },
    { action: 'finish', message: 'Hecho' },
  ];
  const startTeam = vi.fn(async () => 'run' + inputs.length);
  const session = new TeamSession({
    async agents() { return [{ id: 'dev', name: 'Dev', description: '', permission: 'readonly', skills: [] }]; },
    context: async query => query.includes('Windows') ? 'Memoria específica del sistema' : 'Juego', save: async () => undefined,
    async decide(input) { inputs.push(input); return { proposal: plans.shift(), tokens: 10 }; },
    runs: {
      startTeam, pause: vi.fn(), resume: vi.fn(), cancel: vi.fn(), pending: () => [], answer: () => true,
      settled: async () => undefined,
      subscribe: async runId => ({ unsubscribe: () => undefined, backlog: [
        { type: 'agent.request', input: { text: '', files: [] }, nodeId: 't1', agentId: 'dev', task: 'Investiga', attempt: 1, runId, seq: 1 },
        { type: 'tool.called', tool: 'Render', input: {}, nodeId: 't1', runId, seq: 12 },
        { type: 'tool.media', tool: 'Render', mime: 'image/png', size: 123, mediaId: 'test-media', nodeId: 't1', runId, seq: 13 },
        { type: 'node.finished', status: 'succeeded', nodeId: 't1', output: { text: 'Hallazgo' }, runId, seq: 2 },
        { type: 'supervisor.note', nodeId: 't1', text: 'Revisar la escala', reviewed: true, files: [], runId, seq: 3 },
        { type: 'supervisor.verified', met: true, detail: '', forPerson: 'Validar color', runId, seq: 4 },
        { type: 'run.finished', status: 'succeeded', runId, seq: 5 },
      ] as RunEvent[] }),
    },
  }, 'chat','Objetivo',{ mode: 'auto', allowed: ['dev'], parallel: 1, depth: 1, rounds: 2, tokens: 200 });
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('question'));
  session.control('reply', 'Windows');
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(inputs[1]).toContain('Windows');
  expect(inputs[1]).toContain('Memoria específica del sistema');
  expect(inputs[2]).toContain('Hallazgo');
  expect(startTeam).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(startTeam.mock.calls[1])).toContain('Hallazgo');
  expect(inputs[2]).toContain('Revisar la escala');
  expect(inputs[2]).toContain('Validar color');
  expect(JSON.stringify(startTeam.mock.calls[0])).toContain('Evalúa solo las tareas de esta tanda');
  expect(JSON.stringify(startTeam.mock.calls[1])).toContain('Revisar la escala');
  expect(session.chat.rounds[0]?.activity?.['t1']?.recent).toContain('Herramienta · Render');
  expect(session.chat.rounds[0]?.media).toHaveLength(1);
  expect(inputs[2]).not.toContain('test-media');
  expect(session.chat.tokens).toBe(40);
});

type Ports = ConstructorParameters<typeof TeamSession>[0];
const limits: TeamLimits = { mode: 'guided', allowed: ['dev'], parallel: 1, depth: 1, rounds: 1, tokens: 200 };
const work = { action: 'work', important: false, message: 'Reviso', tasks: [{ agentId: 'dev', task: 'Revisa' }] };
const finish = { action: 'finish', message: 'Listo' };
const answer = { action: 'answer', message: 'Podemos usar dos enfoques.' };

function fixture(...proposals: unknown[]) {
  const inputs: string[] = [];
  const startTeam = vi.fn<Ports['runs']['startTeam']>(async () => 'run');
  const ports: Ports = {
    agents: async () => [{ id: 'dev', name: 'Dev', description: 'Programación', permission: 'readonly', skills: [] }],
    context: async () => 'Contexto del proyecto',
    save: async () => undefined,
    decide: async input => { inputs.push(input); return { proposal: proposals.shift(), tokens: 10 }; },
    runs: {
      startTeam, pause: vi.fn(), resume: vi.fn(), cancel: vi.fn(), pending: () => [], answer: vi.fn(() => true),
      settled: async () => undefined,
      subscribe: async runId => ({ unsubscribe: () => undefined, backlog: [
        { type: 'agent.request', input: { text: '', files: [] }, nodeId: 't1', agentId: 'dev', task: 'Revisa', attempt: 1, runId, seq: 1 },
        { type: 'node.finished', status: 'succeeded', nodeId: 't1', output: { text: 'Hallazgo' }, runId, seq: 2 },
        { type: 'run.finished', status: 'succeeded', runId, seq: 3 },
      ] as RunEvent[] }),
    },
  };
  return { inputs, ports, startTeam };
}

it('[R228.3] [R228.4] acredita una consulta respondida sin propagar identificadores al modelo ni al siguiente encargo', async () => {
  const { ports, inputs } = fixture({ action: 'ask', message: '¿Qué alcance?' }, answer);
  ports.context = async (_, included) => { included('m-origen'); return 'Lo anterior'; };
  const decide = ports.decide;
  ports.decide = async (...args) => ({ ...await decide(...args), resumed: inputs.length > 1 });
  const first = new TeamSession(ports, 'chat', 'Busca antecedentes', limits);
  first.start();
  await vi.waitFor(() => expect(first.chat.status).toBe('question'));
  ports.context = async (_, included) => { included('m-segunda-lectura'); return 'Lo anterior'; };
  first.control('reply', 'Todo');
  await vi.waitFor(() => expect(first.chat.status).toBe('completed'));
  expect(first.chat.recallUsage).toEqual({ coordinator: ['m-origen'] });
  expect(inputs.join('')).not.toContain('m-origen');
  expect(inputs.join('')).toContain('Lo anterior');
  const continued = new TeamSession(ports, 'chat', 'Sigue', limits, [], first.chat);
  expect(continued.chat.recallUsage).toBeUndefined();
  ports.decide = async () => { throw Error('sin conexión'); };
  continued.start();
  await vi.waitFor(() => expect(continued.chat.status).toBe('blocked'));
  expect(continued.chat.recallUsage).toBeUndefined();
});

it('[R130.1] [R130.2] distribuye el consumo de cada encargo sin duplicar la caché ni las consultas de estado', async () => {
  const { ports, inputs } = fixture(work, finish, answer);
  const decide = ports.decide;
  ports.decide = async (...args) => ({ ...await decide(...args), usage: { inputTokens: 7, cachedTokens: 5, outputTokens: 3 } });
  const subscribe = ports.runs.subscribe;
  ports.runs.subscribe = async (...args) => {
    const r = await subscribe(...args);
    const common = { runId: 'run', ts: '2026-01-01', nodeId: 't1' };
    const event = { ...common, type: 'agent.usage' as const, inputTokens: 9, outputTokens: 3, cachedTokens: 2 };
    r.backlog.splice(1, 0,
      { ...event, seq: 2 },
      { ...event, seq: 3, source: 'supervisor' },
      { ...event, nodeId: 'output', source: 'supervisor', seq: 4 },
      { ...event, seq: 5, source: 'judge' },
      { ...common, seq: 6, type: 'observer.usage', consults: 1, max: 2, inputTokens: 5, outputTokens: 1 },
    );
    return r;
  };
  const first = new TeamSession(ports, 'chat', 'Analiza', limits);
  const snapshot = { planner: { inputTokens: 7, cachedTokens: 5, outputTokens: 3 },
    agents: { inputTokens: 9, cachedTokens: 2, outputTokens: 3 }, supervisor: { inputTokens: 18, cachedTokens: 4, outputTokens: 6 },
    other: { inputTokens: 14, cachedTokens: 2, outputTokens: 4 } };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  ports.runs.settled = () => gate;
  first.start();
  await vi.waitFor(() => expect(first.run).toBe('run'));
  for (let i = 0; i < 2; i++) expect((await first.view()).chat).toMatchObject({ tokens: 64, usage: snapshot });
  expect(first.chat.tokens).toBe(10);
  release();
  await vi.waitFor(() => expect(first.chat.status).toBe('completed'));
  const saved = (await first.view()).chat;
  expect(saved).toMatchObject({ tokens: 74, usage: { ...snapshot, planner: { inputTokens: 14, cachedTokens: 10, outputTokens: 6 } } });
  expect(saved.rounds[0]?.activity?.['t1']?.tokens).toBe(12);
  expect(saved.rounds[0]?.records.filter(r => r.kind === 'usage').map(r => r.data?.['source'])).toEqual([undefined, 'supervisor', 'judge']);
  const next = new TeamSession(ports, 'chat', 'Continúa', limits, [], saved);
  next.start();
  await vi.waitFor(() => expect(next.chat.status).toBe('completed'));
  expect(next.chat.tokens).toBe(10);
  expect(next.chat.usage).toEqual({ planner: snapshot.planner });
  expect(next.chat.usageHistory).toEqual([{ through: saved.messages.length - 1, tokens: 74, usage: saved.usage }]);
  expect(inputs.at(-1)).not.toContain('cachedTokens');
});

it('[R130.1] cancelar conserva lo ya medido y no inventa el desglose de una decisión sin métricas', async () => {
  const { ports } = fixture(work);
  const session = new TeamSession(ports, 'chat', 'Analiza', limits);
  const subscribe = ports.runs.subscribe;
  ports.runs.subscribe = async (...args) => {
    const r = await subscribe(...args);
    r.backlog.splice(1, 2, { runId: 'run', seq: 2, ts: '2026-01-01', type: 'agent.usage', nodeId: 't1', inputTokens: 9, outputTokens: 4 });
    return r;
  };
  ports.runs.settled = async () => { session.control('cancel'); };
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('cancelled'));
  const { chat } = await session.view();
  expect(chat.tokens).toBe(23);
  expect(chat.usage).toEqual({ agents: { inputTokens: 9, cachedTokens: 0, outputTokens: 4 } });
});

it('[R125.3] responde a una consulta sin lanzar ejecución ni obligar a seleccionar especialistas', async () => {
  const { inputs, ports, startTeam } = fixture(answer);
  const session = new TeamSession(ports, 'chat', '¿Qué planteas?', { ...limits, allowed: [] });
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(JSON.parse(inputs[0]!)).toMatchObject({ agents: [], context: 'Contexto del proyecto' });
  expect(startTeam).not.toHaveBeenCalled();
  expect(session.chat.messages.at(-1)).toEqual({ by: 'planner', text: answer.message });
});

it('[R125.4] continúa sin heredar presupuesto, contexto temporal o tareas pendientes, aunque el hilo sea largo', async () => {
  const { ports, inputs, startTeam } = fixture(work, finish, { ...work, tasks: [{ ...work.tasks[0], dependsOn: ['t1'] }] }, finish);
  const first = new TeamSession(ports, 'chat', 'Hazlo', limits, [['*', 'Solo ahora']]);
  first.start();
  expect(() => new TeamSession(ports, 'chat', 'No aún', limits, [], first.chat)).toThrow();
  await vi.waitFor(() => expect(first.chat.status).toBe('completed'));
  expect(inputs[0]).toContain('Solo ahora');
  const saved = (await first.view()).chat;
  saved.messages.unshift(...Array.from({ length: 60 }, (_, i) => ({ by: 'user' as const, text: 'Hace mucho ' + i })));
  expect(() => new TeamSession(ports, 'otro', 'Ahora', limits, [], saved)).toThrow();
  const next = new TeamSession(ports, 'chat', 'Ahora compruébalo', limits, [], saved);
  expect(next.run).toBeUndefined();
  next.start();
  await vi.waitFor(() => expect(next.chat.status).toBe('completed'));
  expect(next.chat).toMatchObject({ tokens: 20, turnStart: 1, contexts: [] });
  expect(next.chat.messages.at(-2)?.round).toBe(1);
  expect(saved.messages.at(-1)?.text).toBe('Listo');
  expect(inputs[2]).not.toMatch(/Solo ahora|Hace mucho 0/);
  expect(JSON.parse(inputs[2]!).messages).toHaveLength(12);
  expect(inputs[2]).toContain('Hallazgo');
  expect(startTeam).toHaveBeenCalledTimes(2);
  expect(startTeam.mock.calls[1]?.[1]).toContain('Ahora compruébalo');
  expect(startTeam.mock.calls[1]?.[1]).not.toContain('Hazlo');
  expect(JSON.stringify(startTeam.mock.calls[1]?.[0])).toContain('Hallazgo');
});

it('[R125.5] descarta propuestas desactualizadas incluso si eran respuestas finales y cuenta su coste', async () => {
  const { ports, inputs, startTeam } = fixture(work, answer, answer);
  const decide = ports.decide;
  const session = new TeamSession(ports, 'chat', 'Revisa', limits);
  ports.decide = async (...args) => {
    const result = await decide(...args);
    if (inputs.length === 1) session.control('reply', 'Mejor explícame cómo');
    if (inputs.length === 2) session.control('reply', 'En dos líneas');
    return result;
  };
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(session.chat.tokens).toBe(30);
  expect(session.chat.messages.map(m => m.text)).toEqual(['Revisa', 'Mejor explícame cómo', 'En dos líneas', answer.message]);
  expect(inputs[2]).toContain('En dos líneas');
  expect(startTeam).not.toHaveBeenCalled();
});

it('[R125.4] no reanuda propuestas interrumpidas ni sobrescribe el hilo si una ejecución cancelada termina tarde', async () => {
  const { ports, startTeam } = fixture(work, answer, answer);
  const first = new TeamSession(ports, 'chat', 'Analiza', limits);
  const saves: string[] = [];
  ports.save = async chat => { saves.push(chat.goal); };
  let release!: () => void;
  ports.runs.settled = () => new Promise<void>(resolve => { release = resolve; });
  first.start();
  await vi.waitFor(() => expect(release).toBeDefined());
  first.control('cancel');
  const cancelled = (await first.view()).chat;
  expect(cancelled.rounds[0]?.status).toBe('cancelled');
  const second = new TeamSession(ports, 'chat', 'Explícame el enfoque', limits, [], cancelled);
  second.start();
  await vi.waitFor(() => expect(second.chat.status).toBe('completed'));
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(saves.at(-1)).toBe('Explícame el enfoque');
  const recovered = (await second.view()).chat;
  recovered.status = 'blocked';
  recovered.rounds[0]!.status = 'approval';
  const third = new TeamSession(ports, 'chat', 'Resúmelo', limits, [], recovered);
  third.start();
  await vi.waitFor(() => expect(third.chat.status).toBe('completed'));
  expect(third.chat.rounds[0]?.status).toBe('interrupted');
  expect(startTeam).toHaveBeenCalledTimes(1);
});

it('[R125.5] retira la aprobación anterior y replanifica también al corregir justo antes de iniciar una tarea', async () => {
  const { ports, startTeam } = fixture({ ...work, important: true }, work, answer);
  const session = new TeamSession(ports, 'chat', 'Revisa', limits);
  ports.save = async chat => { if (chat.status === 'running' && chat.messages.length === 4) session.control('reply', 'Espera'); };
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('approval'));
  expect(session.chat.messages.at(-1)?.round).toBe(0);
  session.control('reply', 'Cambia el alcance');
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(session.chat.rounds).toHaveLength(0);
  expect(session.chat.messages.every(m => m.round === undefined)).toBe(true);
  expect(startTeam).not.toHaveBeenCalled();
});

it('[R125.5] las indicaciones durante una tarea y su pausa llegan al coordinador y las respuestas al agente', async () => {
  const { ports, inputs, startTeam } = fixture(work, finish);
  const session = new TeamSession(ports, 'chat', 'Analiza', limits);
  ports.runs.settled = async () => {
    session.control('reply', 'Incluye riesgos');
    session.control('pause');
    session.control('reply', 'Y plazos');
    session.control('reply', 'Windows', 'q1');
    session.control('resume');
  };
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(startTeam).toHaveBeenCalledTimes(1);
  expect(ports.runs.answer).toHaveBeenCalledWith('run', 'q1', 'Windows');
  expect(inputs[1]).toContain('Incluye riesgos');
  expect(inputs[1]).toContain('Y plazos');
  expect(inputs[1]).not.toContain('Windows');
});

it('[R128.3] aunque un agente declare éxito no se acepta una llamada fallida ni de otro servidor', async () => {
  for (const [tool, ok, expected] of [['mcp__otro__leer',true,'blocked'],['mcp__inventario__leer',false,'blocked'],['mcp__inventario__leer',true,'completed']] as const) {
    const { ports } = fixture({ ...work, tasks: [{ agentId: 'dev', task: 'Consultar', requiredMcp: 'inventario' }] }, finish);
    const agents = ports.agents;
    ports.agents = async () => (await agents()).map(a => ({ ...a, mcp: ['inventario'] }));
    const subscribe = ports.runs.subscribe;
    ports.runs.subscribe = async (...args) => {
      const result = await subscribe(...args);
      result.backlog.splice(1, 0, { type: 'tool.result', runId: 'run', nodeId: 't1', seq: 5, tool, ok, ts: '2026-01-01' });
      return result;
    };
    const session = new TeamSession(ports, 'chat', 'Consultar', { ...limits, mode: 'auto' });
    session.start();
    await vi.waitFor(() => expect(session.chat.status).toBe(expected));
    if (expected === 'blocked') expect(session.chat.rounds[0]?.verification?.status).toBe('unmet');
  }
});

it('[R132.4] cambia de especialista tras un fallo, respeta el presupuesto y no reenvía salidas rechazadas', async () => {
  const alternate = { ...work, tasks: [{ agentId: 'aux', task: 'Contrasta la fuente', retryOf: 't1', rationale: 'La primera fuente falló' }] };
  for (const failure of ['once', 'twice', 'cancelled', 'unmet']) {
    const { ports, inputs, startTeam } = fixture(work, alternate, finish);
    const agents = ports.agents;
    ports.agents = async () => [...await agents(), { ...((await agents())[0]!), id: 'aux' }];
    const subscribe = ports.runs.subscribe;
    ports.runs.subscribe = async (...args) => {
      const current = await subscribe(...args);
      const n = startTeam.mock.calls.length;
      if (n === 1 || failure === 'twice') {
        const last = current.backlog.at(-1)!;
        if (failure === 'unmet') current.backlog.splice(2, 0, { ...last, type: 'supervisor.verified', met: false, detail: 'No coincide' } as RunEvent);
        else if (last.type === 'run.finished') {
          last.status = failure === 'cancelled' ? 'cancelled' : 'failed';
          last.reason = 'Error de fuente';
        }
      }
      return current;
    };
    const session = new TeamSession(ports, 'chat', 'Consultar', { ...limits, allowed: ['dev','aux'], rounds: 4 });
    session.start();
    const success = failure === 'once' || failure === 'unmet';
    await vi.waitFor(() => expect(session.chat.status).toBe(success ? 'completed' : 'blocked'));
    expect(startTeam.mock.calls.length).toBe(failure === 'cancelled' ? 1 : 2);
    if (failure === 'cancelled') continue;
    expect(JSON.parse(inputs[1]!).recovery.tasks[0].id).toBe('t1');
    expect(JSON.parse(inputs[1]!).records).toEqual([]);
    expect(startTeam.mock.calls[1]?.[0].nodes[1]?.agentId).toBe('aux');
    expect(startTeam.mock.calls[1]?.[2]).toBe(180);
    expect(session.chat.rounds[1]!.tasks[0]!.received).toBe('[]');
    expect(session.chat.tokens).toBe(success ? 30 : 20);
  }
});

it('[R132.6] ante un rechazo del modelo cambia a la ficha y conserva el diagnóstico para el coordinador', async () => {
  const task = { ...work.tasks[0], difficulty: 'simple', rationale: 'Extracción literal' };
  const { ports, inputs, startTeam } = fixture({ ...work, tasks: [task] }, {
    ...work, tasks: [{ ...task, retryOf: 't1', rationale: 'El modelo no está disponible' }],
  }, finish);
  const agents = ports.agents;
  ports.agents = async () => (await agents()).map(a => ({ ...a, engine: 'codex', model: 'codex-default' }));
  const subscribe = ports.runs.subscribe;
  ports.runs.subscribe = async (...args) => {
    const current = await subscribe(...args);
    if (startTeam.mock.calls.length === 1) {
      current.backlog.splice(1, 1, { type: 'error', nodeId: 't1', message: "The 'gpt-5.4-mini' model is not supported when using Codex with a ChatGPT account.", retriable: false, runId: 'run', seq: 2, ts: '2026-01-01' });
      const end = current.backlog.at(-1)!;
      if (end.type === 'run.finished') end.status = 'failed';
    }
    return current;
  };
  const chat = new TeamSession(ports, 'chat', 'Consultar', { ...limits, rounds: 2, simpleModel: 'gpt-5.4-mini' });
  chat.start();
  await vi.waitFor(() => expect(chat.chat.status).toBe('completed'));
  expect(JSON.parse(inputs[1]!).unavailableModels).toEqual(['gpt-5.4-mini']);
  expect(JSON.parse(inputs[1]!).recovery.reason).toContain('not supported');
  expect(startTeam.mock.calls.map(c => c[0].nodes[1]?.model)).toEqual(['gpt-5.4-mini', undefined]);
  expect(chat.chat.rounds[1]!.tasks[0]!.profile?.model).toBe('codex-default');
});

it('[R134.1] resuelve expresiones cerradas sin inferir intenciones ni ejecutar texto', async () => {
  const { exactArithmetic } = await import('../src/team-session');
  expect(exactArithmetic('¿Cuánto es 37 × 7?')).toBe('37 × 7 = 259');
  expect(exactArithmetic('18 / 3')).toBe('18 / 3 = 6');
  for (const input of ['4/0','4/3','3*2 y guarda','Consulta 3*2','3**5','999999999999999*20'])
    expect(exactArithmetic(input)).toBeUndefined();
});

it('[R135.3] sin máximo no corta por tokens y con máximo descuenta la coordinación', async () => {
  for (const capped of [false,true]) {
    const { ports, startTeam } = fixture(work, finish);
    const config = { ...limits, mode: 'auto' as const };
    if (!capped) delete config.tokens;
    const session = new TeamSession(ports, 'chat', 'Investiga', config);
    if (!capped) session.chat.tokens = 9_000_000;
    session.start();
    await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
    expect(startTeam.mock.calls[0]?.[2]).toBe(capped ? 190 : undefined);
    expect(session.chat.tokens).toBe(capped ? 20 : 9_000_020);
  }
});
it('[R136.1] [R136.4] corrige una sola vez, contabiliza y no lanza duplicados', async () => {
  const duplicate = { ...work, tasks: [...work.tasks, ...work.tasks] };
  for (const valid of [true,false]) {
    const { ports, inputs, startTeam } = fixture(duplicate, valid ? work : duplicate, finish);
    const session = new TeamSession(ports, 'chat', 'Investiga', { ...limits, parallel: 2 });
    session.start();
    await vi.waitFor(() => expect(session.chat.status).toBe(valid ? 'completed' : 'blocked'));
    expect(startTeam).toHaveBeenCalledTimes(valid ? 1 : 0);
    expect(JSON.parse(inputs[1]!).repair).toContain('duplicada');
    expect(session.chat.tokens).toBe(valid ? 30 : 20);
  }
});

it('[R142.3] reutiliza el dictamen sin lanzar de nuevo al especialista', async () => {
  const { ports, inputs, startTeam } = fixture(work, work, finish);
  const subscribe = ports.runs.subscribe;
  ports.runs.subscribe = async (...args) => {
    const result = await subscribe(...args);
    const runId = args[0];
    const backlog = [...result.backlog];
    backlog.splice(-1, 1,
      { type: 'supervisor.note', runId, ts: '2026-01-01T00:00:00Z', seq: 3, nodeId: 't1', text: 'Hallazgo confirmado', reviewed: true, files: [] },
      { type: 'supervisor.verified', runId, ts: '2026-01-01T00:00:00Z', seq: 4, met: true, detail: '' },
      { type: 'run.finished', runId, ts: '2026-01-01T00:00:00Z', seq: 5, status: 'succeeded' });
    return { ...result, backlog };
  };
  const session = new TeamSession(ports, 'chat', 'Investiga', { ...limits, rounds: 2 });
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(startTeam).toHaveBeenCalledTimes(1);
  expect(JSON.parse(inputs[2]!).repair).toContain('Ya se verificó t1');
  expect(session.chat.tokens).toBe(30);
});

it('[R145.1] [R145.2] [R147.1] [R147.2] conserva el estado y separa los efectos sin verificar', async () => {
  const { ports, inputs, startTeam } = fixture(work, finish, answer);
  const subscribe = ports.runs.subscribe;
  ports.runs.subscribe = async (...args) => {
    const [id] = args;
    const response = await subscribe(...args);
    response.backlog.splice(2, 0, { type: 'supervisor.verified', met: true, detail: 'OK', seq: 3, runId: id, ts: '' });
    return response;
  };
  const initial = new TeamSession(ports, 'chat', 'Analiza', limits);
  initial.start();
  await vi.waitFor(() => expect(initial.chat.status).toBe('completed'));
  expect(JSON.parse(inputs[1]!).verifications[0].state.tasks).toEqual(['t1']);
  const saved = (await initial.view()).chat;
  saved.status = 'blocked';
  const valid = saved.rounds[0]!;
  saved.rounds.push({ status: 'running', tasks: [{ ...valid.tasks[0]!, id: 't2' }],
    records: [{ ...valid.records[0]!, taskId: 't2', kind: 'artifact', summary: 'parcial' }] });
  saved.rounds.push({ status: 'succeeded', tasks: [{ ...valid.tasks[0]!, id: 't3' }],
    verification: { status: 'unverified', detail: 'Sin evaluar' }, records: [] });

  const next = new TeamSession(ports, 'chat', 'Continúa', limits, [], saved);
  next.start();
  await vi.waitFor(() => expect(next.chat.status).toBe('completed'));
  const input = JSON.parse(inputs[2]!);
  expect(input.checkpoint).toMatchObject({ verifiedRound: 0, tasks: ['t1'], pending: ['t2', 't3'] });
  expect(input.checkpoint.inspectBeforeRetry[0][2]).toBe('parcial');
  expect(input.previousTasks.map((t: { id: string }) => t.id)).toEqual(['t1']);
  expect(startTeam).toHaveBeenCalledTimes(1);
});

it('[R158.1] [R158.2] una respuesta local no gasta tokens y una corrección en curso tiene prioridad', async () => {
  for (const update of [false, true]) {
    const { ports, inputs } = fixture(answer);
    let resolve!: (value: string) => void;
    ports.lookup = () => new Promise<string>(done => { resolve = done; });
    const session = new TeamSession(ports, 'chat', '¿Qué formato?', limits);
    session.start();
    await vi.waitFor(() => expect(resolve).toBeDefined());
    if (update) session.control('reply', 'Mejor explícame los dos formatos');
    resolve('PDF');
    await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
    expect(session.chat.tokens).toBe(update ? 10 : 0);
    expect(inputs).toHaveLength(update ? 1 : 0);
    expect(session.chat.messages.at(-1)?.text).toBe(update ? answer.message : 'PDF');
  }
});

it('[R168.1] comprueba tipos sin coerción', async () => {
  const { accepts } = await import('../src/anticipated');
  const cases = { integer: 3, number: 2.5, boolean: false, string: '3', object: {}, array: [] };
  for (const [type,value] of Object.entries(cases)) {
    expect(accepts(type,value)).toBe(true);
    expect(accepts(type,null)).toBe(false);
  }
  expect(accepts('integer','3')).toBe(false);
  expect(accepts('number',Infinity)).toBe(false);
  expect(accepts('integer',Number.MAX_SAFE_INTEGER+1)).toBe(false);
  expect(accepts('object',[])).toBe(false);
});

it.each(['ok','chain','context','field','warning','alert'])('[R196.1] [R167.1] [R167.2] anticipa con registros verificados y reevalúa el cierre (%s)', async mode => {
  const next = { ...work, requires: { t1: { n: mode === 'field' ? 'string' : 'integer' } },
    tasks: [{ agentId: 'dev', task: 'Calcula', dependsOn: ['t1'], inputs: [{ taskId: 't1', outputs: ['n'] }] }] };
  const queue = mode === 'chain' ? [next, ...['t2','t3'].map(taskId => ({
    ...work, requires: { [taskId]: { n: 'integer' } },
    tasks: [{ agentId: 'dev', task: 'Contrasta ' + taskId, dependsOn: [taskId], inputs: [{ taskId, outputs: ['n'] }] }],
  }))] : [next];
  const { ports, inputs, startTeam } = fixture({ ...work, ...(mode === 'field' ? { tasks:[{...work.tasks[0],outputTypes:{n:'integer'}}] } : {}), next: queue }, finish);
  if (mode === 'context') ports.context = async () => String(inputs.length);
  let count = 0;
  ports.runs.subscribe = async runId => {
    const nodeId = 't' + ++count;
    return { unsubscribe: () => undefined, backlog: [
      { type: 'agent.request', input: { text: '', files: [] }, nodeId, agentId: 'dev', task: 'Revisa', attempt: 1, runId, seq: 1 },
      ...(mode === 'alert' ? [{ type: 'supervisor.alert', rule: 'unchecked', detail: 'Aviso', runId, seq: 1 }] : []),
      { type: 'supervisor.note', nodeId, text: 'Correcto', reviewed: true, files: [], runId, seq: 2 },
      { type: 'node.finished', status: 'succeeded', nodeId, output: { text: 'Hecho <handoff>{"outputs":{"n":37}}</handoff>' }, runId, seq: 3 },
      { type: 'supervisor.verified', met: true, detail: '', forPerson: mode === 'warning' ? 'Revisar' : '', runId, seq: 4 },
      { type: 'run.finished', status: 'succeeded', runId, seq: 5 },
    ] as RunEvent[] };
  };
  const session = new TeamSession(ports,'chat','Objetivo',{ ...limits, mode: 'auto', rounds: queue.length + 1 });
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(inputs).toHaveLength(2);
  expect(session.chat.coordination).toEqual({ decisions: 2, resumed: 0 });
  expect(startTeam).toHaveBeenCalledTimes(mode === 'chain' ? 4 : mode === 'ok' ? 2 : 1);
  if (mode === 'chain') expect(session.chat.rounds.slice(1).every(r => r.anticipated && r.tasks[0]?.received?.includes('37'))).toBe(true);
  if (mode === 'ok') {
    expect(session.chat.rounds[1]?.anticipated).toBe(true);
    expect(session.chat.rounds[1]?.tasks[0]?.received).toContain('37');
  }
});

it('[R214.3] [R171.1] anticipa una auditoría independiente y descarta la autorrevisión', async () => {
  const { anticipate } = await import('../src/anticipated');
  const { ports } = fixture();
  const agents = await ports.agents();
  const reviewer = { ...agents[0]!, id: 'audit' };
  const session = new TeamSession(ports,'chat','Objetivo',{ ...limits, allowed: ['dev','audit'], rounds: 2 });
  session.chat.rounds.push({ status: 'succeeded', verification: { status: 'met', detail: '' },
    tasks: [{ id: 't1', agentId: 'dev', task: 'Calcula', dependsOn: [], depth: 0 }],
    records: [{ schemaVersion: 1, id: 'r', runId: 'run', seq: 1, path: [], taskId: 't1', agentId: 'dev',
      attempt: 1, kind: 'result', status: 'succeeded', summary: 'Hecho', declared: { outputs: { n: 9 } },
      supervisor: { status: 'reviewed', alerts: [], messages: [{ seq: 1, text: 'ok', decisions: [] }] } }] });
  const proposal = (agentId: string) => ({ ...work, requires: { t1: { n: 'integer' } },
    tasks: [{ agentId, task: 'Audita', reviewOf: 't1', dependsOn: ['t1'], inputs: [{ taskId: 't1', outputs: ['n'] }] }] });
  expect(anticipate(proposal('audit'), session.chat, [...agents,reviewer])?.tasks[0]?.reviewOf).toBe('t1');
  expect(anticipate(proposal('dev'), session.chat, [...agents,reviewer])).toBeUndefined();
  const optional = {...proposal('audit'),tasks:[{...proposal('audit').tasks[0],unlessChecks:['sum']}]};
  const decide = () => anticipate(optional, session.chat, [...agents,reviewer]);
  const records = session.chat.rounds[0]!.records;
  records[0]!.declared!['checks'] = ['sum'];
  expect(decide()).toBeDefined();
  optional.tasks[0]!.unlessChecks = ['type:n'];
  expect(decide()).toBeDefined();
  session.chat.rounds[0]!.tasks[0]!.outputTypes = {n:'number'};
  expect(decide()).toBeDefined();
  session.chat.rounds[0]!.tasks[0]!.outputTypes = {n:'integer'};
  expect(decide()).toBeUndefined();
  optional.tasks[0]!.unlessChecks = ['sum'];
  records.push({...records[0]!,kind:'validation',status:'passed',data:{checkId:'sum'}});
  expect(decide()).toBeUndefined();
  expect(anticipate(proposal('audit'),session.chat,[...agents,reviewer])).toBeDefined();
  expect(anticipate({...optional,important:true},session.chat,[...agents,reviewer])).toBeDefined();
  session.chat.limits.profile = 'exhaustive';
  expect(decide()).toBeDefined();
});

it('[R172.1] resuelve agregados exactos y rechaza decimales, límites y órdenes mixtas', async () => {
  const { exactArithmetic } = await import('../src/team-session');
  for (const [op,n] of Object.entries({ mediana: 2, rango: 10, suma: 10, cuenta: 4, mínimo: -2, máximo: 8 }))
    expect(exactArithmetic(op + ' 8, 1, -2, 3')).toBe(op + ' de 4 enteros = ' + n);
  expect(exactArithmetic('media 3, 5')).toContain('= 4');
  for (const goal of ['media 1, 2','mediana 1, 2','suma 1,2','mínimo 2, 4 y guarda','suma '+Array(51).fill('1').join(', ')])
    expect(exactArithmetic(goal)).toBeUndefined();
});

it('[R185.1] aplica precedencia sin aproximaciones ni ejecución de texto', async () => {
  const { exactArithmetic } = await import('../src/team-session');
  expect(exactArithmetic('Calcula 3 + 4 × 5 - 8 / 2')).toContain('= 19');
  expect(exactArithmetic('-10+6*2')).toContain('= 2');
  expect(exactArithmetic('64/4/2')).toContain('= 8');
  for (const text of ['2+3/2','2+2/0','1+2+3 guarda','1+2**4','1+'.repeat(12)+'1','999999999999999*20+1'])
    expect(exactArithmetic(text)).toBeUndefined();
});

it('[R218.1] agrupa hasta cuatro niveles con precedencia y asociatividad por la izquierda', async () => {
  const { exactArithmetic } = await import('../src/team-session');
  expect(exactArithmetic('Calcula (3 + 4) × (5 - 8 ÷ 2)')).toBe('(3 + 4) × (5 - 8 ÷ 2) = 7');
  expect(exactArithmetic('¿Cuánto es 96 / (6 / 2) / 4?')).toContain('= 8');
  expect(exactArithmetic('15 - (3 - 1) - 5')).toContain('= 8');
  expect(exactArithmetic('(-3) x (2+4)')).toContain('= -18');
  expect(exactArithmetic('((((1+2))))')).toContain('= 3');
  expect(exactArithmetic('(' + Array(12).fill('1').join('+') + ')')).toContain('= 12');
  expect(exactArithmetic('(999999999999999 + 1)')).toContain('= 1000000000000000');
  expect(exactArithmetic('(1' + ' '.repeat(295) + '+2)')).toContain('= 3');
  for (const text of [
    '(((((1+2)))))', '(1' + ' '.repeat(296) + '+2)', '(1000000000000000 + 1)',
    '(' + Array(13).fill('1').join('+') + ')', '2(3+4)', '(3)(4)', '(1+2', '1+2)', '(1)', '()', '3+()',
    '(1+2)/0', '6/(2-2)', '(3/2)*2', '(999999999999999*10)/10', '1+(2**3)', '1+(2 3)',
    '(1+2); alert(3)', 'calcula (2+3) y guarda', 'delega (3+5)', '2+(3,4)',
  ]) expect(exactArithmetic(text),text).toBeUndefined();
});

it('[R218.2] solo resuelve porcentajes explícitos con enteros no negativos y sin redondeo', async () => {
  const { exactArithmetic } = await import('../src/team-session');
  expect(exactArithmetic('¿Cuánto es el 15 % de 240?')).toBe('15 % de 240 = 36');
  expect(exactArithmetic('Calcula 125% de 40')).toBe('125 % de 40 = 50');
  expect(exactArithmetic('0% de 15')).toContain('= 0');
  expect(exactArithmetic('25 % de 0')).toContain('= 0');
  for (const text of ['15% de 241','-15% de 240','15 % de -240','15,5% de 240','15% de 2.400',
    '999999999999999% de 999999999999900','15%240','15 % de 240 euros','15% de 240 + 5',
    'Pide a un agente el 15% de 240','15% de 240 y guarda']) expect(exactArithmetic(text),text).toBeUndefined();
});

it('[R218.1] [R218.2] una consulta exacta inicial evita el modelo y los seguimientos conservan su contexto', async () => {
  for (const goal of ['¿Cuánto es el 15 % de 240?', '(3 + 6) * 4']) {
    const {ports,inputs,startTeam} = fixture(answer);
    const initial = new TeamSession(ports,'chat',goal,limits);
    initial.start();
    await vi.waitFor(() => expect(initial.chat.status).toBe('completed'));
    expect(initial.chat.messages.at(-1)?.text).toContain('= 36');
    expect(initial.chat.tokens).toBe(0);
    expect(initial.chat.coordination).toBeUndefined();
    expect(inputs).toHaveLength(0);
    expect(startTeam).not.toHaveBeenCalled();
    const followUp = new TeamSession(ports,'chat',goal,limits,[],initial.chat);
    followUp.start();
    await vi.waitFor(() => expect(followUp.chat.status).toBe('completed'));
    expect(inputs).toHaveLength(1);
    expect(followUp.chat.tokens).toBe(10);
    expect(followUp.chat.messages.at(-1)?.text).toBe(answer.message);
  }
});

it('[R218.2] el cálculo local respeta una petición explícita de delegación', async () => {
  const {ports,inputs,startTeam} = fixture(work,finish);
  const session = new TeamSession(ports,'chat','Pide a Dev el 15 % de 240',limits);
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(inputs).toHaveLength(2);
  expect(startTeam).toHaveBeenCalledTimes(1);
  expect(session.chat.tokens).toBe(20);
});

it('[R196.1] anticipa más de dos pasos solo dentro del presupuesto de tandas', async () => {
  const { future } = await import('../src/anticipated');
  const next = Array.from({length: 5}, () => ({ action: 'work' }));
  expect(future({ next },5)).toEqual(next);
  expect(future({ next },4)).toEqual([]);
  expect(future({ next: [...next, next[0]] },6)).toEqual([]);
});

it('[R200.1] consulta solo el campo truncado del encargo, sin crear otra tanda ni repetir consultas', async () => {
  const { inspectOutputs } = await import('../src/chat-continuity');
  const { ports } = fixture();
  const chat = new TeamSession(ports,'chat','Objetivo',limits).chat;
  const t = { id:'t1', agentId:'dev',task:'Calcula',dependsOn:[],depth:0 };
  chat.rounds.push({ status:'succeeded',tasks:[t],records:[{schemaVersion:1,id:'r:1',seq:1,path:[],runId:'r',kind:'result',
    agentId:'dev',attempt:1,taskId:'t1',status:'succeeded',summary:'',declared:{outputs:{n:4,rest:'oculto'}}}] });
  const input = JSON.stringify({records:[{taskId:'t1',kind:'result',truncated:true}]});
  const seen = new Set<string>();
  const request = {taskId:'t1',outputs:['n']};
  expect(inspectOutputs(chat,input,request,seen)).toEqual({taskId:'t1',outputs:{n:4}});
  expect(() => inspectOutputs(chat,input,request,seen)).toThrow();
  chat.turnStart = 1;
  expect(() => inspectOutputs(chat,input,request,new Set())).toThrow();
});

it('[R201.1] las claves son efímeras y se invalidan cuando cambia la entrega', async () => {
  const { ChatKeys } = await import('../src/chat-continuity');
  const { ports } = fixture();
  const chat = new TeamSession(ports,'chat','Objetivo',limits).chat;
  const profile = { id:'dev',name:'Dev',permission:'auto' as const,engine:'codex',description:'',skills:[] };
  const t = { id:'t1', agentId:'dev',task:'Haz',dependsOn:[],depth:0, profile,received:'[]' };
  const keys = new ChatKeys();
  const first = keys.allocate(chat,[t],'same').get('t1');
  expect(first).toBeDefined();
  chat.rounds.push({ status:'succeeded',tasks:[t],records:[{schemaVersion:1,id:'r:1',seq:1,path:[],runId:'r',kind:'result',
    agentId:'dev',attempt:1,taskId:'t1',status:'succeeded',summary:''}] });
  const next = { ...t,id:'t2',continueOf:'t1' };
  expect(keys.allocate(chat,[{...next,received:'different'}],'same').get('t2')).not.toBe(first);
  expect(keys.allocate(chat,[next],'same').get('t2')).toBe(first);
  expect(keys.allocate(chat,[next],'same').get('t2')).not.toBe(first);
  expect(keys.allocate(chat,[{...next,reviewOf:'t1'}],'same').size).toBe(0);
});

it('[R202.1] distingue una corrección tras auditoría de una repetición sin discrepancia', async () => {
  const { followUpKind } = await import('../src/chat-continuity');
  const { ports } = fixture();
  const chat = new TeamSession(ports,'chat','Objetivo',limits).chat;
  const t = { id:'t1', agentId:'dev',task:'Haz',dependsOn:[],depth:0 };
  const audit = {...t,id:'t2',agentId:'qa',reviewOf:'t1'};
  const fix = {...t,id:'t3',dependsOn:['t2'],evidence:{delivered:true,files:[],uncertain:false,checks:[],failures:[]}};
  chat.rounds.push({status:'succeeded',tasks:[t],records:[]},{status:'succeeded',tasks:[audit],records:[{
    schemaVersion:1,id:'r:1',seq:1,path:[],runId:'r',kind:'result',agentId:'qa',attempt:1,taskId:'t2',status:'succeeded',summary:'',declared:{issues:['Cupo']}}]},
    {status:'succeeded',tasks:[fix],records:[]});
  expect(followUpKind(chat,fix)).toBe('correction');
  chat.rounds[1]!.records = [];
  expect(followUpKind(chat,fix)).toBe('repeat');
});

it.each([false,true])('[R209.1] [R200.1] el coordinador recibe el valor omitido bajo demanda y contabiliza la consulta sin repetir a los autores (%s)', async twice => {
  const { ports, inputs, startTeam } = fixture({ ...work, tasks:[...work.tasks,{agentId:'dev',task:'Contrasta'},...(twice?[{agentId:'dev',task:'Verifica'}]:[])] },
    { action:'inspect',taskId:'t2',outputs:['payload'] },...(twice?[{action:'inspect',taskId:'t3',outputs:['payload']}]:[]),finish);
  const payload = 'dato '.repeat(1900);
  ports.runs.subscribe = async runId => ({ unsubscribe: () => undefined, backlog: [
    ...(twice?['t1','t2','t3']:['t1','t2']).flatMap((nodeId,i) => [
      { type:'agent.request',input:{text:'',files:[]},nodeId,agentId:'dev',attempt:1,runId,seq:i*2+1 },
      { type:'node.finished',nodeId,status:'succeeded',coordinated:true,runId,seq:i*2+2,
        output:{text:'<handoff>'+JSON.stringify({outputs:{payload,small:i}})+'</handoff>',files:[]} },
    ]),
    {type:'run.finished',status:'succeeded',runId,seq:twice?7:5},
  ] as RunEvent[] });
  const session = new TeamSession(ports,'chat','Objetivo',{...limits,mode:'auto',parallel:twice?3:2,rounds:2});
  session.start();
  await vi.waitFor(() => expect(session.chat.status,session.chat.messages.at(-1)?.text).toBe('completed'));
  expect(inputs).toHaveLength(twice?4:3);
  expect(JSON.parse(inputs[1]!).records.find((r: {taskId:string}) => r.taskId === 't2').omittedOutputs).toContain('payload');
  expect(JSON.parse(inputs[2]!).inspection).toEqual({taskId:'t2',outputs:{payload}});
  if (twice) {
    expect(JSON.parse(inputs[3]!).earlierInspection).toEqual({taskId:'t2',outputs:{payload}});
    expect(JSON.parse(inputs[3]!).inspection).toEqual({taskId:'t3',outputs:{payload}});
  }
  expect(session.chat.tokens).toBe(twice?40:30);
  expect(startTeam).toHaveBeenCalledTimes(1);
});

it.each([false,true])('[R208.1] repara un cierre prematuro sin ejecutar ni acreditar tareas (%s)', async twice => {
  const { ports, inputs, startTeam } = fixture(finish, twice ? finish : answer);
  const session = new TeamSession(ports,'chat','Consulta',limits);
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe(twice ? 'question' : 'completed'));
  expect(inputs).toHaveLength(2);
  expect(JSON.parse(inputs[1]!).repair).toContain('answer');
  expect(session.chat.tokens).toBe(20);
  expect(session.chat.messages.at(-1)?.text).not.toContain('Listo');
  expect(startTeam).not.toHaveBeenCalled();
});

it('[R212.1] anticipa desde los tipos de origen y frena ante contrato incumplido', async () => {
  const { anticipate } = await import('../src/anticipated');
  const { ports } = fixture();
  const chat = new TeamSession(ports,'chat','Consulta',{...limits,rounds:2}).chat;
  const data: Record<string,unknown> = { coordinated:true };
  chat.rounds.push({status:'succeeded',verification:{by:'planner',status:'unverified',detail:''},
    tasks:[{id:'t1',agentId:'dev',task:'Cuenta',depth:0,dependsOn:[],outputTypes:{n:'integer'}}],
    records:[{schemaVersion:1,id:'r:1',runId:'r',seq:1,path:[],taskId:'t1',agentId:'dev',attempt:1,
      kind:'result',status:'succeeded',summary:'Bien',data,declared:{outputs:{n:7}}}]});
  const next = {...work,tasks:[{agentId:'dev',task:'Combina',inputs:[{taskId:'t1',outputs:['n']}]}]};
  const agents = await ports.agents();
  expect(anticipate(next,chat,agents)?.tasks[0]?.received).toContain('"n":7');
  expect(anticipate({...next,requires:null},chat,agents)).toBeUndefined();
  data['contractErrors'] = ['faltante'];
  expect(anticipate(next,chat,agents)).toBeUndefined();
});

it.each(['optional','requested','skill'])('[R214.3] [R214.2] el coordinador conserva el cierre y solo reconsidera el contraste opcional (%s)', async mode => {
  const next = {...work,tasks:[{
    agentId:'audit',task:'Contrastar',reviewOf:'t1',inputs:[{taskId:'t1',outputs:['n']}],
    ...(mode === 'requested' ? {} : {unlessChecks:['type:n']}),
    ...(mode === 'skill' ? {requiredSkill:'units'} : {}),
  }]};
  const {ports,startTeam,inputs} = fixture({...work,tasks:[{...work.tasks[0],outputTypes:{n:'integer'}}],next:[next]},finish);
  const [dev] = await ports.agents();
  ports.agents = async () => [dev!,{...dev!,id:'audit',skills:['units']}];
  let count = 0;
  ports.runs.subscribe = async runId => {
    const nodeId = 't' + ++count;
    return {unsubscribe:() => undefined,backlog:[
      {type:'agent.request',input:{text:'',files:[]},nodeId,agentId:count === 1 ? 'dev' : 'audit',task:'Prueba',attempt:1,runId,seq:1},
      {type:'node.finished',coordinated:true,status:'succeeded',nodeId,output:{text:'<handoff>{"outputs":{"n":37}}</handoff>'},runId,seq:2},
      {type:'run.finished',status:'succeeded',runId,seq:3},
    ] as RunEvent[]};
  };
  const session = new TeamSession(ports,'chat','Objetivo',{...limits,mode:'auto',rounds:2,allowed:['dev','audit']});
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(inputs).toHaveLength(2);
  expect(startTeam).toHaveBeenCalledTimes(mode === 'optional' ? 1 : 2);
  if (mode === 'optional') expect(JSON.parse(inputs[1]!).reviewOptions[0].extra[0].skill).toBe('units');
  else expect(session.chat.rounds[1]?.anticipated).toBe(true);
});

it('[R216.1] solo guarda métricas de coordinación, sin duplicar coste ni añadirlas al hilo', async () => {
  const {ports,inputs}=fixture(work,finish);
  const decide=ports.decide;
  const requestSize={ms:70,promptChars:60,systemChars:50,extra:'privado'};
  ports.decide=async (...args)=>({...await decide(...args),resumed:inputs.length===2,requestSize,
    usage:{inputTokens:12,cachedTokens:8,outputTokens:3}});
  const session=new TeamSession(ports,'chat','Objetivo',limits);
  session.start();
  await vi.waitFor(()=>expect(session.chat.status).toBe('completed'));
  const turn={ms:70,promptChars:60,systemChars:50,inputTokens:12,cachedTokens:8,outputTokens:3};
  expect(session.chat.coordination).toEqual({decisions:2,resumed:1,turns:[{...turn,resumed:false},{...turn,resumed:true}]});
  expect(session.chat.tokens).toBe(30);
  expect(inputs[1]).not.toContain('promptChars');
});
