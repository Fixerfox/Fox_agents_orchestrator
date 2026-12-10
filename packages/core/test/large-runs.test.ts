import { describe, expect, it, vi } from 'vitest';
import { MockAgent, MockDecider, Orchestrator, clipOutline, generatedFolders, parseVerdict, runMetrics, type AgentAdapter, type Diagram, type RunEvent, type SupervisorReview, type SupervisorVerdict } from '../src';
import { ConcurrencyLimiter } from '../src/execution/run/concurrency-limiter';

const OK: SupervisorVerdict = { ok: true, reason: '', summary: 'bien', severity: 'none', problems: [] };
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const ofType = <T extends RunEvent['type']>(events: readonly RunEvent[], type: T) => events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
/** Entrada → cada paso en paralelo → Salida. */
const fan = (ids: string[]): Diagram => ({
  id: 'd',
  name: 'D',
  schemaVersion: 1,
  nodes: [{ id: 'entry', kind: 'entry' }, ...ids.map((id) => ({ id, kind: 'agent' as const, agentId: id })), { id: 'output', kind: 'output' }],
  edges: ids.flatMap((id) => [{ id: `i-${id}`, from: 'entry', to: id }, { id: `o-${id}`, from: id, to: 'output' }]),
});

describe('SPEC-107 · funciones puras', () => {
  it('[R107.1] las carpetas generadas solo se reconocen por lo que hay al lado', () => {
    expect(generatedFolders(['Assets', 'ProjectSettings', 'Library', 'Temp', 'Build', 'docs'])).toEqual(['Library', 'Temp']);
    expect(generatedFolders(['Juego.uproject', 'Saved', 'Source'])).toEqual(['Saved']);
    expect(generatedFolders(['project.godot', '.godot', 'scenes'])).toEqual(['.godot']);
    expect(generatedFolders(['Library', 'Temp', 'src'])).toEqual([]);
  });

  it('[R107.9] al recortar por el medio quedan los títulos de lo omitido, sin pasar del tope', () => {
    const text = `Inicio\n${'a'.repeat(4000)}\n## Para agent-3\n${'b'.repeat(3000)}\n## Para agent-4\n${'c'.repeat(3000)}\nclass Puente {\n${'d'.repeat(4000)}\nFin`;
    const out = clipOutline(text, 6000);
    expect(out.length).toBeLessThanOrEqual(6000);
    expect(out.startsWith('Inicio')).toBe(true);
    expect(out.endsWith('Fin')).toBe(true);
    for (const x of ['## Para agent-3', '## Para agent-4', 'class Puente', 'caracteres omitidos']) expect(out).toContain(x);
    expect(clipOutline('corto', 6000)).toBe('corto');
    expect(clipOutline('x'.repeat(9000), 6000)).toContain('caracteres omitidos');
    const many = Array.from({ length: 900 }, (_, i) => `# Título ${i} ${'z'.repeat(40)}`).join('\n');
    expect(clipOutline(many, 6000).length).toBeLessThanOrEqual(6000);
  });

  it('[R107.20] «APRUEBA» y «RECHAZA» también son veredictos', () => {
    expect(parseVerdict('VEREDICTO: APRUEBA')).toBe('approved');
    expect(parseVerdict('## VEREDICTO: **RECHAZA**')).toBe('rejected');
    expect(parseVerdict('VEREDICTO: APROBADO')).toBe('approved');
    expect(parseVerdict('VEREDICTO: rechazable')).toBeUndefined();
  });

  it('[R107.16] las métricas cuentan lo nuevo y, aparte, lo releído de la caché', () => {
    const base = { runId: 'r', ts: '2026-12-10T10:00:00.000Z' };
    const events = [
      { ...base, seq: 1, type: 'node.started', nodeId: 'a', input: { text: '', files: [] } },
      { ...base, seq: 2, type: 'agent.usage', nodeId: 'a', inputTokens: 1000, outputTokens: 50, cachedTokens: 900 },
      { ...base, seq: 3, type: 'agent.usage', nodeId: 'a', inputTokens: 100, outputTokens: 10, cachedTokens: 40, source: 'supervisor' },
      { ...base, seq: 4, type: 'node.finished', nodeId: 'a', status: 'succeeded' },
    ] as unknown as RunEvent[];
    const m = runMetrics(events);
    expect(m.total).toMatchObject({ tokens: 150, cachedTokens: 900 });
    expect(m.supervisor).toMatchObject({ tokens: 70, cachedTokens: 40 });
  });
});

describe('SPEC-107 · huecos', () => {
  it('[R107.7] un paso revisado se cierra sin esperar a que haya hueco', async () => {
    let free!: () => void;
    const hold = new Promise<void>((r) => (free = r));
    const agents: AgentAdapter = {
      async *run(req) {
        if (req.nodeId === 'largo') await hold;
        yield { type: 'result', text: 'hecho' };
      },
    };
    const orch = new Orchestrator({ getAdapter: () => agents, decider: new MockDecider({ supervise: () => tick().then(() => OK) }), supervisor: { review: () => true } });
    const handle = orch.start(fan(['corto', 'largo']), 'x', { maxConcurrency: 1 });
    // El largo ocupa el único hueco y no acaba: el corto se cierra igual.
    await vi.waitFor(() => expect(handle.bus.history().some((e) => e.type === 'node.finished' && e.nodeId === 'corto')).toBe(true));
    expect(handle.bus.history().some((e) => e.type === 'node.started' && e.nodeId === 'largo')).toBe(true);
    expect(handle.bus.history().some((e) => e.type === 'node.finished' && e.nodeId === 'largo')).toBe(false);
    free();
    expect((await handle.result).status).toBe('succeeded');
  });

  it('[R107.8] quien vuelve a trabajar pasa delante de los que no han empezado, y el hueco no se suelta dos veces', async () => {
    const limiter = new ConcurrencyLimiter(1);
    const signal = new AbortController().signal;
    const slot = { held: true };
    await limiter.acquire();
    limiter.free(slot);
    limiter.free(slot);
    await limiter.acquire();
    const order: string[] = [];
    void limiter.acquire().then(() => order.push('nuevo'));
    void limiter.ensure(slot, signal).then(() => order.push('vuelve'));
    limiter.release();
    await tick();
    expect(order).toEqual(['vuelve']);
    limiter.free(slot);
    await tick();
    expect(order).toEqual(['vuelve', 'nuevo']);
  });
});

describe('SPEC-107 · revisión del Supervisor', () => {
  const start = (supervise: (r: SupervisorReview) => Promise<SupervisorVerdict>, agent: AgentAdapter = new MockAgent({ a: { output: 'uno' } })) =>
    new Orchestrator({ getAdapter: () => agent, decider: new MockDecider({ supervise }), supervisor: { review: () => true } }).start(fan(['a']), 'x').result;

  it('[R107.13] si falla una vez se reintenta; si falla dos, el aviso dice por qué', async () => {
    let n = 0;
    const once = await start(() => (n++ === 0 ? Promise.reject(new Error('respuesta cortada')) : Promise.resolve(OK)));
    expect(n).toBe(2);
    expect(ofType(once.events, 'supervisor.alert')).toEqual([]);
    expect(ofType(once.events, 'supervisor.note')).toMatchObject([{ reviewed: true }]);
    const twice = await start(() => Promise.reject(new Error('respuesta cortada')));
    expect(ofType(twice.events, 'supervisor.alert')).toMatchObject([{ rule: 'unchecked', detail: expect.stringContaining('respuesta cortada') }]);
  });

  it('[R107.6] lo que puede ser de otro paso no cuenta como suyo en la revisión', async () => {
    const seen: SupervisorReview[] = [];
    const agent: AgentAdapter = {
      async *run() {
        yield { type: 'file', path: 'mio.md', change: 'created' };
        yield { type: 'file', path: 'ajeno.md', change: 'modified', via: 'command', uncertain: true };
        yield { type: 'result', text: 'hecho' };
      },
    };
    const r = await start((x) => (seen.push(x), Promise.resolve(OK)), agent);
    expect(seen[0]!.output.files).toEqual(['mio.md']);
    expect(seen[0]!.evidence).toMatchObject({ stats: { created: 1, modified: 0 }, uncertain: ['ajeno.md'] });
    expect(ofType(r.events, 'file.produced').map((e) => e.uncertain)).toEqual([undefined, true]);
  });

  it('[R107.17] el uso del Supervisor dice lo que leyó de la caché', async () => {
    const r = await start(() => Promise.resolve({ ...OK, usage: { inputTokens: 100, outputTokens: 5, cachedTokens: 80 } }));
    expect(ofType(r.events, 'agent.usage').filter((e) => e.source === 'supervisor')).toMatchObject([{ cachedTokens: 80 }]);
  });
});
