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

it('[R155.1] [R155.2] [R156.1] coteja escrituras y entrega diferencias solo tras revalidar el intervalo', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-overlap-'));
  const canUseTool = vi.fn(async () => ({ behavior: 'allow' as const, updatedInput: {} }));
  const options = { cwd, tools: ['Read','Write'], canUseTool };
  const pages = new Map<string,string>();
  const file_path = 'doc.txt';
  const content = 'a'.repeat(1600) + 'b'.repeat(1400);
  const read = (offset: number, limit: number, refresh = false) =>
    runLocal(options, 'Read', { file_path, offset, limit, refresh }, 'r', pages);
  try {
    expect(await runLocal(options, 'Write', { file_path, content }, 'w', pages)).toContain('cotejado');
    expect(await read(300, 900)).toContain('offset=1200');
    expect(await read(300, 900)).not.toContain('a'.repeat(512));
    expect(await read(0, 1600, true)).toContain('a'.repeat(1600));
    const delta = await read(800, 1400);
    expect(delta).toContain('b'.repeat(600));
    expect(delta).not.toContain('a'.repeat(512));
    await writeFile(join(cwd, file_path), 'z'.repeat(3000));
    expect(await read(800, 1400)).toContain('z'.repeat(1400));
    await writeFile(join(cwd, file_path), 'z'.repeat(1600));
    expect(await read(800, 1400)).toContain('Fin en 1600');
    expect(canUseTool).toHaveBeenCalledTimes(7);
  } finally { await rm(cwd, { recursive: true }); }
});

it('[R156.2] conserva esquemas nuevos y permite refrescar los anteriores', () => {
  const seen = new Set<string>();
  const tools = new Map(['a','b'].map(name => [name, { name, description: 'contrato ' + name }]));
  const first = describeTools(tools, ['a'], seen);
  const second = describeTools(tools, ['a','b'], seen);
  expect(second).not.toContain('contrato a');
  expect(second).toContain('contrato b');
  expect(describeTools(tools, ['a'], seen, true)).toBe(first);
  expect(describeTools(tools, ['otro'], seen)).toContain('exactos');
});
