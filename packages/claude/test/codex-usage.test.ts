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
