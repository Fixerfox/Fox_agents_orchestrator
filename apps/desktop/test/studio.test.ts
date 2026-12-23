import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings, newAgent } from '@orquestador/core';
import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import { Studio, SettingsStore } from '@orquestador/store';
import { composeOrchestrator } from '../src/main/composition';
import { DesktopHandlers } from '../src/main/handlers';

let dir: string;
let h: DesktopHandlers;
let n: number;
let prompts: string[];
let plannerInputs: string[];
let allowResult: (() => void) | undefined;
let gate: Promise<void> | undefined;
beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'orq-studio-'));
  n = 0;
  prompts = [];
  plannerInputs = [];
  gate = undefined;
  h = new DesktopHandlers({
    codexQuery: async function* ({ prompt }) {
      plannerInputs.push(String(prompt));
      const input = JSON.parse(String(prompt));
      const decision = !gate ? { action: 'ask', message: 'Codex · ' + input.context }
        : input.tasks.length ? { action: 'finish', message: 'Recibido ' + input.records.find((r: { kind: string }) => r.kind === 'result')?.summary }
        : { action: 'work', message: 'Diseñar', tasks: [{ agentId: 'arte', task: 'Dibuja' }] };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(decision) };
    },
    studio: new Studio(join(dir, 'studio')),
    pickFolder: async () => join(dir, 'p' + ++n),
    createOrchestrator: ctx => composeOrchestrator(ctx, async function* () { yield { type: 'result', subtype: 'success', result: 'ok' }; }, async function* ({ prompt, options }) {
      prompts.push(JSON.stringify([prompt, options.systemPrompt]));
      await gate;
      yield { type: 'result', subtype: 'success', result: '<handoff>{"summary":"Boceto"}</handoff>' };
    }),
    settings: new SettingsStore(join(dir, 'settings')),
    push: () => undefined,
  });
});
afterEach(async () => {
  allowResult?.();
  h.dispose();
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function invoke(channel: string, value?: unknown) {
  const r = await h.invoke(channel, value) as { ok: boolean; value: unknown; error: unknown };
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}
const call = (req: StudioRequest) => invoke(CHANNELS.studio, req) as Promise<StudioView>;
const start = () => call({ action: 'start', goal: 'Revisa el diseño', limits: { mode: 'assisted', allowed: ['arte'], depth: 2, parallel: 2, tokens: 20000, rounds: 3 } });

it('[R114.1] abre la biblioteca sin proyecto, crea dos proyectos y cambia por identificador', async () => {
  expect((await call({ action: 'global' })).global).toBe(true);
  await expect(start()).rejects.toThrow();
  await invoke(CHANNELS.createProject);
  const a = (await call({ action: 'overview' })).projects[0]!;
  await invoke(CHANNELS.createProject);
  const v = await call({ action: 'switch', id: a.id });
  expect(v.projects).toHaveLength(3);
  expect(v.projects[0]).toMatchObject({ current: true, id: a.id });
  expect(JSON.stringify(v)).not.toContain('orq-studio-');
});

it('[R114.2] [R118.2] [R118.3] mantiene la aprobación en segundo plano y lanza una tanda transitoria', async () => {
  await call({ action: 'global' });
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  await invoke(CHANNELS.createProject);
  await start();
  const team = async () => (await call({ action: 'team' })).chat;
  await vi.waitFor(async () => expect((await team())?.status).toBe('approval'));
  await invoke(CHANNELS.createProject);
  expect(await team()).toBeFalsy();
  const other = (await call({ action: 'overview' })).projects.find(p => p.running)!;
  await call({ action: 'switch', id: other.id });
  await call({ action: 'approve' });
  await vi.waitFor(async () => {
    const chat = await team();
    expect(chat?.status, JSON.stringify(chat?.messages)).toBe('completed');
  }, { timeout: 8000 });
  const chat = (await team())!;
  expect(chat.rounds[0]?.records.some(r => r.kind === 'result')).toBe(true);
  const before = (await call({ action: 'overview' })).resources!.filter(r => r.kind === 'diagrams');
  expect(before.some(r => r.id.startsWith('chat-'))).toBe(false);
  const saved = await call({ action: 'save', global: true, name: 'Diseño' });
  expect(saved.resources).toContainEqual(expect.objectContaining({ name: 'Diseño', local: false }));
});

it('[R114.3] [R118.1] el coordinador usa Codex y la última configuración del proyecto', async () => {
  await invoke(CHANNELS.createProject);
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex' });
  const first = await call({ action: 'configure', config: { version: 0, roles: [], context: 'Inicial' } });
  await call({ action: 'configure', config: { ...first.config!, context: 'Actualizado' } });
  await start();
  await vi.waitFor(async () => {
    const { chat } = await call({ action: 'team' });
    expect(chat?.messages.at(-1)?.text).toBe('Codex · Actualizado');
  }, { timeout: 5000 });
  await call({ action: 'cancel' });
  expect((await call({ action: 'team' })).chat?.status).toBe('cancelled');
});

it('[R114.2] [R116.1] completa una ejecución de Codex en segundo plano y recupera su registro', async () => {
  gate = new Promise<void>(resolve => { allowResult = resolve; });
  await invoke(CHANNELS.createProject);
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: false });
  await start();
  const team = async () => (await call({ action: 'team' })).chat;
  await vi.waitFor(async () => expect((await team())?.status).toBe('approval'), { timeout: 5000 });
  await call({ action: 'approve' });
  await vi.waitFor(async () => expect((await team())?.rounds[0]?.runId).toBeTruthy(), { timeout: 5000 });
  await invoke(CHANNELS.createProject);
  const old = (await call({ action: 'overview' })).projects.find(p => p.running)!;
  expect(old.current).toBe(false);
  allowResult!();
  await vi.waitFor(async () => expect(h.activeRuns()).toBe(0), { timeout: 8000 });
  expect(await team()).toBeFalsy();
  await call({ action: 'switch', id: old.id });
  const chat = await team();
  expect(chat?.messages.at(-1)?.text, JSON.stringify(chat?.rounds[0]?.records)).toBe('Recibido Boceto');
});

it('[R123.3] [R123.4] entrega a Codex el contexto propio una única vez sin pasarlo al coordinador', async () => {
  await invoke(CHANNELS.createProject);
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex', supervisorReview: false });
  const action = 'context' as const;
  const scope = 'run' as const;
  await expect(call({ action, scope, text: 'sk-' + 'A'.repeat(28) })).rejects.toThrow();
  await expect(call({ action, scope, text: 'texto', agentId: 'ausente' })).rejects.toThrow();
  await call({ action, scope, text: 'común-123' });
  await call({ action, scope, text: 'especial-123', agentId: 'arte' });
  gate = Promise.resolve();
  await start();
  const team = async () => (await call({ action: 'team' })).chat!;
  await vi.waitFor(async () => expect((await team()).status).toBe('approval'));
  await expect(call({ action, scope, text: 'texto', chatId: 'otro' })).rejects.toThrow();
  await call({ action, scope, text: 'extra-123', agentId: 'arte', chatId: (await team()).id });
  await call({ action: 'approve' });
  await vi.waitFor(async () => expect((await team()).status).toBe('completed'), { timeout: 5000 });
  expect(plannerInputs[0]).toContain('común-123');
  expect(plannerInputs.join('')).not.toContain('especial-123');
  expect(prompts[0]).toContain('especial-123');
  expect(prompts[0]).toContain('extra-123');
  expect(prompts[0]).toContain('común-123');
  expect((await call({ action, scope, agentId: 'arte' })).contextText).toBe('');
  await start();
  await vi.waitFor(async () => expect((await team()).status).toBe('approval'));
  await call({ action: 'approve' });
  await vi.waitFor(async () => expect((await team()).status).toBe('completed'), { timeout: 5000 });
  expect(prompts[1]).not.toContain('especial-123');
  expect(prompts[1]).not.toContain('común-123');
});
