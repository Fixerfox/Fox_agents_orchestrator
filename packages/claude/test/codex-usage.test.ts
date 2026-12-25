import { access, readFile } from 'node:fs/promises';
import type { CodexOptions, ThreadOptions } from '@openai/codex-sdk';
import { expect, it, vi } from 'vitest';
import { createCodexQuery, codexServer } from '../src/codex';
import { MessageMapper } from '../src/mapper';
import type { ClaudeQueryOptions, QueryFn, SdkMcpServer, SdkMessage } from '../src/sdk-types';

async function collect(query: QueryFn, options: ClaudeQueryOptions) {
  const messages: SdkMessage[] = [];
  for await (const m of query({ prompt: 'DATOS-PRIVADOS', options })) messages.push(m);
  return messages.at(-1)!;
}

it.each([false, true])('[R129.1] [R129.5] conserva la consulta completa y retira el perfil sin datos incluso si falla (%s)', async fail => {
  let file = '';
  const open = async (config: CodexOptions) => {
    file = String(config.config?.['model_instructions_file']);
    expect(await readFile(file, 'utf8')).not.toMatch(/DATOS-PRIVADOS|CRITERIOS/);
    expect(config.config?.['skills']).toEqual({ include_instructions: false });
    return { async run(input: string) {
      expect(input).toContain('CRITERIOS');
      expect(input).toContain('DATOS-PRIVADOS');
      if (fail) throw new Error('Simulación fallida');
      return { finalResponse: 'Listo', usage: null };
    } };
  };
  const result = collect(createCodexQuery(open), { tools: [], systemPrompt: 'CRITERIOS', maxTurns: 1 });
  if (fail) await expect(result).rejects.toThrow(/Simulación fallida/);
  else expect((await result).result).toBe('Listo');
  await expect(access(file)).rejects.toMatchObject({ code: 'ENOENT' });
});

it.each([2, 3])('[R129.1] [R129.2] [R129.4] uso acumulado de un hilo con MCP hasta el turno %i, sin duplicar entrada, caché ni razonamiento', async maxTurns => {
  const tool = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'Dato' }] }));
  const server = await codexServer('prueba', [{ name: 'consulta', description: 'Consulta', params: {}, handler: tool }]);
  const open = async (config: CodexOptions, options: ThreadOptions) => {
    expect(config.config).not.toHaveProperty('model_instructions_file');
    expect(config.config?.['skills']).toEqual({ include_instructions: false });
    expect(options).toMatchObject({ model: 'gpt-5.4', modelReasoningEffort: 'high', sandboxMode: 'read-only' });
    let turns = 0;
    return { async run(input: string) {
      if (!turns) {
        expect(input).toContain('SKILL-ASIGNADA');
        expect(input).toContain('mcp__prueba__consulta');
      }
      turns++;
      return {
        finalResponse: JSON.stringify(turns === 3 ? { action: 'finish', value: 'Listo' } : { action: 'mcp__prueba__consulta', value: '{}' }),
        usage: { input_tokens: 100 * turns, output_tokens: 10 * turns, cached_input_tokens: 40 * turns,
          cache_write_input_tokens: 20 * turns, reasoning_output_tokens: 5 * turns },
      };
    } };
  };
  const query = createCodexQuery(open);
  const options: ClaudeQueryOptions = { tools: [], model: 'gpt-5.4', reasoning: 'high', maxTurns,
    systemPrompt: 'SKILL-ASIGNADA', mcpServers: { prueba: server as SdkMcpServer },
    canUseTool: async () => ({ behavior: 'allow', updatedInput: {} }) };
  // Dos hilos independientes, incluido el caso de agotamiento de turnos.
  for (let i = 0; i < 2; i++) {
    const result = await collect(query, options);
    expect(result.is_error ?? false).toBe(maxTurns === 2);
    expect(new MessageMapper(undefined).usageOf(result)[0]).toMatchObject({
      inputTokens: 100 * maxTurns, outputTokens: 10 * maxTurns, cachedTokens: 40 * maxTurns,
      cacheWriteTokens: 20 * maxTurns, turns: maxTurns,
    });
  }
  expect(tool).toHaveBeenCalledTimes(4);
});

it('[R134.3] [R134.4] reanuda el hilo real y solo cobra el incremento, con instrucciones breves de consulta', async () => {
  const query = createCodexQuery(async (config, _, resume) => {
    expect(resume).toBe('thread');
    expect(config.config?.['features']).toMatchObject({ goals: false, computer_use: false, plugins: false });
    expect(await readFile(String(config.config?.['model_instructions_file']), 'utf8')).toContain('action/value');
    return { id: 'thread', async run() {
      return { finalResponse: '{"action":"finish","value":"ok"}', usage: {
        input_tokens: 300, cache_write_input_tokens: 0, cached_input_tokens: 115, output_tokens: 20, reasoning_output_tokens: 0,
      } };
    } };
  });
  const mapper = new MessageMapper(undefined);
  mapper.codexCumulative = mapper.resumed = true;
  mapper.previous = { inputTokens: 140, outputTokens: 12, cachedTokens: 35, turns: 2 };
  const events = [];
  for await (const m of query({ prompt: 'Revisa', options: { resume: 'thread', persistSession: true, compactRead: true, tools: ['Read'] } }))
    events.push(...mapper.map(m));
  expect(events).toContainEqual({ type: 'session', sessionId: 'thread', resumed: true });
  expect(events).toContainEqual(expect.objectContaining({ type: 'usage', inputTokens: 160, outputTokens: 8, cachedTokens: 80, turns: 1 }));
});

it('[R134.5] comunica el incremento antes de la acción y conserva las cifras al cancelar', async () => {
  const action = vi.fn();
  const server = await codexServer('test',[{name:'read',description:'Lee',params:{},handler:action}]);
  const query = createCodexQuery(async () => ({ async run() {
    return { finalResponse: '{"action":"mcp__test__read","value":"{}"}', usage: { input_tokens: 300, cached_input_tokens: 115, cache_write_input_tokens: 0, output_tokens: 20, reasoning_output_tokens: 0 } };
  } }));
  const mapper = new MessageMapper(undefined);
  mapper.codexCumulative = true;
  mapper.previous = { inputTokens: 140, outputTokens: 12, cachedTokens: 35, turns: 2 };
  const events: ReturnType<MessageMapper['map']> = [];
  const abortController = new AbortController();
  const options = { abortController, reportTurns: true, tools: [], mcpServers: { test: server as SdkMcpServer } };
  const run = async () => {
    for await (const m of query({ prompt: 'Lee', options })) {
      events.push(...mapper.map(m));
      if (events.length) abortController.abort();
    }
  };
  await expect(run()).rejects.toThrow();
  expect(action).not.toHaveBeenCalled();
  expect(events).toMatchObject([{ type: 'usage', inputTokens: 160, outputTokens: 8, cachedTokens: 80, turns: 1 }]);
  expect(mapper.map({ type: 'system', subtype: 'codex_usage', usage: { input_tokens: 300, cache_read_input_tokens: 170, output_tokens: 25 }, num_turns: 1 }))
    .toMatchObject([{ inputTokens: 170, outputTokens: 5, cachedTokens: 55, turns: 1 }]);
});

it('[R134.6] pagina con límites, conserva el filtro literal y no pierde la última página', async () => {
  const { readPage } = await import('../src/codex-files');
  expect(readPage('x'.repeat(4000), {})).toContain('offset=3500');
  expect(readPage('x'.repeat(20000), { limit: 50000 })).toContain('offset=16000');
  const data = 'a.b\naxb\nA.B';
  expect(readPage(data, { find: 'a.b', limit: 4 })).toContain('offset=4');
  expect(readPage(data, { find: 'a.b', offset: 4 })).toBe('A.B');
});
it('[R136.3] corrige JSON en el mismo hilo sin ejecutar argumentos inválidos', async () => {
  const run = vi.fn().mockResolvedValueOnce({ finalResponse: JSON.stringify({ action: 'Read', value: '{' }) })
    .mockResolvedValueOnce({ finalResponse: JSON.stringify({ action: 'finish', value: 'Listo' }) });
  const open = vi.fn(async () => ({ run }));
  const canUseTool = vi.fn();
  expect((await collect(createCodexQuery(open), { tools: ['Read'], maxTurns: 2, canUseTool })).result).toBe('Listo');
  expect(open).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[1]?.[0]).toContain('Corrige el JSON');
  expect(canUseTool).not.toHaveBeenCalled();
});

it('[R140.2] perfil local de escritura efímero conserva las instrucciones en el hilo', async () => {
  let profile = '';
  const query = createCodexQuery(async config => {
    profile = String(config.config?.['model_instructions_file']);
    const role = await readFile(profile, 'utf8');
    expect(role).toContain('implementación');
    expect(role).not.toContain('PRIVADO');
    return { async run(input) {
      expect(input).toContain('PRIVADO');
      expect(input).toContain('Write');
      return { finalResponse: JSON.stringify({ action: 'finish', value: 'ok' }), usage: null };
    } };
  });
  await collect(query, { persistSession: true, reportTurns: true, systemPrompt: 'PRIVADO', tools: ['Write','Read'] });
  await expect(access(profile)).rejects.toThrow();
});

it.each([true,false])('[R141.2] cierre en un turno solo con escritura permitida %s', async allow => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const cwd = await mkdtemp(join(tmpdir(), 'orq-final-'));
  try {
    const value = JSON.stringify({ file_path: 'x.txt', content: 'abc', finish: 'FIN_OK' });
    const run = vi.fn(async () => ({ finalResponse: JSON.stringify({ action: 'Write', value }), usage: null }));
    const events = [];
    const query = createCodexQuery(async () => ({ run }));
    for await (const event of query({ prompt: 'Crear', options: { cwd, tools: ['Write'], maxTurns: 1,
      canUseTool: async () => allow ? { behavior: 'allow', updatedInput: {} } : { behavior: 'deny', message: 'No' } } })) events.push(event);
    expect(run).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(events).includes('FIN_OK')).toBe(allow);
    expect(events.at(-1)?.result).toBe(allow ? 'FIN_OK' : undefined);
    if (allow) expect(await readFile(join(cwd, 'x.txt'), 'utf8')).toBe('abc');
    else await expect(access(join(cwd, 'x.txt'))).rejects.toThrow();
  } finally { await rm(cwd, { recursive: true }); }
});

it('[R204.1] la lectura previa usa la política por archivo y comunica denegaciones antes del primer turno', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const cwd = await mkdtemp(join((await import('node:os')).tmpdir(),'orq-pre-'));
  try {
    await writeFile(join(cwd,'a.ts'),'texto autorizado');
    await writeFile(join(cwd,'b.ts'),'texto restringido');
    const canUseTool = vi.fn(async (_: string, args: Record<string,unknown>) => String(args['file_path']).endsWith('a.ts') ?
      {behavior:'allow' as const,updatedInput:args} : {behavior:'deny' as const,message:'No'});
    const query = createCodexQuery(async () => ({async run(input) {
      expect(input).toContain('texto autorizado');
      expect(input).not.toContain('texto restringido');
      expect(input).toContain('denegada');
      return {finalResponse:JSON.stringify({action:'finish',value:'Listo'}),usage:null};
    }}));
    const messages = [];
    for await (const event of query({prompt:'Revisa',options:{cwd,tools:['Read'],reportTurns:true,compactRead:true,
      initialReads:['a.ts','b.ts'],canUseTool}})) messages.push(event);
    expect(canUseTool).toHaveBeenCalledTimes(2);
    expect(messages.slice(0,2).map(m => m.type)).toEqual(['assistant','user']);
    expect(JSON.stringify(messages[1])).toContain('"is_error":true');
  } finally { await rm(cwd,{recursive:true,force:true}); }
});
