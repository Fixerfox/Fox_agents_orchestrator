import { expect, it, vi } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSettings, normalizeSettings, newAgent, modelFor } from '@orquestador/core';
import { codexServer, createCodexQuery } from '../src/codex';
import { buildEnv } from '../src/connection';
import { ClaudeAdapter, ClaudeDecider, runAssistantTurn, testConnection } from '../src';
import { runLocal } from '../src/codex-files';

const settings = normalizeSettings({ ...defaultSettings(), engine: 'codex', supervisorModel: 'gpt-5.4-mini' });
const signal = new AbortController().signal;
const fake = (...answers: string[]) => vi.fn(async () => ({
  run: vi.fn(async () => ({ finalResponse: answers.shift()!, usage: { input_tokens: 10, cached_input_tokens: 3, cache_write_input_tokens: 0, reasoning_output_tokens: 0, output_tokens: 2 } })),
}));
const finish = (value: string) => JSON.stringify({ action: 'finish', value });

it('[R113.1] resuelve modelos de otro proveedor y mantiene las preferencias de Codex', () => {
  expect(settings.engine).toBe('codex');
  expect(settings.defaultModel).toBe('codex-default');
  expect(modelFor('codex', 'claude-sonnet-5-5', 'gpt-5.4')).toBe('gpt-5.4');
  expect(modelFor('claude', 'gpt-5.4')).toBe(defaultSettings().defaultModel);
  expect(normalizeSettings(settings)).toEqual(settings);
});

it('[R113.2] [R113.6] el supervisor usa Codex empaquetado con el modelo elegido y contabiliza la caché una vez', async () => {
  const open = fake('{"ok":true,"summary":"bien"}');
  const decider = new ClaudeDecider({ settings: () => settings, projectRoot: '.', apiKey: async () => undefined, query: createCodexQuery(open, '/bin/codex') });
  const result = await decider.supervise({ step: 'Revisor', input: { text: 'hola', files: [] }, actions: [], output: { text: 'hecho', files: [] } }, signal);
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ codexPathOverride: '/bin/codex' }), expect.objectContaining({ model: 'gpt-5.4-mini', sandboxMode: 'read-only' }));
  expect(result).toMatchObject({ ok: true, usage: { inputTokens: 10, outputTokens: 2 } });
});

it('[R113.2] transmite modelo, esfuerzo e instrucciones del agente y cancela antes de abrir otro hilo', async () => {
  const open = fake(finish('Listo'));
  const query = createCodexQuery(open);
  const adapter = new ClaudeAdapter({ settings: () => settings, projectRoot: '.', apiKey: async () => undefined,
    loadAgent: async () => ({ ...newAgent('uno', 'Uno'), instructions: 'Contesta en verso', model: 'gpt-5.4', reasoning: 'high' }),
    loadSkills: async () => [], loadContexts: async () => [],
  }, query);
  const events = [];
  for await (const event of adapter.run({ nodeId: 'n', agentId: 'uno', attempt: 1, input: { text: 'hola', files: [] }, previousAnswers: [], ask: async () => '' }, signal)) events.push(event);
  expect(open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ model: 'gpt-5.4', modelReasoningEffort: 'high' }));
  expect((await open.mock.results[0]!.value).run).toHaveBeenCalledWith(expect.stringContaining('Contesta en verso'), expect.anything());
  expect(events).toContainEqual(expect.objectContaining({ type: 'result', text: 'Listo' }));
  const abortController = new AbortController();
  abortController.abort();
  await expect(query({ prompt: 'hola', options: { abortController } })[Symbol.asyncIterator]().next()).rejects.toThrow();
  expect(open).toHaveBeenCalledOnce();
});

it('[R113.3] el asistente llama a la interfaz y recibe su resultado sin abrir Claude', async () => {
  const open = fake(JSON.stringify({ action: 'mcp__orquestador__list_agents', value: '{}' }), finish('Listo'), 'OK');
  const query = createCodexQuery(open);
  const callTool = vi.fn(async () => ({ ok: true, result: ['uno'] }));
  const emit = vi.fn();
  await runAssistantTurn({ settings, apiKey: undefined, cwd: '.', signal, query, emit, callTool, newId: () => 'id',
    messages: [{ role: 'user', text: 'lista' }], tools: [{ name: 'list_agents', params: {}, description: 'Lista' }],
    createServer: codexServer });
  expect(callTool).toHaveBeenCalledWith('id', 'list_agents', {});
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'done', text: 'Listo' }));
  expect(await testConnection({ query, settings, apiKey: undefined, cwd: '.' })).toMatchObject({ ok: true, message: 'Codex responde correctamente.' });
});

it('[R113.4] separa las claves y respeta las denegaciones, rutas y escrituras', async () => {
  const env = buildEnv({ ...settings, authMode: 'api-key' }, 'privada', { ANTHROPIC_API_KEY: 'otra' });
  expect(env).toEqual({ CODEX_API_KEY: 'privada' });
  expect(buildEnv(settings, undefined, env)).toEqual({});
  const cwd = await mkdtemp(join(tmpdir(), 'orq-codex-'));
  try {
    const options = { cwd, tools: ['Write'], canUseTool: async () => ({ behavior: 'allow' as const, updatedInput: {} }) };
    const input = { file_path: 'nota.txt', content: 'hola' };
    await expect(runLocal({ cwd, tools: ['Write'] }, 'Write', input, 'a')).rejects.toThrow();
    await expect(runLocal(options, 'Write', { ...input, file_path: '../secreto' }, 'b')).rejects.toThrow();
    await runLocal(options, 'Write', input, 'c');
    expect(await readFile(join(cwd, 'nota.txt'), 'utf8')).toBe('hola');
  } finally { await rm(cwd, { force: true, recursive: true }); }
});

it('[R134.7] comprueba permisos y tamaño por archivo dentro del lote de lectura', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-read-'));
  const { writeFile } = await import('node:fs/promises');
  try {
    await writeFile(join(cwd, 'ok'), 'a'.repeat(20000));
    await writeFile(join(cwd, 'private'), 'PROHIBIDO');
    const canUseTool = vi.fn(async (_: string, input: Record<string, unknown>) => String(input['file_path']).endsWith('private')
      ? { behavior: 'deny' as const, message: 'denegado' } : { behavior: 'allow' as const, updatedInput: input });
    const options = { cwd, tools: ['Read'], canUseTool };
    const file = { file_path: 'ok', limit: 16000 };
    const files = [file, { file_path: 'private' }, { file_path: '../fuera' }, file];
    const pages = await runLocal(options, 'Read', { files }, 'batch');
    expect(pages).not.toContain('PROHIBIDO');
    expect(pages).toContain('offset=16000');
    expect(canUseTool).toHaveBeenCalledTimes(3);
    expect(JSON.parse(pages).map((p: { page?: string }) => p.page?.length || 0).reduce((a: number,b: number) => a+b)).toBeLessThanOrEqual(24000);
    await expect(runLocal(options, 'Read', { files: Array(13).fill(file) }, 'many')).rejects.toThrow();
    await expect(runLocal(options, 'Read', { files: [{ ...file, files }] }, 'nested')).rejects.toThrow();
  } finally { await rm(cwd, { force: true, recursive: true }); }
});

it.each(['ok','deny','invalid','cancel'])('[R182.1] [R182.2] lote de escritura con autorización y eventos por archivo (%s)', async mode => {
  const cwd = await mkdtemp(join(tmpdir(),'orq-many-'));
  const files = ['a.txt','b.txt','c.txt'].map(file_path => ({ file_path, content: file_path }));
  if (mode === 'invalid') files[2]!.file_path = '../outside';
  const open = fake(JSON.stringify({ action: 'Write', value: JSON.stringify({ files, finish: 'Lote completo' }) }), finish('Revisar'));
  const query = createCodexQuery(open);
  const calls: unknown[] = [];
  const abortController = new AbortController();
  const run = async () => {
    const messages = [];
    for await (const m of query({ prompt: 'Escribe', options: { cwd, tools: ['Write'], abortController, reportTurns: true,
      canUseTool: async (_name,input) => {
        calls.push(input);
        if (calls.length === 2 && mode === 'cancel') abortController.abort();
        if (calls.length === 2 && mode === 'deny') return { behavior: 'deny', message: 'No' };
        return { behavior: 'allow', updatedInput: input };
      } } })) messages.push(m);
    return messages;
  };
  try {
    if (mode === 'cancel') await expect(run()).rejects.toThrow();
    else {
      const messages = await run();
      expect(messages.at(-1)?.result).toBe(mode === 'ok' ? 'Lote completo' : 'Revisar');
      expect(messages.filter(m => m.type === 'user')).toHaveLength(calls.length);
      expect(messages.filter(m => m.type === 'assistant' && JSON.stringify(m).includes('tool_use'))).toHaveLength(calls.length);
    }
    expect(calls).toHaveLength(mode === 'ok' ? 3 : mode === 'invalid' ? 0 : 2);
    if (mode !== 'invalid') expect(await readFile(join(cwd,'a.txt'),'utf8')).toBe('a.txt');
    if (mode === 'ok') expect(await readFile(join(cwd,'c.txt'),'utf8')).toBe('c.txt');
    else await expect(readFile(join(cwd,'c.txt'))).rejects.toThrow();
  } finally { await rm(cwd,{ recursive: true, force: true }); }
});
