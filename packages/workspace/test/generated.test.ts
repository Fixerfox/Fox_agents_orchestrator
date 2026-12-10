import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BranchSpaceManager } from '../src';

let root: string;
let work: string;
const put = (rel: string, text: string, base = work) => fs.mkdir(join(base, rel, '..'), { recursive: true }).then(() => fs.writeFile(join(base, rel), text));
const exists = (p: string) => fs.access(p).then(() => true, () => false);
const mgr = () => new BranchSpaceManager({ workRoot: work, runDir: join(root, 'run'), spacesRoot: join(root, 'spaces') });

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'orq-gen-'));
  work = join(root, 'trabajo');
  await put('Juego/Assets/a.cs', 'a');
  await put('Juego/ProjectSettings/p.asset', 'p');
  await put('Juego/Library/cache.bin', 'c');
  await put('Juego/Temp/FSTimeGet-1', 't');
  await put('Library/mio.txt', 'código de la persona');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

/** Un archivo que otro programa tiene bloqueado. */
const lock = (name: string) => {
  const real = fs.readFile.bind(fs);
  vi.spyOn(fs, 'readFile').mockImplementation(((p: string, ...rest: []) => (String(p).endsWith(name) ? Promise.reject(Object.assign(new Error('EBUSY'), { code: 'EBUSY' })) : real(p, ...rest))) as typeof fs.readFile);
};

describe('SPEC-107 · ramas en un proyecto de Unity', () => {
  it('[R107.2] no se copian ni se fusionan Library ni Temp, aunque el proyecto esté en una subcarpeta', async () => {
    const m = mgr();
    const { space } = await m.open({ regionId: 'f', label: 'Web' });
    expect(await exists(join(space.dir, 'Juego/Assets/a.cs'))).toBe(true);
    expect(await exists(join(space.dir, 'Juego/Library'))).toBe(false);
    expect(await exists(join(space.dir, 'Juego/Temp'))).toBe(false);
    expect(await exists(join(space.dir, 'Library/mio.txt'))).toBe(true);
    await put('Juego/Library/rama.bin', 'r', space.dir);
    await put('Juego/Assets/b.cs', 'b', space.dir);
    expect((await m.merge(space)).merged).toEqual(['Juego/Assets/b.cs']);
    expect(await exists(join(work, 'Juego/Library/cache.bin'))).toBe(true);
    await m.closeAll();
  });

  it('[R107.3] un archivo bloqueado se salta con un aviso; en la rama, la fusión falla en vez de borrarlo', async () => {
    await put('bloqueado.txt', 'x');
    const m = mgr();
    lock('bloqueado.txt');
    const { space, warning } = await m.open({ regionId: 'f', label: 'Web' });
    expect(warning).toContain('«bloqueado.txt»');
    expect(await exists(join(space.dir, 'Juego/Assets/a.cs'))).toBe(true);
    vi.restoreAllMocks();
    lock('a.cs');
    await expect(m.merge(space)).rejects.toThrow('EBUSY');
    expect(await exists(join(work, 'Juego/Assets/a.cs'))).toBe(true);
    await m.closeAll();
  });
});
