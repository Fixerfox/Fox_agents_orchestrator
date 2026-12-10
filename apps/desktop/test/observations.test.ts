import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OBSERVATIONS_VERSION, type Diagram, type ObservationDoc, type RunEvent } from '@orquestador/core';
import { CHANNELS } from '@orquestador/editor';
import { createDemoOrchestrator } from '@orquestador/runtime';
import { ProjectStore, observationsOf } from '@orquestador/store';
import { DesktopHandlers } from '../src/main/handlers';
import { noticeFor } from '../src/main/notices';

const DOC: ObservationDoc = { schemaVersion: OBSERVATIONS_VERSION, runId: 'r1', diagramId: 'd', diagramName: 'Juego', startedAt: '2026-12-10T10:00:00.000Z', consults: 1, maxConsults: 20, skipped: [], usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, next: 2, findings: [{ id: 'H1', title: 'Algo', type: 'app', severity: 'high', what: 'x', evidence: [], confirmed: true, state: 'pending', at: '', updatedAt: '' }] };

let dir: string;
let h: DesktopHandlers;
const openFile = vi.fn(async () => undefined);
let saveTo: string | null = null;
beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'orq-obs-'));
  openFile.mockClear();
  saveTo = null;
  h = new DesktopHandlers({ pickFolder: async () => join(dir, 'p'), createOrchestrator: createDemoOrchestrator, push: () => undefined, batchMs: 10, openFile: openFile as never, pickSaveFile: async () => saveTo });
  await h.invoke(CHANNELS.createProject, undefined);
  const store = await ProjectStore.open(join(dir, 'p'));
  await observationsOf(store.paths, () => store.getWorkFolder()).save(DOC);
});
afterEach(async () => {
  h.dispose();
  await fs.rm(dir, { recursive: true, force: true });
});
const call = async (channel: string, arg: unknown) => (await h.invoke(channel, arg)) as { ok: boolean; value?: unknown; error?: { code: string } };

describe('SPEC-105 · las observaciones en la app de escritorio', () => {
  it('[R105.16][R105.14] lee el documento de una ejecución y guarda lo que decide la persona', async () => {
    expect(await call(CHANNELS.runObservations, 'r1')).toMatchObject({ ok: true, value: { doc: { findings: [{ id: 'H1' }] }, file: '.orquestador/observaciones/2026-12-10-juego-r1.md' } });
    expect(await call(CHANNELS.runObservations, 'otra')).toEqual({ ok: true, value: null });
    await call(CHANNELS.decideObservation, { runId: 'r1', id: 'H1', state: 'fixed' });
    expect(await call(CHANNELS.runObservations, 'r1')).toMatchObject({ value: { doc: { findings: [{ state: 'fixed' }] } } });
  });

  it('[R105.17] abre el documento, y guarda una copia solo donde elige la persona', async () => {
    expect(await call(CHANNELS.exportObservations, { runId: 'r1', how: 'open' })).toMatchObject({ ok: true, value: true });
    expect(openFile).toHaveBeenCalledWith(expect.stringMatching(/observaciones[\\/]2026-12-10-juego-r1\.md$/));
    expect(await call(CHANNELS.exportObservations, { runId: 'r1', how: 'copy' })).toEqual({ ok: true, value: false });
    saveTo = join(dir, 'copia.md');
    expect(await call(CHANNELS.exportObservations, { runId: 'r1', how: 'copy' })).toEqual({ ok: true, value: true });
    expect(await fs.readFile(saveTo, 'utf8')).toContain('H1 · Algo');
    expect(await call(CHANNELS.exportObservations, { runId: 'otra', how: 'open' })).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('[R105.18] avisa solo de un hallazgo nuevo y grave, también con la app delante', () => {
    const d = { id: 'd', name: 'Juego', schemaVersion: 1, nodes: [], edges: [] } as Diagram;
    const e = (over: Record<string, unknown>) => ({ runId: 'r1', seq: 1, ts: '', type: 'observer.finding', action: 'added', id: 'H1', title: 'Algo', kind: 'app', severity: 'high', confirmed: true, ...over }) as unknown as RunEvent;
    expect(noticeFor(e({}), d)).toMatchObject({ title: 'El Observador ha visto algo grave en Juego', body: 'Algo', always: true });
    expect(noticeFor(e({ severity: 'medium' }), d)).toBeUndefined();
    expect(noticeFor(e({ action: 'updated' }), d)).toBeUndefined();
  });
});
