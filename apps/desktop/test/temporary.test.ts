import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { defaultSettings, newAgent, newContext } from '@orquestador/core';
import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import type { RunSnapshots } from '@orquestador/runtime';
import { SettingsStore, Studio } from '@orquestador/store';
import { composeOrchestrator } from '../src/main/composition';
import { DesktopHandlers } from '../src/main/handlers';

it('[R113.5] [R128.4] el especialista temporal exige aprobación en automático, trabaja con una copia de la base y no se publica', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'orq-temporary-'));
  const temporary = { name: 'Especialista en escalas', instructions: 'ESCALA-TEMPORAL multiplica las medidas por dos.' };
  const base = { ...newAgent('lector', 'Lector'), instructions: 'ROL-LECTOR', reasoning: 'high' as const, permissions: 'readonly' as const, contextIds: ['medidas'], maxTurns: 8 };
  let snapshots: RunSnapshots | undefined;
  const prompts: string[] = [];
  let reasoning: string | undefined;
  let writing: string | undefined;
  let finish!: () => void;
  // Se inspecciona la instantánea mientras el ejecutor está esperando la entrega del proveedor.
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const desktop = new DesktopHandlers({
    studio: new Studio(join(dir, 'studio')),
    settings: new SettingsStore(join(dir, 'settings')),
    pickFolder: async () => join(dir, 'proyecto'),
    push: () => undefined,
    codexQuery: async function* ({ prompt }) {
      const { tasks } = JSON.parse(String(prompt));
      const proposal = tasks.length ? { action: 'finish', message: 'Completado' } : {
        action: 'work', important: false, message: 'Necesito un especialista en escalas.',
        tasks: [{ agentId: base.id, task: 'Calcula la medida final', temporary }],
      };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(proposal) };
    },
    createOrchestrator: ctx => {
      snapshots = ctx.snapshots;
      return composeOrchestrator(ctx,
        async function* () { yield { type: 'result', subtype: 'error', result: 'Motor equivocado' }; },
        async function* ({ options }) {
          reasoning = options.reasoning;
          prompts.push(JSON.stringify(options.systemPrompt));
          writing = (await options.canUseTool!('Write', { file_path: 'prueba.txt', content: '32' })).behavior;
          await gate;
          yield { type: 'result', subtype: 'success', result: '32 centímetros' };
        });
    },
  });
  async function invoke(channel: string, value?: unknown) {
    const result = await desktop.invoke(channel, value) as { ok: boolean; value: unknown; error: unknown };
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
  }
  const call = (req: StudioRequest) => invoke(CHANNELS.studio, req) as Promise<StudioView>;
  const team = async () => (await call({ action: 'team' })).chat!;
  try {
    await invoke(CHANNELS.createProject);
    await invoke(CHANNELS.saveContext, { ...newContext('medidas', 'Medidas'), value: 'Unidad de medida del documento' });
    expect(await desktop.invoke(CHANNELS.saveAgent, { ...base, reasoning: 'unknown' })).toMatchObject({ ok: false });
    await invoke(CHANNELS.saveAgent, base);
    await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: false });
    await call({ action: 'context', scope: 'project', text: 'PROYECTO-COMUN' });
    await call({ action: 'context', scope: 'project', agentId: base.id, text: 'PROYECTO-LECTOR' });
    await call({ action: 'context', scope: 'run', text: 'ENCARGO-COMUN' });
    await call({ action: 'context', scope: 'run', agentId: base.id, text: 'ENCARGO-LECTOR=16' });
    const library = await invoke(CHANNELS.listAgents);
    await call({ action: 'start', goal: 'Calcula la medida final', limits: {
      mode: 'auto', allowed: [base.id], rounds: 1, parallel: 1, depth: 1, tokens: 20000,
    } });
    await vi.waitFor(async () => expect((await team()).status).toBe('approval'), { timeout: 5000 });
    const pending = (await team()).rounds[0]!;
    expect(pending.tasks[0]).toMatchObject({ agentId: base.id, temporary, profile: { name: base.name, permission: 'readonly' } });
    expect(pending.runId).toBeUndefined();
    expect(await invoke(CHANNELS.listRuns)).toEqual([]);
    expect(snapshots?.size).toBe(0);
    expect(prompts).toEqual([]);

    await call({ action: 'approve' });
    await vi.waitFor(() => expect(writing).toBe('deny'), { timeout: 8000 });
    const live = (await team()).rounds[0]!;
    const agents = snapshots!.get(live.runId)!.agents;
    const source = agents.find(agent => agent.id === base.id)!;
    const copy = agents.find(agent => agent.name === temporary.name)!;
    expect(copy.id).not.toBe(base.id);
    expect(reasoning).toBe('high');
    expect(copy).toEqual({ ...source, id: copy.id, name: temporary.name, instructions: expect.stringContaining(temporary.instructions) });
    expect(copy).toMatchObject({ permissions: 'readonly', maxTurns: 8, contextIds: ['medidas'] });
    expect(source.instructions).not.toContain('ESCALA-TEMPORAL');
    expect(prompts).toHaveLength(1);
    for (const note of ['ROL-LECTOR', 'PROYECTO-COMUN', 'PROYECTO-LECTOR', 'ENCARGO-COMUN', 'ENCARGO-LECTOR=16', 'ESCALA-TEMPORAL']) {
      expect(copy.instructions).toContain(note);
      expect(prompts[0]).toContain(note);
    }
    expect(await invoke(CHANNELS.listAgents)).toEqual(library);
    finish();
    await vi.waitFor(async () => expect((await team()).status).toBe('completed'), { timeout: 10000 });
    const done = (await team()).rounds[0]!;
    expect(done.records.find(record => record.kind === 'result')).toMatchObject({ agentId: copy.id, summary: '32 centímetros' });
    expect(snapshots!.get(live.runId)).toBeUndefined();
    expect(await invoke(CHANNELS.listAgents)).toEqual(library);
    for (const global of [false, true]) {
      await expect(call({ action: 'save', name: 'Especialista', global })).rejects.toThrow(/temporal/i);
    }
    expect((await call({ action: 'overview' })).resources?.some(r => r.name === 'Especialista')).toBe(false);
  } finally {
    finish();
    desktop.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}, 30000);
