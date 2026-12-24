import { expect, it, vi } from 'vitest';
import { toolCatalog, describeTools } from '../src/codex-context';
import { runLocal } from '../src/codex-files';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('[R136.2] catálogo compacto conserva contratos completos y rechaza nombres ajenos', () => {
  const tools = Array.from({ length: 60 }, (_, i) => ({ name: 'consulta' + i, description: 'Texto'.repeat(100), inputSchema: { type: 'object' } }));
  const c = toolCatalog(tools);
  expect(c.text.length).toBeLessThan(JSON.stringify(tools).length / 2);
  expect(JSON.parse(describeTools(c.deferred, ['consulta5']))).toEqual([tools[5]]);
  expect(describeTools(c.deferred, ['privada'])).toContain('exactos');
});

it('[R136.3] lecturas por lote comprueban permisos, cambios y refresco', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-read-'));
  const canUseTool = vi.fn(async () => ({ behavior: 'allow' as const, updatedInput: {} }));
  const pages = new Map<string,string>();
  const read = (refresh = false) => runLocal({ cwd, tools: ['Read'], canUseTool }, 'Read', { files: [{ file_path: 'a.txt', refresh }] }, 'id', pages);
  try {
    await writeFile(join(cwd, 'a.txt'), 'a'.repeat(3000));
    const first = await read();
    expect(first).toContain('a'.repeat(3000));
    expect((await read()).length).toBeLessThan(150);
    expect(await read(true)).toBe(first);
    await writeFile(join(cwd, 'a.txt'), 'b'.repeat(3000));
    expect(await read()).toContain('b'.repeat(3000));
    expect(canUseTool).toHaveBeenCalledTimes(4);
  } finally { await rm(cwd, { recursive: true }); }
});
it('[R136.2] marca el fallo interno MCP y elimina el duplicado textual', async () => {
  const { CodexMcp } = await import('../src/codex-mcp');
  const client = new CodexMcp();
  const body = { success: false, error: 'Importación fallida' };
  const text = JSON.stringify(body);
  client.tools.set('mock', {
    description: '', inputSchema: {}, validate: () => true,
    call: async () => ({ content: [{ type: 'text' as const, text }], structuredContent: body }),
  });
  const result = await client.invoke({ canUseTool: async () => ({ behavior: 'allow', updatedInput: {} }) }, 'mock', {}, '1');
  expect(result).toMatchObject({ failed: true, text });
});
