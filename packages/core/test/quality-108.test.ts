import { describe, expect, it } from 'vitest';
import {
  composeCorrectionNote,
  correctionDownstream,
  correctionPlan,
  MockAgent,
  MockDecider,
  NOTHING_TO_RESUME,
  nothingToResume,
  Orchestrator,
  replayPlan,
  type AgentAdapter,
  type AgentRequest,
  type BranchSpaces,
  type RescuedSpace,
  type RunEvent,
  type SpaceMerge,
  type SpaceRef,
} from '../src';
import { ENTRY, OUTPUT, agent, chain, diagram, edge, ofType, router, setup } from './helpers';

/** Adaptador que guarda lo que recibe cada paso. */
function echo() {
  const calls: AgentRequest[] = [];
  const adapter: AgentAdapter = {
    async *run(req: AgentRequest) {
      calls.push(req);
      yield { type: 'result', text: `${req.agentId}#${calls.length}` };
    },
  };
  return { calls, adapter, inputOf: (id: string) => calls.filter((c) => c.agentId === id).map((c) => c.input) };
}

const TEXT = 'Quita el Ingress: está obsoleto';

describe('SPEC-108 · la corrección llega a lo que depende del paso', () => {
  it('[R108.1] solo los agentes y subdiagramas que dependen del corregido', () => {
    // entry → a → b → r(router) → c → output; d cuelga de a y no depende de b.
    const d = diagram([ENTRY, agent('a'), agent('b'), router('r', 'rules'), agent('c'), agent('x'), OUTPUT], [edge('entry', 'a'), edge('a', 'b'), edge('a', 'x'), edge('b', 'r'), edge('r', 'c'), edge('c', 'output'), edge('x', 'output')]);
    expect([...correctionDownstream(d, 'b')].sort()).toEqual(['c']);
    expect([...correctionDownstream(d, 'a')].sort()).toEqual(['b', 'c', 'x']);
  });

  it('[R108.2] el aviso dice qué paso se corrigió y qué se pidió, sin la entrega anterior', () => {
    const out = composeCorrectionNote({ input: { text: 'entrada', files: ['f.md'] }, step: 'Kubernetes', text: TEXT });
    expect(out.files).toEqual(['f.md']);
    expect(out.text.startsWith('entrada\n\n---\n\n## Corrección pedida por el usuario en un paso anterior')).toBe(true);
    expect(out.text).toContain('«Kubernetes»');
    expect(out.text).toContain(`### Lo que pidió corregir\n\n${TEXT}`);
    expect(out.text).not.toContain('Tu entrega anterior');
  });

  it('[R108.1] [R108.3] al corregir «b», «c» recibe el aviso una vez y sin otro correction.applied', async () => {
    const d = chain(['a', 'b', 'c']);
    const first = await setup({ adapter: echo().adapter }).orch.start(d, 'pide').result;
    const plan = correctionPlan(d, first.events, 'b');
    const e2 = echo();
    const r = await setup({ adapter: e2.adapter }).orch.start(d, 'pide', {
      reuse: { fromRunId: 'old', outputs: plan.outputs },
      correction: { fromRunId: 'old', nodeId: 'b', text: TEXT, previous: plan.previous! },
    }).result;
    expect(r.status).toBe('succeeded');
    const c = e2.inputOf('c');
    expect(c).toHaveLength(1);
    expect(c[0]!.text).toBe(composeCorrectionNote({ input: { text: 'b#1', files: [] }, step: 'b', text: TEXT }).text);
    expect(e2.inputOf('b')[0]!.text).toContain('## Corrección pedida por el usuario');
    expect(e2.inputOf('b')[0]!.text).not.toContain('en un paso anterior');
    expect(ofType(r.events, 'correction.applied')).toHaveLength(1);
  });

  it('[R108.3] sin corrección nadie recibe el aviso', async () => {
    const e = echo();
    await setup({ adapter: e.adapter }).orch.start(chain(['a', 'b']), 'pide').result;
    expect(e.calls.every((c) => !c.input.text.includes('en un paso anterior'))).toBe(true);
  });
});

describe('SPEC-108 · reanudar sin repetir', () => {
  it('[R108.5] lo que llegó a la salida no se reanuda; lo cortado antes, sí', async () => {
    const d = chain(['a', 'b']);
    const done = await setup().orch.start(d, 'pide').result;
    expect(nothingToResume(d, done.events)).toBe(true);
    const cut = done.events.filter((e) => !(e.type === 'node.finished' && e.nodeId === 'output'));
    expect(nothingToResume(d, cut)).toBe(false);
    expect(NOTHING_TO_RESUME).toContain('«Pedir corrección»');
  });
});

/** Espacios simulados que apuntan con qué se abre cada uno. */
class SeedSpaces implements BranchSpaces {
  readonly opened: { label: string; seed?: RescuedSpace }[] = [];
  readonly merged: string[] = [];
  private n = 0;
  async open(o: { regionId: string; label: string; parent?: SpaceRef; seed?: RescuedSpace }) {
    this.opened.push({ label: o.label, ...(o.seed ? { seed: o.seed } : {}) });
    return { space: { id: `s${++this.n}`, dir: `/espacios/s${this.n}` }, strategy: 'copy' as const };
  }
  async merge(s: SpaceRef): Promise<SpaceMerge> {
    this.merged.push(s.id);
    return { merged: [], mergedByLines: [], conflicts: [] };
  }
  async resolve() {}
  async unresolved() {
    return [];
  }
  async discard() {
    return [];
  }
  async close() {}
  async closeAll() {}
}

/** entry → o → (a, b) → j → output */
const fanJoin = () => diagram([ENTRY, agent('o'), agent('a', 'Web'), agent('b', 'Api'), agent('j'), OUTPUT], [edge('entry', 'o'), edge('o', 'a'), edge('o', 'b'), edge('a', 'j'), edge('b', 'j'), edge('j', 'output')]);

describe('SPEC-108 · ramas rescatadas', () => {
  it('[R108.8] workspace.opened lleva el id del espacio', async () => {
    const spaces = new SeedSpaces();
    const agents = new MockAgent({});
    const r = await new Orchestrator({ getAdapter: () => agents, decider: new MockDecider(), spaces: () => spaces }).start(fanJoin(), 'x').result;
    expect(ofType(r.events, 'workspace.opened').map((e) => e.spaceId).sort()).toEqual(['s1', 's2']);
    expect(ofType(r.events, 'workspace.opened').every((e) => e.rescued === undefined)).toBe(true);
  });

  it('[R108.9] una rama sin juntar y rescatada se reutiliza; sin rescate, no (R74.14)', () => {
    let seq = 0;
    const ev = (b: Record<string, unknown>) => ({ runId: 'r', seq: ++seq, ts: 't', ...b }) as unknown as RunEvent;
    const events = [
      ev({ type: 'workspace.opened', regionId: 'o', branchNodeIds: ['a'], strategy: 'copy', spaceId: 'sp-a' }),
      ev({ type: 'node.started', nodeId: 'a' }),
      ev({ type: 'agent.request', nodeId: 'a', agentId: 'a', attempt: 1, input: { text: '', files: [] } }),
      ev({ type: 'node.finished', nodeId: 'a', status: 'succeeded', output: { text: 'A', files: [] } }),
    ];
    expect(Object.keys(replayPlan(events).outputs)).toEqual([]);
    const saved = { dir: '/runs/r/rescued/sp-a', deleted: ['viejo.txt'] };
    const plan = replayPlan(events, { 'sp-a': saved });
    expect(Object.keys(plan.outputs)).toEqual(['a#1']);
    expect(plan.rescued).toEqual({ '|o|a': saved });
  });

  it('[R108.9] al reanudar, la rama rescatada se reabre con lo rescatado aunque sus pasos se reutilicen', async () => {
    const spaces = new SeedSpaces();
    const agents = new MockAgent({});
    const seed = { dir: '/runs/r/rescued/sp-a', deleted: [] };
    const r = await new Orchestrator({ getAdapter: () => agents, decider: new MockDecider(), spaces: () => spaces }).start(fanJoin(), 'x', {
      reuse: { fromRunId: 'old', outputs: { 'o#1': { text: 'O', files: [] }, 'a#1': { text: 'A', files: [] } }, rescued: { '|o|a': seed } },
    }).result;
    expect(r.status).toBe('succeeded');
    expect(agents.calls.map((c) => c.agentId).sort()).toEqual(['b', 'j']);
    expect(spaces.opened).toContainEqual({ label: 'Web', seed });
    expect(ofType(r.events, 'workspace.opened').find((e) => e.branchNodeIds.includes('a'))).toMatchObject({ rescued: true });
    expect(spaces.merged).toHaveLength(2);
  });
});
