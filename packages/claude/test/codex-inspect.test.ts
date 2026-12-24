import { expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCodexQuery } from '../src/codex';
import { readPage } from '../src/codex-files';
import { inspect, toolPayload } from '../src/codex-inspect';

it('[R137.2] filtra varios literales en una pasada y pagina sin perder líneas', () => {
  const data = 'A.b dos\nuno\ndos\ndos\naxb';
  const find = ['a.b','DOS'];
  expect(readPage(data, { find })).toBe('A.b dos\ndos\ndos');
  expect(readPage(data, { find, offset: 8 })).toBe('dos\ndos');
  expect(() => readPage(data, { find: Array(13).fill('a') })).toThrow();
});

it('[R137.4] evita escapes extra sin redondear números del servidor', () => {
  const data = '{"id":9007199254740993,"text":"hola"}';
  expect(toolPayload('mcp', false, data)).toContain(data);
  expect(JSON.parse(toolPayload('Read', false, '{x')).result).toBe('{x');
});

it('[R137.1] [R137.3] [R137.4] compara turnos y contexto acumulado con permisos individuales y resultados idénticos', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-inspect-'));
  const files = ['a','b','c','d','oculto'];
  try {
    for (const f of files) await writeFile(join(cwd, f), f.repeat(1200));
    const queries = [{ path: '.' }, ...files.map(file_path => ({ file_path }))];
    async function run(batch: boolean) {
      const steps = batch ? [{ action: 'Inspect', value: JSON.stringify({ queries }) }] :
        queries.map(q => ({ action: 'path' in q ? 'Glob' : 'Read', value: JSON.stringify(q) }));
      let size = 0, context = 0;
      const outputs: string[] = [];
      const model = vi.fn(async (input: string) => {
        size += input.length;
        context += size;
        expect(input).not.toContain('ocultooculto');
        const reply = JSON.stringify(steps.shift() ?? { action: 'finish', value: 'Fin' });
        size += reply.length;
        return { finalResponse: reply, usage: null };
      });
      const canUseTool = vi.fn(async (_: string, input: Record<string, unknown>) => String(input['file_path']).endsWith('oculto')
        ? { behavior: 'deny' as const, message: 'denegado' } : { behavior: 'allow' as const, updatedInput: input });
      const query = createCodexQuery(async () => ({ run: model }));
      for await (const event of query({ prompt: 'Consulta', options: { cwd, compactRead: true, tools: ['Read','Glob'], canUseTool } })) {
        if (event.type === 'user') outputs.push(JSON.stringify(event.message));
      }
      expect(canUseTool).toHaveBeenCalledTimes(6);
      expect(outputs).toHaveLength(6);
      expect(outputs[5]).toContain('"is_error":true');
      return { context, turns: model.mock.calls.length, data: outputs.slice(0,5).map(s => JSON.parse(s).content[0].content) };
    }
    const before = await run(false), after = await run(true);
    expect(after.data).toEqual(before.data);
    expect([before.turns,after.turns]).toEqual([7,2]);
    expect(after.context).toBeLessThan(before.context / 2);
    console.info('Caracteres acumulados', before.context, after.context);
  } finally { await rm(cwd, { recursive: true }); }
});

it('[R137.1] rechaza escrituras y respeta cancelación antes del permiso', async () => {
  const abortController = new AbortController();
  const canUseTool = vi.fn();
  const options = { abortController, canUseTool, tools: ['Glob','Read'] };
  const q = { path: '.' };
  expect((await inspect(options, [q,{ file_path: 'x', content: 'y' }], new Map()).next()).done).toBe(true);
  const batch = inspect(options, [q,q], new Map());
  await batch.next();
  abortController.abort();
  await expect(batch.next()).rejects.toThrow();
  expect(canUseTool).not.toHaveBeenCalled();
});
