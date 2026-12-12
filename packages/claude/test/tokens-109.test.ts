import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings, newAgent, newMcpServer, type AgentDefinition, type AgentRequest, type AgentStreamEvent, type AppSettings } from '@orquestador/core';
import { ClaudeAdapter, MessageMapper, type ClaudeEnvironment, type ClaudeQueryOptions, type QueryFn, type ResolvedMcp, type SdkMessage } from '../src';
import { FILE_MCP_TOOLS, fallbackStream, fileMcpTools, isMcpWrite } from '../src/adapter';
import { WORK_RULE, buildSystemPrompt } from '../src/prompt';
import { ASSISTANT_SYSTEM_PROMPT, SPLIT_RULE } from '../src/assistant';

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'orq-109-'));
  await fs.writeFile(path.join(root, 'a.txt'), 'antes');
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const fsMcp: ResolvedMcp = { def: { ...newMcpServer('archivos', 'Archivos'), command: 'npx', args: ['@modelcontextprotocol/server-filesystem'] }, secrets: {} };
const init = (sessionId: string): SdkMessage => ({ type: 'system', subtype: 'init', session_id: sessionId }) as SdkMessage;
const result = (text = 'Hecho'): SdkMessage => ({ type: 'result', subtype: 'success', is_error: false, result: text, usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0 });
const said = (text: string): SdkMessage => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function env(agent: Partial<AgentDefinition> = {}, settings: Partial<AppSettings> = {}): ClaudeEnvironment {
  const a = { ...newAgent('dev', 'Dev'), mcpIds: ['archivos'], ...agent };
  return {
    projectRoot: root,
    settings: () => ({ ...defaultSettings(), permissions: 'full', ...settings }),
    apiKey: async () => undefined,
    loadAgent: async () => a,
    loadContexts: async () => [],
    loadSkills: async () => [],
    loadMcp: async () => [fsMcp],
    workFolder: async () => root,
    backup: async () => undefined,
  };
}

const request = (over: Partial<AgentRequest> = {}): AgentRequest => ({ nodeId: 'n1', agentId: 'dev', input: { text: 'Haz la tarea', files: [] }, attempt: 1, ask: async () => '', previousAnswers: [], ...over });

async function run(e: ClaudeEnvironment, query: QueryFn, r = request()): Promise<AgentStreamEvent[]> {
  const out: AgentStreamEvent[] = [];
  for await (const ev of new ClaudeAdapter(e, query).run(r, new AbortController().signal)) out.push(ev);
  return out;
}

describe('SPEC-109 · sesiones en el adaptador', () => {
  it('[R109.4] el mensaje de inicio da la sesión del intento y la sesión se guarda', async () => {
    let seen: ClaudeQueryOptions | undefined;
    const query: QueryFn = async function* ({ options }) {
      seen = options;
      yield init('s1');
      yield result();
    };
    const out = await run(env(), query);
    expect(out.find((e) => e.type === 'session')).toEqual({ type: 'session', sessionId: 's1' });
    expect(seen!.persistSession).toBe(true);
    expect(seen!.resume).toBeUndefined();
  });

  it('[R109.5] al continuar se envía solo el mensaje nuevo y la sesión anterior', async () => {
    const seen: { prompt: string; resume?: string }[] = [];
    const query: QueryFn = async function* ({ prompt, options }) {
      seen.push({ prompt, ...(options.resume ? { resume: options.resume } : {}) });
      yield init('s1');
      yield said('sigo');
      yield result();
    };
    const out = await run(env(), query, request({ resume: { sessionId: 's1', message: 'Continúa donde lo dejaste.' } }));
    expect(seen).toEqual([{ prompt: 'Continúa donde lo dejaste.', resume: 's1' }]);
    expect(out.find((e) => e.type === 'session')).toEqual({ type: 'session', sessionId: 's1', resumed: true });
  });

  it('[R109.6] [R109.7] si la sesión ya no se puede abrir, se repite de cero con el prompt completo en el mismo intento', async () => {
    const seen: { prompt: string; resume?: string }[] = [];
    const query: QueryFn = async function* ({ prompt, options }) {
      seen.push({ prompt, ...(options.resume ? { resume: options.resume } : {}) });
      if (options.resume) throw new Error('No conversation found with session ID: s1');
      yield init('s2');
      yield result();
    };
    const out = await run(env(), query, request({ resume: { sessionId: 's1', message: 'Continúa.' } }));
    expect(seen).toHaveLength(2);
    expect(seen[1]!.resume).toBeUndefined();
    expect(seen[1]!.prompt).toContain('Haz la tarea');
    expect(out.find((e) => e.type === 'session')).toEqual({ type: 'session', sessionId: 's2' });
    expect(out.find((e) => e.type === 'result')).toMatchObject({ text: 'Hecho' });
  });

  it('[R109.7] si la sesión continuada ya respondió y luego falla, no se repite: el error sube', async () => {
    let calls = 0;
    const stream = async function* (resume: { sessionId: string; message: string } | undefined) {
      calls++;
      yield resume ? 'continuada' : 'nueva';
      throw new Error('corte');
    };
    let started = false;
    const seen: string[] = [];
    await expect(
      (async () => {
        for await (const m of fallbackStream(stream, { sessionId: 's', message: 'm' }, () => started, () => undefined)) {
          seen.push(m);
          started = true;
        }
      })(),
    ).rejects.toThrow('corte');
    expect(calls).toBe(1);
    expect(seen).toEqual(['continuada']);
  });

  it('[R109.2] el uso lleva los turnos, lo escrito en caché y el contexto del último turno', () => {
    const m = new MessageMapper();
    m.map({ type: 'assistant', message: { content: [], usage: { input_tokens: 5, cache_read_input_tokens: 40_000, cache_creation_input_tokens: 2_000 } } } as SdkMessage);
    const u = m.map({ ...result(), num_turns: 6, usage: { input_tokens: 10, cache_creation_input_tokens: 2_000, cache_read_input_tokens: 90_000, output_tokens: 50 } } as SdkMessage).find((e) => e.type === 'usage');
    expect(u).toMatchObject({ inputTokens: 92_010, cachedTokens: 90_000, cacheWriteTokens: 2_000, turns: 6, lastContextTokens: 42_005 });
  });
});

describe('SPEC-109 · herramientas', () => {
  it('[R109.12] las herramientas de archivos de un MCP no se ofrecen salvo que la ficha las mantenga', async () => {
    let seen: ClaudeQueryOptions | undefined;
    const query: QueryFn = async function* ({ options }) {
      seen = options;
      yield result();
    };
    await run(env(), query);
    expect(seen!.disallowedTools).toEqual(fileMcpTools(['archivos']));
    expect(seen!.disallowedTools).toContain('mcp__archivos__write_file');
    expect(FILE_MCP_TOOLS).toContain('edit_file');
    await run(env({ keepFileMcp: true }), query);
    expect(seen!.disallowedTools).toBeUndefined();
  });

  it('[R109.13] un agente de solo lectura o un verificador no reciben las herramientas de escritura', async () => {
    let seen: ClaudeQueryOptions | undefined;
    const query: QueryFn = async function* ({ options }) {
      seen = options;
      yield result();
    };
    await run(env(), query);
    expect(seen!.tools).toEqual(expect.arrayContaining(['Write', 'Edit']));
    await run(env({ permissions: 'readonly' }), query);
    for (const t of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) expect(seen!.tools).not.toContain(t);
    expect(seen!.tools).toContain('Read');
  });

  it('[R109.14] lo que escribe una herramienta MCP se registra como lo de un comando', async () => {
    expect(isMcpWrite('mcp__archivos__write_file')).toBe(true);
    expect(isMcpWrite('mcp__archivos__read_file')).toBe(false);
    expect(isMcpWrite('mcp__memoria_proyecto__save')).toBe(false);
    expect(isMcpWrite('Write')).toBe(false);
    const query: QueryFn = async function* ({ options }) {
      const tool = 'mcp__archivos__write_file';
      yield { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'm1', name: tool, input: { path: 'b.txt' } }] } } as SdkMessage;
      expect(await options.canUseTool!(tool, { path: 'b.txt' }, { toolUseID: 'm1' } as never)).toMatchObject({ behavior: 'allow' });
      await fs.writeFile(path.join(root, 'b.txt'), 'nuevo');
      yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'm1', content: 'ok' }] } } as SdkMessage;
      yield result();
    };
    const out = await run(env({ keepFileMcp: true }), query);
    expect(out.filter((e) => e.type === 'file')).toEqual([{ type: 'file', path: 'b.txt', change: 'created', via: 'command' }]);
  });
});

describe('SPEC-109 · salidas largas', () => {
  it('[R109.15] la salida de los comandos tiene un tope configurable, 15.000 caracteres por defecto', async () => {
    let seen: ClaudeQueryOptions | undefined;
    const query: QueryFn = async function* ({ options }) {
      seen = options;
      yield result();
    };
    await run(env(), query);
    expect(seen!.env!['BASH_MAX_OUTPUT_LENGTH']).toBe('15000');
    await run(env({}, { commandOutputChars: 4000 }), query);
    expect(seen!.env!['BASH_MAX_OUTPUT_LENGTH']).toBe('4000');
  });
});

describe('SPEC-109 · coste de una sesión continuada', () => {
  const call = (id: string, input: number): SdkMessage => ({ type: 'assistant', message: { id, content: [], usage: { input_tokens: input } } }) as SdkMessage;
  const done = (input: number, output: number, cost: number): SdkMessage => ({ ...result(), usage: { input_tokens: input, output_tokens: output }, total_cost_usd: cost });
  const previous = { inputTokens: 50_000, outputTokens: 2_000, costUsd: 0.286 };

  it('[R109.23] si el total del SDK incluye la ronda anterior, se resta lo ya contado y queda el total original', () => {
    const m = new MessageMapper();
    m.previous = previous;
    m.map(call('m1', 10_000));
    m.map(call('m1', 10_000));
    m.map(call('m2', 12_000));
    const u = m.map(done(72_000, 2_500, 0.423)).find((e) => e.type === 'usage');
    expect(u).toMatchObject({ inputTokens: 22_000, outputTokens: 500, reported: { inputTokens: 72_000, outputTokens: 2_500, costUsd: 0.423 } });
    expect((u as { costUsd: number }).costUsd).toBeCloseTo(0.137, 6);
  });

  it('[R109.23] si el total es solo de esta ronda, no se resta nada', () => {
    const m = new MessageMapper();
    m.previous = previous;
    m.map(call('m1', 10_000));
    m.map(call('m2', 12_000));
    const u = m.map(done(22_000, 500, 0.137)).find((e) => e.type === 'usage');
    expect(u).toEqual({ type: 'usage', inputTokens: 22_000, outputTokens: 500, lastContextTokens: 12_000, costUsd: 0.137 });
  });

  it('[R109.23] sin el uso de cada llamada no hay con qué comparar y no se resta nada', () => {
    const m = new MessageMapper();
    m.previous = previous;
    const u = m.map(done(72_000, 2_500, 0.423)).find((e) => e.type === 'usage');
    expect(u).toMatchObject({ inputTokens: 72_000, costUsd: 0.423 });
  });

  it('[R109.23] el adaptador pasa lo ya contado de la sesión al continuarla', async () => {
    const query: QueryFn = async function* () {
      yield init('s1');
      yield call('m1', 20_000);
      yield done(70_000, 2_100, 0.4);
    };
    const out = await run(env(), query, request({ resume: { sessionId: 's1', message: 'Sigue.', reported: previous } }));
    expect(out.find((e) => e.type === 'usage')).toMatchObject({ inputTokens: 20_000, outputTokens: 100, reported: { inputTokens: 70_000 } });
  });
});

describe('SPEC-109 · prompt para la caché', () => {
  const sys = (a: Partial<AgentDefinition>, folder = { text: '- a.txt' }, opts: Parameters<typeof buildSystemPrompt>[5] = {}) =>
    buildSystemPrompt({ ...newAgent(a.id ?? 'x', a.name ?? 'X'), description: 'hace cosas', instructions: 'instrucciones', ...a }, [], [], folder, undefined, { level: 'auto', projectRoot: '/proy', ...opts });

  it('[R109.16] dos agentes con el mismo nivel comparten el principio del prompt hasta lo suyo; la carpeta va al final', () => {
    const one = sys({ id: 'a', name: 'Diseño', instructions: 'Diseña' }, { text: '- a.txt' }, { git: 'Rama: x' });
    const two = sys({ id: 'b', name: 'Código', instructions: 'Programa' }, { text: '- b.txt' });
    const cut = one.indexOf('## Tu papel');
    expect(cut).toBeGreaterThan(0);
    expect(two.slice(0, cut)).toBe(one.slice(0, cut));
    expect(one.indexOf('Diseña')).toBeGreaterThan(cut);
    expect(one.indexOf('Rama: x')).toBeGreaterThan(one.indexOf('Diseña'));
    expect(one.trimEnd().endsWith('- a.txt')).toBe(true);
  });

  it('[R109.16] la memoria del proyecto va antes de lo del agente', () => {
    const p = sys({ instructions: 'Diseña' }, undefined, { projectMemory: 'usa tabs' });
    expect(p.indexOf('<memoria_proyecto>')).toBeLessThan(p.indexOf('## Tu papel'));
  });

  it('[R109.11] el prompt pide no volver a explorar, leer solo lo necesario y juntar lecturas y comandos', () => {
    expect(sys({})).toContain(WORK_RULE);
    expect(WORK_RULE).toContain('no vuelvas a explorar');
    expect(WORK_RULE).toContain('junta varias lecturas en un mismo turno');
    expect(WORK_RULE).toContain('una sola llamada a Bash');
  });
});

describe('SPEC-109 · el asistente no divide lo que cabe en una sesión', () => {
  it('[R109.20] propone un solo agente por defecto y lo explica con las mediciones, sin negar lo que mejora el diseño', () => {
    expect(ASSISTANT_SYSTEM_PROMPT).toContain(SPLIT_RULE);
    expect(SPLIT_RULE).toContain('UN SOLO agente');
    expect(SPLIT_RULE).toContain('entre un 53 % y un 186 % más');
    expect(SPLIT_RULE).toContain('tareas que se comprueban con casos');
  });

  it('[R109.21] solo reparte con un motivo de la lista, también especialidades con skills para diseño o experiencia de uso', () => {
    for (const reason of ['en paralelo', 'permisos, herramientas o modelos distintos', 'revisión independiente', 'no cabe en una sesión', 'especialidades distintas con skills', 'experiencia de uso']) expect(SPLIT_RULE).toContain(reason);
    expect(SPLIT_RULE).toContain('di cuál');
  });

  it('[R109.22] [R109.12] al repartir estima los turnos de más y ofrece hacerlo con uno; avisa de los MCP de archivos', () => {
    expect(SPLIT_RULE).toContain('turnos de más');
    expect(SPLIT_RULE).toContain('«hazlo con un solo agente»');
    expect(SPLIT_RULE).toContain('keepFileMcp');
  });
});
