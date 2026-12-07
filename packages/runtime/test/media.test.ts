import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockDecider, Orchestrator, type AgentAdapter, type Diagram } from '@orquestador/core';
import { ProjectStore, findMedia, mediaStoreOf, saveMedia } from '@orquestador/store';
import { RunService } from '../src';
import { portsOf } from './ports';

const D: Diagram = {
  id: 'arte',
  name: 'Arte',
  schemaVersion: 1,
  nodes: [
    { id: 'entry', kind: 'entry' },
    { id: 'art', kind: 'agent', agentId: 'art' },
    { id: 'output', kind: 'output' },
  ],
  edges: [
    { id: 'e1', from: 'entry', to: 'art' },
    { id: 'e2', from: 'art', to: 'output' },
  ],
};
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let dir: string;
let store: ProjectStore;
beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'orq-media-'));
  store = await ProjectStore.create(dir, { name: 'p' });
  await store.diagrams.save(D);
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

describe('SPEC-100 · imágenes de las herramientas guardadas', () => {
  it('[R100.6] store las escribe en media/ de la ejecución, con nombre propio y su extensión', async () => {
    const runDir = store.paths.runDir('r1');
    const a = await saveMedia(runDir, PNG, 'image/png');
    const b = await saveMedia(runDir, PNG, 'image/jpeg');
    expect(a).not.toBe(b);
    expect((await fs.readdir(join(runDir, 'media'))).sort()).toEqual([`${a}.png`, `${b}.jpg`].sort());
    await expect(saveMedia(runDir, PNG, 'image/svg+xml')).rejects.toThrow();
    expect(await findMedia(runDir, a)).toEqual({ path: join(runDir, 'media', `${a}.png`), mime: 'image/png' });
    // Un id con rutas o que no existe no encuentra nada [R100.7].
    expect(await findMedia(runDir, '../../x')).toBeUndefined();
    expect(await findMedia(runDir, 'zzzzzzzz')).toBeUndefined();
  });

  it('[R100.7] previewMedia devuelve la imagen de una ejecución; de otra o inventada, no', async () => {
    const adapter: AgentAdapter = {
      async *run() {
        yield { type: 'tool_media', tool: 'mcp__blender__look', mime: 'image/png', bytes: PNG };
        yield { type: 'result', text: 'hecho' };
      },
    };
    const svc = new RunService(portsOf(store), new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), media: mediaStoreOf(store) }));
    const { runId } = await svc.start({ diagramId: 'arte', order: 'pinta' });
    await svc.settled(runId);
    const { backlog, unsubscribe } = await svc.subscribe(runId, 1, () => undefined);
    unsubscribe();
    const ev = backlog.find((e) => e.type === 'tool.media');
    expect(ev).toMatchObject({ type: 'tool.media', nodeId: 'art', mime: 'image/png', size: PNG.byteLength });
    const mediaId = (ev as { mediaId: string }).mediaId;
    const view = await svc.previewMedia(runId, mediaId);
    expect(view).toMatchObject({ kind: 'image', source: 'run', fromRunId: runId, size: PNG.byteLength });
    expect(view.dataUrl).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`);
    await expect(svc.previewMedia(runId, 'abcdef123')).rejects.toMatchObject({ code: 'not-found' });
    await expect(svc.previewMedia('otra', mediaId)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('[R100.1] un modelo 3D se ve por el protocolo con su formato; nunca como dataUrl', async () => {
    const files = ['casa.glb', 'barco.gltf', 'roca.obj', 'pieza.stl', 'enorme.glb'];
    const adapter: AgentAdapter = {
      async *run() {
        for (const f of files) {
          await fs.writeFile(join(dir, f), 'modelo');
          if (f === 'enorme.glb') await fs.truncate(join(dir, f), 100 * 1024 * 1024 + 1);
          yield { type: 'file', path: f, change: 'created' };
        }
        yield { type: 'result', text: 'hecho', files };
      },
    };
    const svc = new RunService(portsOf(store), new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() }));
    const { runId } = await svc.start({ diagramId: 'arte', order: 'modela' });
    await svc.settled(runId);
    for (const [f, format] of [['casa.glb', 'glb'], ['barco.gltf', 'gltf'], ['roca.obj', 'obj'], ['pieza.stl', 'stl']] as const) {
      const p = await svc.previewFile(runId, 'art', f);
      expect(p).toMatchObject({ kind: 'model', format, source: 'run' });
      expect(p.url).toMatch(new RegExp(`^orq-preview://run/${runId}/art/${f.replace('.', '\.')}$`));
      expect(p.dataUrl).toBeUndefined();
    }
    // Por encima de 100 MB no se intenta enseñar [R100.1].
    expect(await svc.previewFile(runId, 'art', 'enorme.glb')).toMatchObject({ kind: 'other', tooLarge: true });
  });
});
