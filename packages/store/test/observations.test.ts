import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OBSERVATIONS_VERSION, type ObservationDoc } from '@orquestador/core';
import { ProjectStore, observationsOf } from '../src';
import { cleanupTmp, tmp } from './helpers';

cleanupTmp();

const doc = (over: Partial<ObservationDoc> = {}): ObservationDoc => ({ schemaVersion: OBSERVATIONS_VERSION, runId: 'abcdef12-3456', diagramId: 'd', diagramName: 'Juego', startedAt: '2026-12-10T10:00:00.000Z', consults: 1, maxConsults: 20, skipped: [], usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, next: 1, findings: [], ...over });

async function setup() {
  const project = await ProjectStore.create(await tmp(), { name: 'p' });
  const root = project.paths.root;
  return { project, root, repo: observationsOf(project.paths, () => project.getWorkFolder()) };
}

describe('SPEC-105 · el documento en disco', () => {
  it('[R105.12] escribe el .json con versión y el .md con el mismo nombre, y lo vuelve a leer', async () => {
    const { root, repo } = await setup();
    const saved = await repo.save(doc());
    expect(saved.file).toBe('.orquestador/observaciones/2026-12-10-juego-abcdef12.md');
    const dir = path.join(root, '.orquestador', 'observaciones');
    expect((await fs.readdir(dir)).sort()).toEqual(['.gitignore', '2026-12-10-juego-abcdef12.json', '2026-12-10-juego-abcdef12.md']);
    expect(JSON.parse(await fs.readFile(path.join(dir, '2026-12-10-juego-abcdef12.json'), 'utf8'))).toMatchObject({ schemaVersion: 1, runId: 'abcdef12-3456' });
    expect(await repo.load('abcdef12-3456')).toMatchObject({ doc: { runId: 'abcdef12-3456' }, file: saved.file });
    // Mismo principio de id, otra ejecución.
    expect(await repo.load('abcdef12-9999')).toBeUndefined();
  });

  it('[R105.12][R105.13] lista los del proyecto del más nuevo al más antiguo, sin parar por uno dañado', async () => {
    const { root, repo } = await setup();
    await repo.save(doc({ runId: 'aaaa', startedAt: '2026-12-01T10:00:00.000Z' }));
    await repo.save(doc({ runId: 'bbbb', startedAt: '2026-12-09T10:00:00.000Z' }));
    await fs.writeFile(path.join(root, '.orquestador', 'observaciones', '2026-12-05-x-cccc.json'), '{roto');
    expect((await repo.list()).map((o) => o.doc.runId)).toEqual(['bbbb', 'aaaa']);
  });

  it('[R105.15] no entra en git: no cuenta como archivo cambiado ni llega al commit de un agente', async () => {
    const { root, repo } = await setup();
    await repo.save(doc());
    expect(await fs.readFile(path.join(root, '.orquestador', 'observaciones', '.gitignore'), 'utf8')).toBe('*\n');
  });

  it('[R105.10] una prueba se lee del proyecto o de la carpeta del código, y de ningún sitio más', async () => {
    const { root, repo } = await setup();
    const outside = await tmp();
    await fs.writeFile(path.join(root, 'gdd.md'), 'hola');
    await fs.writeFile(path.join(outside, 'app.ts'), 'código');
    expect(await repo.readEvidence('gdd.md')).toBe('hola');
    expect(await repo.readEvidence(path.join(root, 'gdd.md'))).toBe('hola');
    expect(await repo.readEvidence(path.join(outside, 'app.ts'))).toBeUndefined();
    expect(await repo.readEvidence('app.ts', outside)).toBe('código');
    expect(await repo.readEvidence('../../secreto.txt')).toBeUndefined();
  });
});
