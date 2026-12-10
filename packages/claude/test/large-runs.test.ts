import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings, newAgent } from '@orquestador/core';
import { ClaudeDecider, CommandWatch, FolderJournal, MAX_WINDOWS_COMMAND, buildSystemPrompt, commandLimitRule, snapshotFolder, withCommandLimit, type QueryFn, type SdkMessage } from '../src';

let root: string;
const put = async (rel: string, text = 'x') => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
};
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'orq-big-'));
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

describe('SPEC-107 · qué cambia un comando', () => {
  it('[R107.4] en un proyecto de Unity sin Git no se mira Library: lo creado por un comando sale como creado', async () => {
    for (const f of ['Assets/a.cs', 'ProjectSettings/p.asset']) await put(f);
    for (let i = 0; i < 30; i++) await put(`Library/cache${i}.bin`);
    const small = (r: string) => snapshotFolder(r, 10, async () => undefined);
    const watch = new CommandWatch(root, small);
    await watch.opening('t1');
    await put('Assets/nuevo.cs');
    await put('Library/otro.bin');
    expect(await watch.closing('done', 't1')).toEqual([{ path: 'Assets/nuevo.cs', change: 'created' }]);
  });

  it('[R107.5] lo que otro paso escribe mientras corre un comando es de ese otro paso', async () => {
    const journal = new FolderJournal();
    const a = new CommandWatch(root, undefined, journal);
    const b = new CommandWatch(root, undefined, journal);
    await a.opening('t1');
    b.writing('b.md');
    await put('b.md');
    b.wrote();
    await put('a.md');
    expect(await a.closing('done', 't1')).toEqual([{ path: 'a.md', change: 'created' }]);
  });

  it('[R107.6] si los dos ejecutan comandos a la vez, no se sabe de quién es; después, sí', async () => {
    const journal = new FolderJournal();
    const a = new CommandWatch(root, undefined, journal);
    const b = new CommandWatch(root, undefined, journal);
    await a.opening('t1');
    await b.opening('t2');
    await put('quien.md');
    expect(await a.closing('done', 't1')).toEqual([{ path: 'quien.md', change: 'created', uncertain: true }]);
    b.stop();
    await new Promise((r) => setTimeout(r, 5));
    await a.opening('t3');
    await put('mio.md');
    expect(await a.closing('done', 't3')).toEqual([{ path: 'mio.md', change: 'created' }]);
  });
});

describe('SPEC-107 · comandos largos en Windows', () => {
  it('[R107.14] se rechazan antes de ejecutarse y el mensaje manda a Write; en Linux pasan', async () => {
    let asked = 0;
    const policy = async (_t: string, input: Record<string, unknown>) => (asked++, { behavior: 'allow' as const, updatedInput: input });
    const long = { command: `cat <<'EOF' > a.md\n${'x'.repeat(MAX_WINDOWS_COMMAND)}\nEOF` };
    const r = await withCommandLimit(policy, 'win32')('Bash', long);
    expect(r).toMatchObject({ behavior: 'deny', message: expect.stringContaining('Write') });
    expect(asked).toBe(0);
    expect((await withCommandLimit(policy, 'linux')('Bash', long)).behavior).toBe('allow');
    expect((await withCommandLimit(policy, 'win32')('Bash', { command: 'ls' })).behavior).toBe('allow');
    expect(commandLimitRule('win32')).toContain('Write');
    expect(commandLimitRule('linux')).toBe('');
    const prompt = buildSystemPrompt(newAgent('a', 'A'), [], [], { text: 'carpeta' });
    expect(prompt.includes('un comando de más de 7.500 caracteres no se ejecuta')).toBe(process.platform === 'win32');
  });
});

describe('SPEC-107 · lo que lee el Supervisor', () => {
  const ask = async (text: string, more: object = {}) => {
    const seen: string[] = [];
    const query: QueryFn = async function* ({ prompt, options }) {
      seen.push(`${typeof options.systemPrompt === 'string' ? options.systemPrompt : ''}\n${String(prompt)}`);
      yield { type: 'result', subtype: 'success', is_error: false, result: '{"ok":true,"summary":"s"}', usage: { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 70 }, total_cost_usd: 0 } as SdkMessage;
    };
    const d = new ClaudeDecider({ query, projectRoot: '/p', settings: defaultSettings, apiKey: async () => undefined });
    const v = await d.supervise({ step: 'Audio', input: { text: 'x', files: [] }, actions: [], output: { text, files: [] }, ...more }, new AbortController().signal);
    return { prompt: seen[0]!, v };
  };

  it('[R107.9][R107.11] una entrega de 9.000 caracteres llega entera; de una más larga, sus apartados, y sabe que un recorte no es una falta', async () => {
    const nine = `${'a'.repeat(4000)}\n## SFX\nen medio\n${'b'.repeat(5000)}`;
    expect((await ask(nine)).prompt).toContain('en medio');
    const { prompt } = await ask(`${'a'.repeat(20_000)}\n## SFX\n${'b'.repeat(20_000)}`);
    expect(prompt).toContain('## SFX');
    expect(prompt).toContain('existe aunque no lo veas');
  });

  it('[R107.12] de un Coordinador espera el reparto por escrito, no archivos', async () => {
    expect((await ask('## Para agent-3', { coordinator: true })).prompt).toContain('Paso: Audio (Coordinador: su trabajo es repartir');
    expect((await ask('x')).prompt).not.toContain('Paso: Audio (Coordinador');
  });

  it('[R107.17] el uso de la consulta incluye lo leído de la caché', async () => {
    expect((await ask('x')).v.usage).toMatchObject({ inputTokens: 73, cachedTokens: 70 });
  });
});
