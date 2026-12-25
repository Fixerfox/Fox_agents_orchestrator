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

it('[R174.1] [R174.2] reparte páginas de auditoría sin saltarse permisos ni ocultar recortes', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-audit-'));
  const canUseTool = vi.fn(async () => ({ behavior: 'allow' as const, updatedInput: {} }));
  const files = ['a','b','c','d'].map(file_path => ({ file_path }));
  const options = { cwd, tools: ['Read'], canUseTool, compactRead: true };
  const read = async () => JSON.parse(await runLocal(options, 'Read', { files }, 'batch')) as { page: string }[];
  try {
    const sizes = [4000, 10000, 2000, 1000];
    for (const [i,f] of files.entries()) await writeFile(join(cwd, f.file_path), 'x'.repeat(sizes[i]!));
    expect((await read()).map(r => r.page.length)).toEqual(sizes);
    expect(canUseTool).toHaveBeenCalledTimes(4);
    await writeFile(join(cwd, 'a'), 'x'.repeat(22000));
    const pages = await read();
    expect(pages.reduce((s,p) => s + p.page.length,0)).toBeLessThanOrEqual(24000);
    expect(pages[0]?.page).toContain('offset=');
    expect(pages[3]?.page).toHaveLength(1000);
    const mixed = await runLocal(options, 'Read', { files: [{ file_path: 'b', limit: 50 }, { file_path: '../outside' }] }, 'batch');
    expect(mixed).toContain('offset=50');
    expect(mixed).toContain('denegada');
  } finally { await rm(cwd, { recursive: true }); }
});

it('[R175.1] [R175.2] conserva ventanas sucesivas y comprueba contenido, filtros, refresco y permisos', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-windows-'));
  const canUseTool = vi.fn(async () => ({ behavior: 'allow' as const, updatedInput: {} }));
  const pages = new Map<string,string>();
  const file_path = 'doc.txt';
  const read = (offset: number, limit: number, extra = {}) => runLocal({ cwd, tools: ['Read'], canUseTool }, 'Read',
    { file_path, offset, limit, ...extra }, 'id', pages);
  try {
    const value = 'a'.repeat(900) + 'b'.repeat(900) + 'c'.repeat(900);
    await writeFile(join(cwd,file_path),value);
    await read(0,900);
    await read(900,900);
    expect(await read(0,1800)).toContain('[0,1800)');
    expect(await read(0,900,{ find: 'aa' })).toContain('a'.repeat(900));
    expect(await read(0,900,{ refresh: true })).toContain('a'.repeat(900));
    await writeFile(join(cwd,file_path),value.replace('b','z'));
    expect(await read(0,1800)).toContain('z');
    expect(canUseTool).toHaveBeenCalledTimes(6);
    for (let i=0;i<30;i++) await read(0,900,{ find: 'a'.repeat(i+1) });
    expect(pages.size).toBeLessThanOrEqual(24);
  } finally { await rm(cwd, { recursive: true }); }
});

it('[R178.1] [R178.2] integra fuentes completas, envía cambios exactos y permite renovar la lectura', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orq-integrate-'));
  const canUseTool = vi.fn(async () => ({ behavior: 'allow' as const, updatedInput: {} }));
  const options = { cwd, tools: ['Read','Write'], reportTurns: true, canUseTool };
  const pages = new Map<string,string>();
  const file_path = 'doc.txt';
  const content = (s: string) => 'a'.repeat(2500) + s + 'b'.repeat(3000);
  const read = (refresh = false) => runLocal(options, 'Read', { file_path, refresh, limit: 9000 }, 'r', pages);
  try {
    await writeFile(join(cwd,file_path),content('antes'));
    await writeFile(join(cwd,'otro.txt'),'x'.repeat(6000));
    const first = await runLocal(options,'Read',{ files: [{ file_path },{ file_path: 'otro.txt' }] },'batch',pages);
    expect(first).toContain(content('antes'));
    expect(first).toContain('x'.repeat(6000));
    await writeFile(join(cwd,file_path),content('después'));
    const delta = await read();
    const patch = /sustituye \[(\d+),(\d+)\) por (".*")\. Prefijo/.exec(delta)!;
    const before = content('antes');
    expect(before.slice(0,Number(patch[1])) + JSON.parse(patch[3]!) + before.slice(Number(patch[2]))).toBe(content('después'));
    expect(delta.length).toBeLessThan(400);
    expect(await read(true)).toBe(content('después'));
    expect(canUseTool).toHaveBeenCalledTimes(4);
  } finally { await rm(cwd, { recursive: true }); }
});
