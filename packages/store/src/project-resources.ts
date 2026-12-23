import { promises as fs } from 'node:fs';
import path from 'node:path';
import { containsSecrets, planSkillFiles, type SourceFile, type Id } from '@orquestador/core';
import type { ProjectPaths } from './paths';
import { StoreError } from './errors';

export async function localSkills(paths: ProjectPaths): Promise<Id[]> {
  try {
    const entries = await fs.readdir(paths.skillsDir, { withFileTypes: true });
    const ids: Id[] = [];
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      try {
        await fs.access(path.join(paths.skillDir(e.name), 'SKILL.md'));
        ids.push(e.name);
      } catch {
        /* carpeta sin SKILL.md o con nombre no válido: se ignora */
      }
    }
    return ids.sort();
  } catch {
    return [];
  }
}

export async function addContextFiles(paths: ProjectPaths, id: Id, incoming: SourceFile[]): Promise<{ value: string; files: number; bytes: number; renamed: number; scripts: string[] }> {
  const dir = paths.contextFilesDir(id);
  const existing: { path: string; size: number }[] = [];
  const walk = async (d: string, rel: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const r = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) await walk(path.join(d, e.name), r);
      else if (e.isFile()) existing.push({ path: r, size: (await fs.stat(path.join(d, e.name))).size });
    }
  };
  await walk(dir, '');
  const plan = planSkillFiles(existing, incoming, 'archivos');
  if (!plan.ok) throw new StoreError('invalid', plan.message);
  for (const f of plan.add) {
    const file = path.join(dir, ...f.path.split('/'));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, f.data);
  }
  const all = [...existing.map((e) => e.path), ...plan.add.map((f) => f.path)];
  const base = `.orquestador/context-files/${id}`;
  const value = all.length === 1 ? `${base}/${all[0]}` : `${base}/archivos`;
  const bytes = existing.reduce((n, f) => n + f.size, 0) + plan.add.reduce((n, f) => n + f.data.length, 0);
  return { value, files: all.length, bytes, renamed: plan.renamed, scripts: plan.scripts };
}

/** Las referencias se pueden compartir, salvo enlaces y posibles secretos. */
export async function copyContextFiles(from: ProjectPaths, to: ProjectPaths, id: string) {
  const dir = from.contextFilesDir(id);
  const target = to.contextFilesDir(id);
  const files: string[] = [];
  async function check(file: string) {
    const stat = await fs.lstat(file);
    if (stat.isDirectory()) {
      for (const child of await fs.readdir(file)) await check(path.join(file, child));
    } else {
      if (!stat.isFile() || containsSecrets(await fs.readFile(file, 'utf8'))) throw new StoreError('invalid', 'El contexto contiene enlaces o posibles secretos.');
      files.push(file);
    }
  }
  await check(dir);
  for (const file of files) {
    const dest = path.join(target, path.relative(dir, file));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(file, dest, fs.constants.COPYFILE_EXCL);
  }
}
