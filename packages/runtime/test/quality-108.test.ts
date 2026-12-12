import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockDecider, NOTHING_TO_RESUME, Orchestrator, type AgentAdapter, type Diagram } from '@orquestador/core';
import { ProjectStore, runRepositoryOf } from '@orquestador/store';
import { RunService } from '../src';
import { portsOf } from './ports';

const D: Diagram = {
  id: 'd',
  name: 'Web',
  schemaVersion: 1,
  nodes: [
    { id: 'entry', kind: 'entry' },
    { id: 'a', kind: 'agent', agentId: 'a', label: 'Plan' },
    { id: 'output', kind: 'output' },
  ],
  edges: [
    { id: 'e1', from: 'entry', to: 'a' },
    { id: 'e2', from: 'a', to: 'output' },
  ],
};

let dir: string;
let store: ProjectStore;
beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'orq-108-'));
  store = await ProjectStore.create(dir, { name: 'p' });
  await store.diagrams.save(D);
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

function service() {
  const calls: string[] = [];
  const adapter: AgentAdapter = {
    async *run(req) {
      calls.push(req.agentId);
      yield { type: 'result', text: `hecho ${req.agentId}` };
    },
  };
  const orch = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() } as never);
  return { svc: new RunService(portsOf(store), orch), calls };
}

describe('SPEC-108 · reanudar en la app', () => {
  it('[R108.5] una ejecución que falló tras llegar a la salida no se reanuda y propone corregir', async () => {
    const { svc, calls } = service();
    const { runId } = await svc.start({ diagramId: 'd', order: 'pedido' });
    await svc.settled(runId);
    // Como si la comprobación final la hubiera dado por fallida.
    const metaFile = join(store.paths.runDir(runId), 'meta.json');
    await fs.writeFile(metaFile, JSON.stringify({ ...JSON.parse(await fs.readFile(metaFile, 'utf8')), status: 'failed' }));
    calls.length = 0;
    await expect(svc.resumeRun(runId)).rejects.toMatchObject({ code: 'bad-request', message: NOTHING_TO_RESUME });
    expect(calls).toEqual([]);
  });

  it('[R108.7] readRescued devuelve lo rescatado por id de espacio e ignora registros rotos', async () => {
    const runDir = store.paths.runDir('r1');
    await fs.mkdir(join(runDir, 'rescued', 'sp-1'), { recursive: true });
    await fs.writeFile(join(runDir, 'rescued', 'sp-1.json'), JSON.stringify({ spaceId: 'sp-1', label: 'Web', changed: ['x.sh'], deleted: ['y.sh'] }));
    await fs.writeFile(join(runDir, 'rescued', 'roto.json'), '{');
    const repo = runRepositoryOf(store);
    expect(await repo.readRescued!('r1')).toEqual({ 'sp-1': { dir: join(runDir, 'rescued', 'sp-1'), deleted: ['y.sh'] } });
    expect(await repo.readRescued!('nada')).toEqual({});
  });
});
