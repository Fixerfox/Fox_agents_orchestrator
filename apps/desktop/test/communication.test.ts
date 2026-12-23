import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { defaultSettings, newAgent, type WorkRecord } from '@orquestador/core';
import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import { SettingsStore, Studio } from '@orquestador/store';
import { composeOrchestrator } from '../src/main/composition';
import { DesktopHandlers } from '../src/main/handlers';

it('[R129.8] [R127.5] [R130.1] Codex recibe solo la entrega elegida de otra sesión, sin repetir agentes ni mezclar ramas', async () => {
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
    expect(round.verification?.status).toBe('met');
    const source = round.records.find(r => r.taskId === 't1' && r.kind === 'result')!;
    expect(round.records.find(r => r.taskId === 't2' && r.kind === 'result')?.declared).toEqual(deliveries.fortaleza);
    expect(source).toMatchObject({ agentId: 'arsenal', declared: deliveries.arsenal, supervisor: {
      status: 'reviewed', messages: [{ text: 'Revisión conforme', decisions: ['Usó la escala común'] }],
    } });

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
    const task = second.rounds[1]!.tasks[0]!;
    expect(task).toMatchObject({ agentId: 'balance', dependsOn: ['t1'], inputs: [{ taskId: 't1', outputs: ['attack'] }] });
    const sent: WorkRecord[] = JSON.parse(task.received!);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: source.id, taskId: 't1', agentId: 'arsenal', supervisor: { status: 'reviewed', messages: [], alerts: [] }, summary: '' });
    expect(sent[0]?.declared).toEqual({ outputs: { attack: 90 } });
    expect(recipient.user.split(task.received!)).toHaveLength(2);
    expect(recipient.user).toContain(laterGoal);
    expect(recipient.system).toContain('CONTEXTO-COMÚN');
    expect(recipient.user + recipient.system).not.toMatch(/Revisión conforme|Usó la escala común|DATO-INTERNO|NOTA-ALFA|NOTA-BETA|Resumen exclusivo|Límite exclusivo|defense|TAREA-ALFA|TAREA-BETA/);
    expect(planners.join('')).not.toMatch(/NOTA-ALFA|NOTA-BETA/);
    const next = JSON.parse(planners[2]!);
    expect(next.previousTasks).toMatchObject([{ id: 't1' }, { id: 't2' }]);
    expect(next.records).toContainEqual(source);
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
