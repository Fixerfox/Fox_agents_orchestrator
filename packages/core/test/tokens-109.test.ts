import { describe, expect, it } from 'vitest';
import {
  AgentError,
  CONTINUE_TEXT,
  DEFAULT_OUTPUT_CHARS,
  defaultSettings,
  normalizeSettings,
  validateSettings,
  FRESH_REASONS,
  MAX_CONTINUATIONS,
  MockDecider,
  Orchestrator,
  contextPerTurn,
  replayPlan,
  runMetrics,
  sessionPlan,
  type AgentAdapter,
  type AgentRequest,
  type AgentStreamEvent,
  type SessionRecord,
  type EvidenceSource,
  type RunEvent,
} from '../src';
import { RESUME_TEXT } from '../src/execution/nodes/agent';
import { ENTRY, OUTPUT, agent, chain, diagram, edge, ofType, router } from './helpers';
import { UPSTREAM_DIFF_CHARS, feedingNodes, upstreamChanges } from '../src/execution/nodes/upstream-changes';
import { STAGGER_MS, WarmGate } from '../src/execution/run/warm-gate';

class ScriptedAdapter implements AgentAdapter {
  readonly calls: AgentRequest[] = [];
  constructor(private readonly script: (req: AgentRequest, n: number) => AsyncIterable<AgentStreamEvent>) {}
  run(req: AgentRequest): AsyncIterable<AgentStreamEvent> {
    this.calls.push(req);
    return this.script(req, this.calls.length);
  }
}

const start = (adapter: AgentAdapter) =>
  new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), sleep: async () => undefined, newRunId: () => 'run-1' }).start(chain(['a']), 'x').result;

const prev = (over: Partial<SessionRecord> = {}): SessionRecord => ({ sessionId: 's1', chain: 0, ...over });

describe('SPEC-109 · medir', () => {
  it('[R109.1] [R109.2] [R109.3] las métricas separan lo escrito en caché, suman turnos y cuentan continuaciones', async () => {
    const adapter = new ScriptedAdapter(async function* (_req, n) {
      yield { type: 'session', sessionId: 's1', ...(n > 1 ? { resumed: true } : {}) };
      yield { type: 'usage', inputTokens: 10_000, outputTokens: 100, cachedTokens: 6_000, cacheWriteTokens: 3_000, turns: 4 };
      if (n === 1) throw new AgentError('red caída', true);
      yield { type: 'result', text: 'hecho' };
    });
    const r = await start(adapter);
    expect(r.status).toBe('succeeded');
    const usage = ofType(r.events, 'agent.usage');
    expect(usage[0]).toMatchObject({ cacheWriteTokens: 3_000, turns: 4 });
    const m = runMetrics(r.events);
    const step = m.steps.find((s) => s.nodeId === 'a')!;
    expect(step).toMatchObject({ cacheWriteTokens: 6_000, sentTokens: 20_000, turns: 8, continued: 1, restarted: [] });
    expect(contextPerTurn(step)).toBe(2_500);
    expect(m.total).toMatchObject({ cacheWriteTokens: 6_000, turns: 8, continued: 1, restarted: 0 });
  });
});

describe('SPEC-109 · continuar la sesión', () => {
  it('[R109.4] [R109.5] [R109.9] tras un error temporal continúa la sesión enviando solo «continúa»', async () => {
    const adapter = new ScriptedAdapter(async function* (_req, n) {
      yield { type: 'session', sessionId: 's1', ...(n > 1 ? { resumed: true } : {}) };
      if (n === 1) throw new AgentError('sobrecarga', true);
      yield { type: 'result', text: 'hecho' };
    });
    const r = await start(adapter);
    expect(r.status).toBe('succeeded');
    expect(adapter.calls[0]!.resume).toBeUndefined();
    expect(adapter.calls[1]!.resume).toEqual({ sessionId: 's1', message: CONTINUE_TEXT });
    const reqs = ofType(r.events, 'agent.request');
    expect(reqs[1]).toMatchObject({ attempt: 2, continued: true });
    expect(reqs[1]!.freshReason).toBeUndefined();
    const sessions = ofType(r.events, 'agent.session');
    expect(sessions.map((s) => s.sessionId)).toEqual(['s1', 's1']);
    expect(sessions[1]!.resumed).toBe(true);
  });

  it('[R109.5] si no usó lo obligatorio, continúa diciéndole lo que le faltó', async () => {
    const adapter = new ScriptedAdapter(async function* (_req, n) {
      yield { type: 'session', sessionId: 's1' };
      if (n === 1) throw new AgentError('No usó la skill «estilo».', true, [{ kind: 'skill', id: 'estilo' }]);
      yield { type: 'result', text: 'hecho' };
    });
    await start(adapter);
    expect(adapter.calls[1]!.resume?.message).toContain('No usó la skill «estilo».');
  });

  it('[R109.6] [R109.9] sin sesión anterior empieza de cero y la transcripción dice por qué', async () => {
    const adapter = new ScriptedAdapter(async function* (_req, n) {
      if (n === 1) throw new AgentError('red caída', true);
      yield { type: 'result', text: 'hecho' };
    });
    const r = await start(adapter);
    expect(adapter.calls[1]!.resume).toBeUndefined();
    expect(ofType(r.events, 'agent.request')[1]).toMatchObject({ freshReason: FRESH_REASONS['no-session'] });
  });

  it('[R109.5] el autor continúa al corregir su propio trabajo', () => {
    for (const cause of ['transient', 'unmet', 'checks', 'confirm', 'split', 'resume', 'supervisor', 'next-pass'] as const) expect(sessionPlan(prev(), { cause })).toEqual({ resume: 's1' });
  });

  it('[R109.5] un revisor (solo lectura) solo continúa tras un corte; al juzgar otra vez empieza de cero', () => {
    for (const cause of ['transient', 'resume'] as const) expect(sessionPlan(prev(), { cause, independent: true })).toEqual({ resume: 's1' });
    for (const cause of ['unmet', 'checks', 'confirm', 'supervisor', 'next-pass'] as const) expect(sessionPlan(prev(), { cause, independent: true })).toEqual({ fresh: FRESH_REASONS.independent });
  });

  it('[R109.6] un corte por bucle o inactividad, una restauración o una corrección empiezan de cero', () => {
    for (const cause of ['loop-cut', 'timeout', 'restored', 'correction'] as const) {
      expect(sessionPlan(prev(), { cause })).toEqual({ fresh: FRESH_REASONS[cause] });
    }
  });

  it('[R109.6] otra carpeta, otro modelo, demasiadas continuaciones o un contexto grande empiezan de cero', () => {
    expect(sessionPlan(prev({ spaceId: 'e1' }), { cause: 'transient', spaceId: 'e2' })).toEqual({ fresh: FRESH_REASONS.folder });
    expect(sessionPlan(prev({ model: 'opus' }), { cause: 'transient', model: 'sonnet' })).toEqual({ fresh: FRESH_REASONS.model });
    expect(sessionPlan(prev({ chain: MAX_CONTINUATIONS }), { cause: 'transient' })).toEqual({ fresh: FRESH_REASONS.chain });
    expect(sessionPlan(prev({ lastContext: 130_000 }), { cause: 'transient' })).toEqual({ fresh: FRESH_REASONS.context });
    expect(sessionPlan(prev({ lastContext: 110_000 }), { cause: 'transient' })).toEqual({ resume: 's1' });
    expect(sessionPlan(undefined, { cause: 'transient' })).toEqual({ fresh: FRESH_REASONS['no-session'] });
  });

  it('[R109.6] tras 3 continuaciones seguidas el siguiente intento empieza de cero', async () => {
    const adapter = new ScriptedAdapter(async function* (req, n) {
      yield { type: 'session', sessionId: `s${n}`, ...(req.resume ? { resumed: true } : {}) };
      if (n < 5) throw new AgentError('sobrecarga', true);
      yield { type: 'result', text: 'hecho' };
    });
    const orch = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), sleep: async () => undefined, newRunId: () => 'run-1' });
    const r = await orch.start(chain(['a']), 'x', { retry: { maxAttempts: 6, baseDelayMs: 0 } }).result;
    expect(r.status).toBe('succeeded');
    const reqs = ofType(r.events, 'agent.request');
    expect(reqs).toHaveLength(5);
    expect(reqs.slice(1, 4).every((q) => q.continued)).toBe(true);
    expect(reqs[4]).toMatchObject({ freshReason: FRESH_REASONS.chain });
  });
});

describe('SPEC-109 · reanudar tras un cierre', () => {
  it('[R109.7] el paso cortado continúa su sesión si sigue en la misma carpeta', async () => {
    const d = chain(['a', 'b']);
    const stuck: AgentAdapter = {
      async *run(req, signal) {
        if (req.agentId === 'a') {
          yield { type: 'result', text: 'plan' };
          return;
        }
        yield { type: 'session', sessionId: 'sb' };
        yield { type: 'file', path: 'b.css', change: 'created' };
        await new Promise<void>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
      },
    };
    const h1 = new Orchestrator({ getAdapter: () => stuck, decider: new MockDecider() }).start(d, 'Pedido');
    h1.bus.subscribe((e) => {
      if (e.type === 'file.produced') setTimeout(() => h1.cancel('corte'), 0);
    });
    const r1 = await h1.result;
    const plan = replayPlan(r1.events);
    expect(plan.sessions['b#1']).toEqual({ sessionId: 'sb', chain: 0 });
    const again = new ScriptedAdapter(async function* (req) {
      yield { type: 'session', sessionId: 'sb', ...(req.resume ? { resumed: true } : {}) };
      yield { type: 'result', text: 'hecho' };
    });
    const r2 = await new Orchestrator({ getAdapter: () => again, decider: new MockDecider() }).start(d, 'Pedido', {
      reuse: { fromRunId: r1.runId, outputs: plan.outputs, trail: plan.trail, interrupted: plan.interrupted, sessions: plan.sessions },
    }).result;
    expect(r2.status).toBe('succeeded');
    expect(again.calls.map((c) => c.agentId)).toEqual(['b']);
    expect(again.calls[0]!.resume).toEqual({ sessionId: 'sb', message: RESUME_TEXT });
    expect(ofType(r2.events, 'agent.request')[0]).toMatchObject({ continued: true });
  });
});

describe('SPEC-109 · tope de la salida de los comandos', () => {
  it('[R109.15] el tope se guarda entre 2.000 y 100.000 caracteres; fuera de rango no vale', () => {
    expect(DEFAULT_OUTPUT_CHARS).toBe(15_000);
    expect(normalizeSettings({ ...defaultSettings(), commandOutputChars: 4000 }).commandOutputChars).toBe(4000);
    expect(normalizeSettings({ ...defaultSettings(), commandOutputChars: 10 }).commandOutputChars).toBeUndefined();
    expect(validateSettings({ ...defaultSettings(), commandOutputChars: 500_000 }).map((p) => p.field)).toContain('commandOutputChars');
    expect(validateSettings({ ...defaultSettings(), commandOutputChars: 20_000 })).toEqual([]);
  });
});

describe('SPEC-109 · lo ya contado de una sesión', () => {
  it('[R109.23] el intento que continúa recibe los totales que dio el SDK en el anterior', async () => {
    const adapter = new ScriptedAdapter(async function* (req, n) {
      yield { type: 'session', sessionId: 's1', ...(req.resume ? { resumed: true } : {}) };
      if (n === 1) {
        yield { type: 'usage', inputTokens: 50_000, outputTokens: 2_000, costUsd: 0.286 };
        throw new AgentError('sobrecarga', true);
      }
      yield { type: 'usage', inputTokens: 22_000, outputTokens: 500, costUsd: 0.137, reported: { inputTokens: 72_000, outputTokens: 2_500, costUsd: 0.423 } };
      yield { type: 'result', text: 'hecho' };
    });
    const r = await start(adapter);
    expect(adapter.calls[1]!.resume?.reported).toEqual({ inputTokens: 50_000, outputTokens: 2_000, costUsd: 0.286 });
    // El presupuesto y las métricas cuentan cada ronda una vez.
    expect(runMetrics(r.events).total.costUsd).toBeCloseTo(0.423, 6);
  });
});

describe('SPEC-109 · cambios de los pasos anteriores', () => {
  const evidence: EvidenceSource = {
    diff: async ({ files }) => ({ diff: files.map((f) => `--- a/${f.path}\n+++ b/${f.path}\n+línea`).join('\n'), lines: files.map((f) => ({ path: f.path, added: 1, removed: 0 })) }),
  };
  const writer = (files: Record<string, { path: string; change: 'created' | 'modified'; uncertain?: boolean }[]>): AgentAdapter => ({
    async *run(req) {
      for (const f of files[req.agentId] ?? []) yield { type: 'file', ...f };
      yield { type: 'result', text: `${req.agentId} listo` };
    },
  });

  it('[R109.10] el paso recibe qué archivos tocaron los anteriores, con sus líneas, el diff y aparte lo de autor sin confirmar', async () => {
    const calls: AgentRequest[] = [];
    const inner = writer({ a: [{ path: 'src/app.ts', change: 'created' }, { path: 'otro.txt', change: 'modified', uncertain: true }] });
    const adapter: AgentAdapter = { run: (req, s) => (calls.push(req), inner.run(req, s)) };
    const r = await new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), checks: { evidence } }).start(chain(['a', 'b']), 'x').result;
    expect(r.status).toBe('succeeded');
    const b = calls.find((c) => c.agentId === 'b')!.input.text;
    expect(b).toMatch(/^a listo[^]*\n\n## Cambios de los pasos anteriores/);
    expect(b).toContain('- src/app.ts (creado, +1 −0)');
    expect(b).toContain('Autor sin confirmar (cambió mientras otro paso trabajaba a la vez):\n- otro.txt');
    expect(b).toContain('```diff\n--- a/src/app.ts');
    expect(b).not.toContain('--- a/otro.txt');
    // El primero no recibe nada: no hay pasos antes.
    expect(calls.find((c) => c.agentId === 'a')!.input.text).not.toContain('## Cambios');
  });

  it('[R109.10] salta enrutadores y el diff tiene tope', async () => {
    const d = diagram([ENTRY, agent('a'), router('r', 'rules'), agent('b'), OUTPUT], [edge('entry', 'a'), edge('a', 'r'), edge('r', 'b'), edge('b', 'output')]);
    expect([...feedingNodes(d, 'b')]).toEqual(['a']);
    const huge: EvidenceSource = { diff: async () => ({ diff: 'x'.repeat(50_000), lines: [] }) };
    const text = await upstreamChanges({ events: [{ type: 'file.produced', nodeId: 'a', path: 'f.txt', change: 'modified', seq: 1, ts: '0', runId: 'r' } as RunEvent], diagram: d, nodeId: 'b', path: [], runId: 'r', evidence: huge });
    expect(text!.length).toBeLessThan(UPSTREAM_DIFF_CHARS + 600);
  });
});

describe('SPEC-109 · escalonar las ramas en paralelo', () => {
  const parallel = () => diagram([ENTRY, agent('a'), agent('b'), OUTPUT], [edge('entry', 'a'), edge('entry', 'b'), edge('a', 'output'), edge('b', 'output')]);
  const orch = (adapter: AgentAdapter, sharedCache: boolean) =>
    new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), forRun: () => ({ getAdapter: () => adapter, decider: new MockDecider(), ...(sharedCache ? { sharedCache } : {}) }) });

  it('[R109.18] con caché compartida, la segunda rama espera a la primera respuesta de la primera', async () => {
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const adapter: AgentAdapter = {
      async *run(req) {
        log.push(`start ${req.agentId}`);
        if (log.length === 1) {
          await gate;
          log.push(`first ${req.agentId}`);
        }
        yield { type: 'token', text: '.' };
        yield { type: 'result', text: req.agentId };
      },
    };
    const run = orch(adapter, true).start(parallel(), 'x').result;
    await new Promise((r) => setTimeout(r, 30));
    expect(log).toEqual([expect.stringMatching(/^start /)]);
    release();
    const r = await run;
    expect(r.status).toBe('succeeded');
    expect(log[1]).toMatch(/^first /);
    expect(log[2]).toMatch(/^start /);
  });

  it('[R109.18] sin caché compartida, las ramas empiezan a la vez', async () => {
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const adapter: AgentAdapter = {
      async *run(req) {
        log.push(`start ${req.agentId}`);
        await gate;
        yield { type: 'result', text: req.agentId };
      },
    };
    const run = orch(adapter, false).start(parallel(), 'x').result;
    await new Promise((r) => setTimeout(r, 30));
    expect(log).toHaveLength(2);
    release();
    expect((await run).status).toBe('succeeded');
  });

  it('[R109.18] la espera tiene un máximo y no se queda colgada si la primera no responde', async () => {
    const g = new WarmGate(20);
    const lead = await g.enter(new AbortController().signal);
    expect(lead).toBeTypeOf('function');
    const t = Date.now();
    expect(await g.enter(new AbortController().signal)).toBeUndefined();
    expect(Date.now() - t).toBeGreaterThanOrEqual(15);
    lead!();
    // Con la caché llena, el siguiente que llega es líder y no espera.
    expect(await g.enter(new AbortController().signal)).toBeTypeOf('function');
    expect(STAGGER_MS).toBe(10_000);
  });
});

describe('SPEC-109 · límites de uso', () => {
  it('[R109.8] tras un límite de uso se espera lo que pide el servicio, sin gastar los intentos, y se continúa la sesión', async () => {
    const sleeps: number[] = [];
    const adapter = new ScriptedAdapter(async function* (req, n) {
      yield { type: 'session', sessionId: 's1', ...(req.resume ? { resumed: true } : {}) };
      if (n <= 2) throw new AgentError('límite', true, [], { kind: 'rate_limit', retryAfterMs: 30_000 });
      yield { type: 'result', text: 'hecho' };
    });
    const orch = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), sleep: async (ms) => void sleeps.push(ms), newRunId: () => 'run-1' });
    const r = await orch.start(chain(['a']), 'x', { retry: { maxAttempts: 1, baseDelayMs: 1 } }).result;
    expect(r.status).toBe('succeeded');
    expect(sleeps.every((ms) => ms >= 30_000)).toBe(true);
    expect(adapter.calls[2]!.resume).toEqual({ sessionId: 's1', message: CONTINUE_TEXT });
  });
});
