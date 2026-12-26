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
      const result = input.records.find((r: { kind: string }) => r.kind === 'result');
      const decision = !gate ? { action: 'ask', message: 'Codex · ' + input.context }
        : input.tasks.length ? { action: 'finish', message: 'Recibido ' + (result?.summary ?? result?.declared?.summary) }
        : { action: 'work', message: 'Diseñar', tasks: [{ agentId: 'arte', task: 'Dibuja' }] };
      yield { type: 'result', subtype: 'success', result: JSON.stringify(decision) };
    },
    studio: new Studio(join(dir, 'studio')),
    pickFolder: async () => join(dir, 'proyectos', 'p' + ++n),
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

it('[R114.2] [R118.2] [R118.3] [R220.4] mantiene la aprobación en segundo plano y lanza una tanda transitoria', async () => {
  await call({ action: 'global' });
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  await invoke(CHANNELS.createProject);
  await start();
  const team = async () => (await call({ action: 'team' })).chat;
  await vi.waitFor(async () => expect((await team())?.status).toBe('approval'));
  expect(await call({ action: 'chatStatus' })).toEqual({
    projects: [], global: false, chatStatus: { id: expect.any(String), status: 'approval', revision: expect.any(Number), pending: 0 },
  });
  await invoke(CHANNELS.createProject);
  expect((await call({ action: 'chatStatus' })).chatStatus).toBeNull();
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

it('[R126.1] [R125.6] identifica el proyecto y conversa sin configurar el equipo', async () => {
  await invoke(CHANNELS.createProject);
  expect(await invoke(CHANNELS.currentProject)).toEqual({ name: 'p1', folder: 'proyectos / p1' });
  await invoke(CHANNELS.saveAgent, { ...newAgent('arte','Arte'), instructions: 'Diseña' });
  const a = await call({ action: 'start', goal: 'Hola' });
  expect(a.chat?.limits).toMatchObject({ allowed: expect.arrayContaining(['arte']), mode: 'guided' });
  await vi.waitFor(async () => expect((await call({ action: 'team' })).chat?.status).toBe('completed'));
  const { chat } = await call({ action: 'team' });
  expect(chat?.rounds).toEqual([]);
  expect(chat?.messages.at(-1)?.text).toContain('Arte');
  await call({ action: 'global' });
  expect(await invoke(CHANNELS.currentProject)).toMatchObject({ global: true });
});

it('[R126.2] [R126.3] [R125.4] selecciona y continúa sesiones sin mezclar proyectos, mensajes ni permisos', async () => {
  await invoke(CHANNELS.createProject);
  const a = (await call({ action: 'start', goal: 'Hola' })).chat!;
  const completed = () => vi.waitFor(async () => expect((await call({ action: 'team' })).chat?.status).toBe('completed'));
  await completed();
  const b = (await call({ action: 'start', goal: '¿Qué agentes tienes?' })).chat!;
  await completed();
  await expect(call({ action: 'start', chatId: a.id, goal: 'Mensaje obsoleto' })).rejects.toThrow(/cambiado/);
  const history = (await call({ action: 'history' })).chats!;
  expect(history).toHaveLength(2);
  expect(history[0]).not.toHaveProperty('messages');
  expect((await call({ action: 'selectChat', id: a.id })).chat?.messages).toHaveLength(2);
  const next: StudioRequest = { action: 'start', chatId: a.id, goal: 'Hola de nuevo', limits: { ...a.limits, allowed: [] } };
  const attempts = await Promise.allSettled([call(next), call(next)]);
  expect(attempts.map(x => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  await completed();
  const { chat } = await call({ action: 'team' });
  expect(chat?.id).toBe(a.id);
  expect(chat?.messages.map(m => m.text)).toContain('Hola de nuevo');
  expect(chat?.messages.map(m => m.text)).not.toContain('¿Qué agentes tienes?');
  await expect(call({ action: 'reply', text: 'otro', chatId: b.id })).rejects.toThrow(/cambiado/);
  await invoke(CHANNELS.createProject);
  expect((await call({ action: 'history' })).chats).toEqual([]);
  await expect(call({ action: 'selectChat', id: a.id })).rejects.toThrow();
  await expect(call({ action: 'selectChat', id: '../p1' })).rejects.toThrow();
});

it('[R158.1] [R158.2] [R228.3] recupera en escritorio una preferencia guardada sin invocar Codex', async () => {
  await invoke(CHANNELS.createProject);
  await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex' });
  const { ProjectStore } = await import('@orquestador/store');
  const store = await ProjectStore.open(join(dir, 'proyectos', 'p1'));
  const memory = await store.recall({ add: [{ kind: 'preference', text: 'Prefiero el prefijo de expedición PX72 para este proyecto.', source: 'prev' }] });
  await call({ action: 'start', goal: '¿Qué prefijo de expedición está vigente en este proyecto? Devuelve solo el código o DESCONOCIDO si no consta.' });
  await vi.waitFor(async () => {
    const { chat } = await call({ action: 'team' });
    expect(chat?.status).toBe('completed');
    expect(chat?.messages.at(-1)?.text).toBe('PX72');
    expect(chat?.recallUsage).toEqual({ local: memory.items[0]!.id });
    expect(chat?.tokens).toBe(0);
  });
  expect(plannerInputs).toEqual([]);
});

it('[R228.1] [R228.4] volver a activar o eliminar revalida los recuerdos y preserva el alcance de coordinación', async () => {
  await invoke(CHANNELS.createProject);
  await invoke(CHANNELS.saveSettings, { ...defaultSettings(), engine: 'codex' });
  const { ProjectStore } = await import('@orquestador/store');
  const root = join(dir, 'proyectos', 'p1');
  const store = await ProjectStore.open(root);
  await fs.writeFile(join(root, 'nota.txt'), 'original');
  const memory = await store.recall({ add: [
    { kind: 'resource', text: 'Informe', file: 'nota.txt', source: 'run' },
    { kind: 'preference', text: 'Prefiero el formato PDF para este proyecto.', source: 'prev' },
    { kind: 'decision', text: 'Se eligió el margen', source: 'otro' },
  ] });
  const [other, pref, file] = memory.items;
  await call({ action: 'recall', enabled: false });
  await fs.writeFile(join(root, 'nota.txt'), 'distinto');
  const active = await call({ action: 'recall', enabled: true });
  expect(active.recall?.items.find(i => i.id === file!.id)?.stale).toBe(true);
  const reduced = await call({ action: 'recall', forget: other!.id });
  expect(reduced.recall?.items.find(i => i.id === file!.id)?.stale).toBe(true);
  await call({ action: 'start', goal: 'Revisa el formato del informe' });
  await vi.waitFor(async () => {
    const { chat } = await call({ action: 'team' });
    expect(chat?.status).toBe('question');
    expect(chat?.recallUsage).toEqual({ coordinator: [pref!.id] });
  });
  expect(plannerInputs[0]).toContain(pref!.text);
  expect(plannerInputs[0]).not.toContain(pref!.id);
  await call({ action: 'cancel' });
});
