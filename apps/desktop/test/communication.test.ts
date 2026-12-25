import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { defaultSettings, newAgent, type WorkRecord } from '@orquestador/core';
import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import { SettingsStore, Studio } from '@orquestador/store';
import { composeOrchestrator } from '../src/main/composition';
import { DesktopHandlers } from '../src/main/handlers';

it('[R206.3] [R129.8] [R127.5] [R130.1] Codex recibe solo la entrega elegida de otra sesión, sin repetir agentes ni mezclar ramas', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-communication-'));
  const prompts: { id: string; user: string; system: string }[] = [];
  const planners: string[] = [];
  const deliveries = {
    arsenal: { summary: 'Resumen exclusivo A', outputs: { attack: 90, privateNote: 'DATO-INTERNO-A' }, constraints: ['Límite exclusivo A'] },
    fortaleza: { summary: 'Resumen exclusivo B', outputs: { defense: 86, privateNote: 'DATO-INTERNO-B' } },
    balance: { summary: 'Ataque doble', outputs: { total: 180 } },
  };
  const firstGoal = 'Calcula dos indicadores independientes';
  const laterGoal = 'Duplica únicamente el ataque';
  const create = () => new DesktopHandlers({
    studio: new Studio(join(dir, 'studio')),
    settings: new SettingsStore(join(dir, 'settings')),
    pickFolder: async () => join(dir, 'proyecto'),
    push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      planners.push(String(prompt));
      const { goal, tasks } = JSON.parse(String(prompt));
      const next = goal === firstGoal
        ? [{ agentId: 'arsenal', task: 'TAREA-ALFA' }, { agentId: 'fortaleza', task: 'TAREA-BETA' }]
        : [{ agentId: 'balance', task: 'TAREA-GAMMA', inputs: [{ taskId: 't1', outputs: ['attack'] }] }];
      const plan = tasks.length ? { action: 'finish', message: 'Completado' } : { action: 'work', message: 'Reparto', tasks: next };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(plan),
        usage: { input_tokens: 11, output_tokens: 2, cache_read_input_tokens: 8 } };
    },
    createOrchestrator: ctx => composeOrchestrator(ctx,
      async function* () { yield { type: 'result', subtype: 'error', result: 'Motor equivocado' }; },
      async function* ({ prompt, options }) {
        const user = String(prompt);
        const system = JSON.stringify(options.systemPrompt);
        let result: string;
        if (user.includes('Responde {"ok":')) {
          result = JSON.stringify({ ok: true, severity: 'none', summary: 'Revisión conforme', decided: ['Usó la escala común'] });
        } else if (user.includes('Responde {"met":')) {
          result = JSON.stringify({ met: true, missing: '' });
        } else {
          const id = (Object.keys(deliveries) as (keyof typeof deliveries)[]).find(key => system.includes('ROL-' + key));
          if (!id) throw new Error('Consulta inesperada a Codex');
          prompts.push({ id, user, system });
          // Los tres valores dependen realmente de la información que recibe cada especialista.
          const value = id === 'balance' ? 2 * Number(/"attack":(\d+)/u.exec(user)?.[1])
            : Number(/NOTA-(?:ALFA|BETA)=(\d+)/u.exec(system)?.[1]);
          const key = { arsenal: 'attack', fortaleza: 'defense', balance: 'total' }[id];
          const outputs = { ...deliveries[id].outputs, [key]: value };
          result = '<handoff>' + JSON.stringify({ ...deliveries[id], outputs }) + '</handoff>';
        }
        yield { type: 'result', subtype: 'success', result };
      }),
  });
  let desktop = create();
  async function invoke(channel: string, value?: unknown) {
    const r = await desktop.invoke(channel, value) as { ok: boolean; value: unknown; error: unknown };
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  }
  const call = (req: StudioRequest) => invoke(CHANNELS.studio, req) as Promise<StudioView>;
  async function run(goal: string, chatId?: string) {
    await call({ action: 'start', goal, ...(chatId ? { chatId } : {}), limits: {
      allowed: Object.keys(deliveries), parallel: 2, depth: 1, rounds: 1, tokens: 20000, mode: 'auto',
    } });
    await vi.waitFor(async () => {
      const { chat } = await call({ action: 'team' });
      expect(chat?.status, JSON.stringify(chat?.messages)).toBe('completed');
    }, { timeout: 10000 });
    return (await call({ action: 'team' })).chat!;
  }
  try {
    await invoke(CHANNELS.createProject);
    for (const id of Object.keys(deliveries)) await invoke(CHANNELS.saveAgent, { ...newAgent(id, id), instructions: 'ROL-' + id });
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: true });
    await call({ action: 'context', scope: 'project', text: 'CONTEXTO-COMÚN' });
    await call({ action: 'context', scope: 'run', text: 'NOTA-ALFA=90', agentId: 'arsenal' });
    await call({ action: 'context', scope: 'run', text: 'NOTA-BETA=86', agentId: 'fortaleza' });
    const first = await run(firstGoal);
    expect(first.usage?.planner).toEqual({ inputTokens: 38, cachedTokens: 16, outputTokens: 4 });
    expect(prompts).toHaveLength(2);
    const alpha = prompts.find(p => p.id === 'arsenal')!;
    const beta = prompts.find(p => p.id === 'fortaleza')!;
    expect(alpha.system).toContain('NOTA-ALFA');
    expect(beta.system).toContain('NOTA-BETA');
    expect(alpha.user).toContain(firstGoal);
    expect(beta.user).toContain(firstGoal);
    expect(alpha.user.split('TAREA-ALFA')).toHaveLength(2);
    expect(beta.user.split('TAREA-BETA')).toHaveLength(2);
    expect(alpha.user + alpha.system).not.toMatch(/TAREA-BETA|NOTA-BETA|DATO-INTERNO-B/);
    expect(beta.user + beta.system).not.toMatch(/TAREA-ALFA|NOTA-ALFA|DATO-INTERNO-A/);
    const round = first.rounds[0]!;
    expect(round.verification).toMatchObject({ status: 'met', by: 'planner' });
    expect(first.usage?.supervisor).toBeUndefined();
    const source = round.records.find(r => r.taskId === 't1' && r.kind === 'result')!;
    expect(round.records.find(r => r.taskId === 't2' && r.kind === 'result')?.declared).toEqual(deliveries.fortaleza);
    expect(source).toMatchObject({ agentId: 'arsenal', declared: deliveries.arsenal });
    expect(source.supervisor).toBeUndefined();

    // Reabrir con otro servicio de aplicación obliga a reconstruir todo desde disco.
    desktop.dispose();
    desktop = create();
    await invoke(CHANNELS.openProject);
    expect((await call({ action: 'team' })).chat?.rounds).toEqual(first.rounds);
    expect((await call({ action: 'records', id: round.runId! })).records).toContainEqual(source);
    expect((await call({ action: 'context', scope: 'run', agentId: 'arsenal' })).contextText).toBe('');
    const second = await run(laterGoal, first.id);
    expect(second.id).toBe(first.id);
    expect(second.turnStart).toBe(1);
    expect(second.rounds).toHaveLength(2);
    expect(second.rounds[1]!.records.find(r => r.kind === 'result')?.declared).toEqual(deliveries.balance);
    expect(prompts.map(p => p.id).sort()).toEqual(['arsenal', 'balance', 'fortaleza']);
    const recipient = prompts[2]!;
    expect(JSON.stringify([recipient, ...planners])).not.toMatch(/NOTA-ALFA|NOTA-BETA/);
    const task = second.rounds[1]!.tasks[0]!;
    expect(task).toMatchObject({ agentId: 'balance', dependsOn: ['t1'], inputs: [{ taskId: 't1', outputs: ['attack'] }] });
    const sent: WorkRecord[] = JSON.parse(task.received!);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: source.id, taskId: 't1', agentId: 'arsenal', summary: '' });
    expect(sent[0]?.declared).toEqual({ outputs: { attack: 90 } });
    // SPEC-140 conserva el registro íntegro en disco y compacta la vista del modelo.
    const { id: _id, runId: _run, schemaVersion: _version, path: _path, ...delivery } = sent[0]!;
    expect([_id, _run, _version, _path]).toEqual([source.id, round.runId, 1, []]);
    // SPEC-180 elimina los campos vacíos y el intento inicial únicamente de la vista del modelo.
    expect(delivery.attempt).toBe(1);
    const visible = { ...delivery, attempt: undefined, summary: undefined };
    expect(recipient.user.split(JSON.stringify([visible]))).toHaveLength(2);
    expect(recipient.user).not.toContain(source.runId);
    expect(recipient.user).toContain(laterGoal);
    expect(recipient.system).toContain('CONTEXTO-COMÚN');
    expect(recipient.user + recipient.system).not.toMatch(/Revisión conforme|Usó la escala común|DATO-INTERNO|NOTA-ALFA|NOTA-BETA|Resumen exclusivo|Límite exclusivo|defense|TAREA-ALFA|TAREA-BETA/);
    expect(planners.join('')).not.toMatch(/NOTA-ALFA|NOTA-BETA/);
    const next = JSON.parse(planners[2]!);
    expect(next.previousTasks).toMatchObject([{ id: 't1' }, { id: 't2' }]);
    const { id: _sourceId, runId: _sourceRun, schemaVersion: _schema, path: _sourcePath, summary: _summary, ...compact } = source;
    expect([_sourceId, _sourceRun, _schema, _sourcePath]).toEqual([_id, _run, _version, _path]);
    expect(next.records).toContainEqual(JSON.parse(JSON.stringify({ ...compact, attempt: undefined })));
    expect(compact.declared?.['summary']).toBe(_summary);
    expect(JSON.parse(planners[3]!).tasks[0].delivered).toEqual([{ taskId: 't1', outputs: ['attack'] }]);
    expect(next.tasks).toEqual([]);
    desktop.dispose();
    desktop = create();
    await invoke(CHANNELS.openProject);
    const restored = await call({ action: 'selectChat', id: second.id });
    expect(restored.chat?.rounds[1]?.tasks[0]?.received).toBe(task.received);
    expect(restored.chat?.usageHistory?.[0]?.usage).toEqual(first.usage);
    expect(prompts).toHaveLength(3);
  } finally {
    desktop.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}, 30000);

it('[R131.1][R131.2][R131.4][R131.5] un chat nuevo recupera la memoria tras reiniciar sin propagar campos privados', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-recall-'));
  const planners: string[] = [];
  const workers: string[] = [];
  const create = () => new DesktopHandlers({
    studio: new Studio(join(dir, 'studio')),
    settings: new SettingsStore(join(dir, 'settings')),
    pickFolder: async () => join(dir, 'proyecto'),
    push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      planners.push(String(prompt));
      const { tasks } = JSON.parse(String(prompt));
      const plan = tasks.length ? { action: 'finish', message: 'Atlas de cobre publicado' }
        : { action: 'work', message: 'Reparto', tasks: [{ agentId: 'arte', task: 'Revisar el atlas' }] };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(plan) };
    },
    createOrchestrator: ctx => composeOrchestrator(ctx,
      async function* () { yield { type: 'result', subtype: 'error', result: 'Motor equivocado' }; },
      async function* ({ prompt }) {
        const user = String(prompt);
        let result: string;
        if (user.includes('Responde {"ok":')) result = JSON.stringify({ ok: true, severity: 'none', summary: 'Conforme' });
        else if (user.includes('Responde {"met":')) result = JSON.stringify({ met: true, missing: '' });
        else {
          workers.push(user);
          result = '<handoff>{"summary":"Atlas pintado","decisions":["Atlas de 1024 píxeles"],"outputs":{"lote":"PRIVADO-36"}}</handoff>';
        }
        yield { type: 'result', subtype: 'success', result };
      }),
  });
  let desktop = create();
  const invoke = async (channel: string, value?: unknown) => {
    const reply = await desktop.invoke(channel, value) as { ok: boolean; value: StudioView; error: unknown };
    if (!reply.ok) throw new Error(JSON.stringify(reply.error));
    return reply.value;
  };
  const chat = async (goal: string) => {
    await invoke(CHANNELS.studio, { action: 'start', goal, limits: {
      allowed: ['arte'], parallel: 1, depth: 1, rounds: 1, tokens: 20000, mode: 'auto',
    } });
    await vi.waitFor(async () => {
      const current = (await invoke(CHANNELS.studio, { action: 'team' })).chat;
      expect(current?.status, JSON.stringify(current?.messages)).toBe('completed');
    }, { timeout: 10000 });
  };
  try {
    await invoke(CHANNELS.createProject);
    await invoke(CHANNELS.saveAgent, { ...newAgent('arte', 'Arte'), instructions: 'Diseñar' });
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: true });
    await chat('Prefiero tonos cálidos. Prepara el atlas.');
    desktop.dispose();
    desktop = create();
    await invoke(CHANNELS.openProject);
    const index = (await invoke(CHANNELS.studio, { action: 'recall' })).recall!;
    expect(index.items.map(i => i.kind)).toEqual(expect.arrayContaining(['preference','decision','conversation','result']));
    expect(JSON.stringify(index)).not.toContain('PRIVADO-36');
    await chat('Continúa con el atlas.');
    expect(planners[2]).toContain('Atlas de cobre publicado');
    expect(planners[2]).not.toMatch(/1024|PRIVADO-36/);
    expect(workers[1]).toContain('Atlas de 1024 píxeles');
    expect(workers[1]).toContain('Prefiero tonos cálidos');
    expect(workers[1]).not.toMatch(/PRIVADO-36|Atlas de cobre publicado/);
    await expect(invoke(CHANNELS.studio, { action: 'recall', clear: true, enabled: true })).rejects.toThrow();
  } finally {
    desktop.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}, 30000);

it('[R187.1][R187.2][R187.3][R179.1][R179.2] solo acredita al coordinador la copia exacta de las condiciones privadas', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-recall-'));
  const reviews: string[] = [];
  const plans: string[] = [];
  const data = { shipping: 895, taxBps: 2100 };
  const create = () => new DesktopHandlers({
    studio: new Studio(join(dir, 'studio')),
    settings: new SettingsStore(join(dir, 'settings')),
    pickFolder: async () => join(dir, 'proyecto'),
    push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      const { tasks } = JSON.parse(String(prompt));
      if (tasks.length) plans.push(String(prompt));
      const plan = tasks.length ? { action: 'finish', message: 'Listo' }
        : { action: 'work', message: 'Reparto', tasks: [{ agentId: 'tarifas', task: 'Entrega las tarifas' }] };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(plan) };
    },
    createOrchestrator: ctx => composeOrchestrator(ctx,
      async function* () { yield { type: 'result', subtype: 'error', result: 'Motor equivocado' }; },
      async function* ({ prompt }) {
        const user = String(prompt);
        let result: string;
        if (user.includes('Responde {"ok":')) {
          reviews.push(user);
          result = JSON.stringify({ ok: true, severity: 'none', summary: 'Conforme' });
        }
        else if (user.includes('Responde {"met":')) result = JSON.stringify({ met: true, missing: '' });
        else {
          result = '<handoff>' + JSON.stringify({ summary: 'Condiciones', outputs: data }) + '</handoff>';
        }
        yield { type: 'result', subtype: 'success', result };
      }),
  });
  const desktop = create();
  const invoke = async (channel: string, value?: unknown) => {
    const reply = await desktop.invoke(channel, value) as { ok: boolean; value: StudioView; error: unknown };
    if (!reply.ok) throw new Error(JSON.stringify(reply.error));
    return reply.value;
  };
  const chat = async (goal: string) => {
    await invoke(CHANNELS.studio, { action: 'start', goal, limits: {
      allowed: ['tarifas'], parallel: 1, depth: 1, rounds: 1, tokens: 20000, mode: 'auto',
    } });
    await vi.waitFor(async () => {
      const current = (await invoke(CHANNELS.studio, { action: 'team' })).chat;
      expect(current?.status, JSON.stringify(current?.messages)).toBe('completed');
    }, { timeout: 10000 });
  };
  try {
    await invoke(CHANNELS.createProject);
    await invoke(CHANNELS.saveAgent, { ...newAgent('tarifas', 'Tarifas'), instructions: 'Transcribir condiciones', permissions: 'readonly' });
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: true });
    await invoke(CHANNELS.studio, { action: 'context', scope: 'project', agentId: 'tarifas', text: JSON.stringify(data) });
    await chat('Consulta las tarifas');
    data.shipping++;
    await chat('Revisa las tarifas');
    expect(reviews).toHaveLength(0);
    expect(plans).toHaveLength(2);
    expect(plans[0]).toContain('"privateMatch":true');
    expect(plans[1]).not.toContain('privateMatch');
  } finally {
    desktop.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}, 30000);

it('[R187.4] dos instancias del mismo perfil reciben tareas distintas en paralelo y conservan sus resultados', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-same-team-'));
  const started: string[] = [];
  let release!: () => void;
  const both = new Promise<void>(resolve => { release = resolve; });
  const desktop = new DesktopHandlers({
    studio: new Studio(join(dir, 'studio')),
    settings: new SettingsStore(join(dir, 'settings')),
    pickFolder: async () => join(dir, 'proyecto'),
    push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      const { tasks } = JSON.parse(String(prompt));
      const plan = tasks.length ? { action: 'finish', message: 'Integrado' } :
        { action: 'work', message: 'Reparto', tasks: ['CLIENTE','SERVIDOR'].map(task => ({ agentId: 'dev', task })) };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(plan) };
    },
    createOrchestrator: ctx => composeOrchestrator(ctx,
      async function* () { yield { type: 'result', subtype: 'error', result: 'Motor equivocado' }; },
      async function* ({ prompt }) {
        const part = ['CLIENTE','SERVIDOR'].filter(s => String(prompt).includes(s));
        if (part.length !== 1) throw Error('Tareas mezcladas');
        started.push(part[0]!);
        if (started.length === 2) release();
        await both;
        yield { type: 'result', subtype: 'success', result: part[0]! };
      }),
  });
  const invoke = async (channel: string, value?: unknown) => {
    const reply = await desktop.invoke(channel, value) as { ok: boolean; value: StudioView; error: unknown };
    if (!reply.ok) throw new Error(JSON.stringify(reply.error));
    return reply.value;
  };
  try {
    await invoke(CHANNELS.createProject);
    await invoke(CHANNELS.saveAgent, { ...newAgent('dev','Implementador'), instructions: 'Implementar módulos' });
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', maxParallel: 2 });
    await invoke(CHANNELS.studio, { action: 'start', goal: 'Desarrolla dos módulos independientes', limits: {
      allowed: ['dev'], parallel: 2, depth: 1, rounds: 1, mode: 'auto',
    } });
    await vi.waitFor(async () => {
      const chat = (await invoke(CHANNELS.studio, { action: 'team' })).chat;
      expect(chat?.status, JSON.stringify(chat?.messages)).toBe('completed');
      const round = chat!.rounds[0]!;
      expect(round.records.filter(r => r.kind === 'result').map(r => [r.taskId,r.agentId,r.summary]).sort())
        .toEqual([['t1','dev','CLIENTE'],['t2','dev','SERVIDOR']]);
    }, { timeout: 8000 });
  } finally {
    release();
    desktop.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}, 20000);

it('[R188.1] [R188.2] [R191.1] [R192.1] transmite un contrato mínimo al consumidor en el escritorio y aplica el esfuerzo', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-dag-'));
  const workers: { prompt: string; effort?: string | undefined }[] = [];
  const planners: string[] = [];
  const desktop = new DesktopHandlers({
    studio: new Studio(join(dir,'studio')), settings: new SettingsStore(join(dir,'settings')),
    pickFolder: async () => join(dir,'proyecto'), push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      planners.push(String(prompt));
      const { tasks } = JSON.parse(String(prompt));
      const plan = tasks.length ? { action:'finish',message:'Cálculo aceptado' } : {
        action:'work',message:'Distribuido',tasks:[
          {agentId:'dev',task:'Fuente azul'},
          {agentId:'dev',task:'Consumidor rojo',after:[{taskId:'t1',outputs:['units']}]},
        ] };
      yield { type:'result',subtype:'success',result:JSON.stringify(plan) };
    },
    createOrchestrator: ctx => composeOrchestrator(ctx,
      async function* () { yield { type:'result',subtype:'error',result:'Motor equivocado' }; },
      async function* ({ prompt, options }) {
        workers.push({prompt:String(prompt),effort:options.reasoning});
        yield { type:'result',subtype:'success',result: workers.length === 2 ? 'Listo' :
          '<handoff>{"outputs":{"units":123,"privateField":"PRIVADO-ALFA"}}</handoff>' };
      }),
  });
  const invoke = async (channel: string, value?: unknown) => {
    const reply = await desktop.invoke(channel, value) as { ok:boolean; value:StudioView; error:unknown };
    if (!reply.ok) throw Error(JSON.stringify(reply.error));
    return reply.value;
  };
  try {
    await invoke(CHANNELS.createProject);
    await invoke(CHANNELS.saveAgent, { ...newAgent('dev','Datos'),permissions:'readonly',instructions:'Procesar' });
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(),engine:'codex',globalPreferences:'Formato breve' });
    await invoke(CHANNELS.studio, { action:'start',goal:'Procesa dos pasos',limits:{
      allowed:['dev'],parallel:1,depth:1,rounds:1,mode:'auto',profile:'quality',
    } });
    await vi.waitFor(async () => {
      const chat = (await invoke(CHANNELS.studio,{action:'team'})).chat;
      expect(chat?.status,JSON.stringify([chat?.messages,chat?.rounds[0]?.records])).toBe('completed');
      expect(chat?.rounds[0]?.tasks[1]?.received).toContain('"units":123');
    }, {timeout:8000});
    expect(workers.map(w => w.effort)).toEqual(['high','high']);
    expect(workers[0]!.prompt).not.toContain('Consumidor rojo');
    expect(workers[1]!.prompt).toContain('"units":123');
    expect(workers[1]!.prompt).not.toContain('PRIVADO-ALFA');
    expect(planners[0]).toContain('Formato breve');
    expect(planners[1]).toContain('"delivered":true');
  } finally {
    desktop.dispose();
    await fs.rm(dir,{recursive:true,force:true,maxRetries:5});
  }
}, 20000);
