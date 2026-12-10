import { describe, expect, it, vi } from 'vitest';
import { DELEGATE_MS, MockAgent, MockDecider, Orchestrator, delegateViews, memoryFromEvents, memorySignals, renderMemory, replayPlan, UNFINISHED_CONTINUE, type DelegateRequest, type DelegateVerdict, type Diagram, type RunEvent, type RunHandle, type RunVerification, type SupervisorVerdict } from '../src';
import { FakeTimers, flush } from './fake-timers';

const OK: SupervisorVerdict = { ok: true, reason: '', summary: 'Hizo lo pedido' };
const STOPPED: SupervisorVerdict = { ok: false, reason: 'Falta la música', severity: 'high', problems: [{ text: 'No hay música', evidence: 'gdd.md:40' }], summary: 'Se detuvo' };
const SEGUIR: DelegateVerdict = { decision: 'continue', reason: 'La entrega sí tiene la música', evidence: ['Entrega, sección «Música»'], usage: { inputTokens: 1000, outputTokens: 50, costUsd: 0.01 } };

const INNER: Diagram = { id: 'arte', name: 'Arte', schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry' }, { id: 'p', kind: 'agent', agentId: 'pintor', label: 'Pintar', task: 'Pinta el cielo' }, { id: 'output', kind: 'output' }], edges: [{ id: 'x', from: 'entry', to: 'p' }, { id: 'y', from: 'p', to: 'output' }] };
const FLOW: Diagram = {
  id: 'd',
  name: 'Juego',
  schemaVersion: 1,
  nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'a', label: 'Documento', task: 'Escribe el GDD' }, { id: 's', kind: 'subdiagram', label: 'Dept. Arte', subdiagram: { templateId: 'arte', version: 'latest' } }, { id: 'output', kind: 'output' }],
  edges: [{ id: 'e0', from: 'entry', to: 'a' }, { id: 'e1', from: 'a', to: 's' }, { id: 'e2', from: 's', to: 'output' }],
};

type Resolve = (r: DelegateRequest, s: AbortSignal) => Promise<DelegateVerdict>;

/** `fails`: cuántas veces seguidas protesta el Supervisor del primer paso. */
function rig(resolve: Resolve | undefined, o: { fails?: number; verifyRun?: (r: RunVerification) => void; reuse?: ReturnType<typeof replayPlan>; correction?: string } = {}) {
  const agents = new MockAgent({ a: { output: '# GDD\n\nMúsica: tres temas', usage: { inputTokens: 10, outputTokens: 1, costUsd: 0 } }, pintor: { output: 'cielo.png' } });
  let left = o.fails ?? 1;
  const timers = new FakeTimers();
  const decider = new MockDecider({
    supervise: async () => (left-- > 0 ? STOPPED : OK),
    ...(resolve ? { resolve } : {}),
    verifyRun: async (r) => (o.verifyRun?.(r), { met: true, missing: '' }),
  });
  const orch = new Orchestrator({ getAdapter: () => agents, decider, supervisor: { review: () => true }, timers, resolveTemplate: () => INNER, agentProfile: async (id) => ({ name: `Agente ${id}`, purpose: `Sirve para ${id}`, skills: [], mcp: [] }), projectMemory: async () => ({ text: 'Siempre en español', ids: ['m1'] }) });
  const handle = orch.start(FLOW, 'Haz un juego', o.reuse ? { reuse: { fromRunId: 'r0', outputs: {}, answers: o.reuse.answers } } : {});
  return { agents, handle, timers };
}

const ofType = <T extends RunEvent['type']>(events: readonly RunEvent[], type: T) => events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
/** Espera a la pregunta número `n` y la devuelve. */
const question = async (h: RunHandle, n = 1) => {
  await vi.waitFor(() => expect(ofType(h.bus.history(), 'agent.question')).toHaveLength(n));
  return ofType(h.bus.history(), 'agent.question')[n - 1]!.questionId;
};
const returned = async (h: RunHandle) => {
  await vi.waitFor(() => expect(ofType(h.bus.history(), 'delegate.returned')).not.toHaveLength(0));
  return ofType(h.bus.history(), 'delegate.returned').at(-1)!;
};

describe('SPEC-106 · lo que sabe y lo que responde', () => {
  it('[R106.4] recibe el aviso con sus pruebas, el pedido, el diagrama con subdiagramas, la entrega entera y las memorias', async () => {
    let seen!: DelegateRequest;
    const { handle } = rig(async (r) => ((seen = r), SEGUIR));
    expect(handle.delegate(await question(handle))).toBe(true);
    await handle.result;
    expect(seen).toMatchObject({ missing: 'Falta la música', evidence: ['No hay música — gdd.md:40'], order: 'Haz un juego', step: 'Documento', task: 'Escribe el GDD', purpose: 'Sirve para a', projectMemory: 'Siempre en español' });
    expect(seen.output.text).toContain('Música: tres temas');
    expect(seen.input.text).toBe('Haz un juego');
    expect(seen.memory).toContain('Avisos abiertos');
    expect(seen.diagram).toContain('«Documento» [agent], agente «Agente a» (Sirve para a) · en marcha ← ESTE PASO · tarea: Escribe el GDD → «Dept. Arte»');
    expect(seen.diagram).toContain('### Juego › Dept. Arte');
    expect(seen.diagram).toContain('«Pintar» [agent], agente «Agente pintor» (Sirve para pintor) · sin empezar');
  });

  it('[R106.7][R106.11] con «continue» responde «Seguir igualmente», firmado y con sus pruebas', async () => {
    const { handle, agents } = rig(async () => SEGUIR);
    handle.delegate(await question(handle));
    const { events, status } = await handle.result;
    expect(status).toBe('succeeded');
    expect(ofType(events, 'agent.answer')).toMatchObject([{ nodeId: 'a', text: UNFINISHED_CONTINUE, by: 'delegate', reason: SEGUIR.reason, evidence: SEGUIR.evidence }]);
    expect(agents.callsOf('a')).toHaveLength(1);
  });

  it('[R106.7] con «retry» el paso recibe sus instrucciones y se vuelve a revisar', async () => {
    const { handle, agents } = rig(async () => ({ decision: 'retry', reason: 'Dirección lo descartó', evidence: ['decisiones.md:12'], instructions: 'Quita el castigo de gdd.md' }));
    handle.delegate(await question(handle));
    const { events } = await handle.result;
    expect(agents.callsOf('a')[1]!.input.text).toContain('Quita el castigo de gdd.md');
    expect(ofType(events, 'supervisor.reviewing').filter((e) => e.nodeId === 'a')).toHaveLength(2);
  });

  it('[R106.8] con «person» la pregunta sigue abierta, con su opinión', async () => {
    const { handle } = rig(async () => ({ decision: 'person', reason: 'El contenido sensible lo decides tú', evidence: ['legal.md:3'] }));
    const q = await question(handle);
    handle.delegate(q);
    expect(await returned(handle)).toMatchObject({ questionId: q, outcome: 'person', reason: 'El contenido sensible lo decides tú', evidence: ['legal.md:3'] });
    expect(handle.pendingQuestions()).toMatchObject([{ questionId: q, kind: 'unfinished', delegate: { state: 'returned', outcome: 'person' } }]);
    handle.cancel();
    await handle.result;
  });

  it('[R106.8] sin pruebas no decide nada, aunque diga que sí', async () => {
    const { handle } = rig(async () => ({ ...SEGUIR, evidence: [' '] }));
    handle.delegate(await question(handle));
    expect(await returned(handle)).toMatchObject({ outcome: 'person', reason: expect.stringContaining('pruebas suficientes') });
    expect(ofType(handle.bus.history(), 'agent.answer')).toHaveLength(0);
    handle.cancel();
    await handle.result;
  });

  it('[R106.7][R106.14] unas instrucciones vacías o «Parar la ejecución» no valen: la pregunta vuelve', async () => {
    for (const instructions of ['', 'parar la ejecución']) {
      const { handle } = rig(async () => ({ decision: 'retry', reason: 'x', evidence: ['y'], instructions }));
      handle.delegate(await question(handle));
      expect(await returned(handle)).toMatchObject({ outcome: 'failed' });
      handle.cancel();
      await handle.result;
    }
  });

  it('[R106.9] el error que acepta queda en la memoria para los pasos siguientes', async () => {
    const { handle, agents } = rig(async () => ({ ...SEGUIR, accepted: 'El plan cita 37 sistemas y son 38' }));
    handle.delegate(await question(handle));
    await handle.result;
    expect(agents.callsOf('pintor')[0]!.memory).toContain('Queda sin corregir: El plan cita 37 sistemas y son 38');
  });
});

describe('SPEC-106 · una sola respuesta', () => {
  it('[R106.2] pulsar dos veces no lanza dos agentes', async () => {
    const resolve = vi.fn<Resolve>(() => new Promise(() => undefined));
    const { handle } = rig(resolve);
    const q = await question(handle);
    expect([handle.delegate(q), handle.delegate(q)]).toEqual([true, false]);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(1));
    expect(handle.pendingQuestions()[0]!.delegate).toMatchObject({ state: 'deciding' });
    handle.cancel();
    await handle.result;
  });

  it('[R106.2] si la persona responde antes, vale la suya y el agente se para', async () => {
    let signal!: AbortSignal;
    let late!: (v: DelegateVerdict) => void;
    const { handle } = rig((_r, s) => ((signal = s), new Promise((res) => (late = res))));
    const q = await question(handle);
    handle.delegate(q);
    await vi.waitFor(() => expect(late).toBeDefined());
    expect(handle.answer(q, UNFINISHED_CONTINUE)).toBe(true);
    expect(signal.aborted).toBe(true);
    late({ decision: 'retry', reason: 'tarde', evidence: ['x'], instructions: 'otra cosa' });
    const { events } = await handle.result;
    expect(ofType(events, 'agent.answer')).toHaveLength(1);
    expect(ofType(events, 'agent.answer')[0]!.by).toBeUndefined();
    expect(ofType(events, 'delegate.returned')).toHaveLength(0);
  });

  it('[R106.2] cancelar lo para y la pregunta sigue abierta; se puede volver a pedir', async () => {
    const resolve = vi.fn<Resolve>().mockImplementationOnce(() => new Promise(() => undefined)).mockResolvedValue(SEGUIR);
    const { handle } = rig(resolve);
    const q = await question(handle);
    handle.delegate(q);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(1));
    expect(handle.cancelDelegate(q)).toBe(true);
    expect(await returned(handle)).toMatchObject({ outcome: 'cancelled' });
    expect(handle.delegate(q)).toBe(true);
    expect((await handle.result).status).toBe('succeeded');
  });

  it('[R106.10] a la tercera del mismo paso ya no decide', async () => {
    const { handle } = rig(async () => ({ decision: 'retry', reason: 'falta', evidence: ['x'], instructions: 'Añade la música' }), { fails: 3 });
    for (const n of [1, 2]) expect(handle.delegate(await question(handle, n))).toBe(true);
    const third = await question(handle, 3);
    expect(handle.delegate(third)).toBe(false);
    expect(delegateViews(handle.bus.history()).get(third)).toEqual({ state: 'idle', spent: true });
    handle.answer(third, UNFINISHED_CONTINUE);
    await handle.result;
  });

  it('[R106.1] solo vale para las preguntas del Supervisor, y si el motor sabe', async () => {
    const agents = new MockAgent({ a: { output: 'x', asks: [{ question: '¿Color?' }] } });
    const orch = new Orchestrator({ getAdapter: () => agents, decider: new MockDecider({ resolve: async () => SEGUIR }) });
    const h = orch.start({ ...FLOW, nodes: FLOW.nodes.filter((n) => n.id !== 's'), edges: [{ id: 'e0', from: 'entry', to: 'a' }, { id: 'e1', from: 'a', to: 'output' }] }, 'x');
    expect(h.delegate(await question(h))).toBe(false);
    expect(h.pendingQuestions()[0]!.delegate).toBeUndefined();
    h.cancel();
    await h.result;
    const { handle } = rig(undefined);
    expect(handle.delegate(await question(handle))).toBe(false);
    handle.cancel();
    await handle.result;
  });
});

describe('SPEC-106 · límites', () => {
  it('[R106.14] a los 3 minutos la pregunta vuelve a la persona, sin responder nada', async () => {
    const { handle, timers } = rig(() => new Promise(() => undefined));
    handle.delegate(await question(handle));
    await flush();
    timers.advance(DELEGATE_MS + 1);
    expect(await returned(handle)).toMatchObject({ outcome: 'timeout' });
    expect(handle.pendingQuestions()).toHaveLength(1);
    handle.cancel();
    await handle.result;
  });

  it('[R106.14] si falla, vuelve con el motivo', async () => {
    const { handle } = rig(async () => Promise.reject(new Error('el agente no dio una respuesta legible.\ntraza')));
    handle.delegate(await question(handle));
    expect(await returned(handle)).toMatchObject({ outcome: 'failed', reason: 'el agente no dio una respuesta legible.' });
    handle.cancel();
    await handle.result;
  });

  it('[R106.15] su gasto va al paso y al uso de la ejecución', async () => {
    const { handle } = rig(async () => SEGUIR);
    handle.delegate(await question(handle));
    const { events, usage } = await handle.result;
    expect(ofType(events, 'agent.usage').filter((e) => e.source === 'supervisor' && e.nodeId === 'a')).toMatchObject([{ inputTokens: 1000, outputTokens: 50 }]);
    expect(usage.inputTokens).toBeGreaterThanOrEqual(1010);
  });
});

describe('SPEC-106 · no lo dijo la persona', () => {
  it('[R106.12] la comprobación final lo recibe aparte, y no propone memoria', async () => {
    let seen!: RunVerification;
    const { handle } = rig(async () => ({ decision: 'retry', reason: 'Dirección lo descartó', evidence: ['x:1'], instructions: 'Quita el castigo' }), { verifyRun: (r) => (seen = r) });
    handle.delegate(await question(handle));
    const { events } = await handle.result;
    expect(seen.decisions).toBeUndefined();
    expect(seen.delegated![0]).toContain('Quita el castigo (Dirección lo descartó)');
    expect(memorySignals(events)).toEqual([]);
    expect(events.some((e) => e.type === 'supervisor.feedback')).toBe(false);
  });

  it('[R106.12] la memoria dice quién decidió, y sin Delegado sigue como antes', async () => {
    const { handle } = rig(async () => SEGUIR);
    handle.delegate(await question(handle));
    const { events } = await handle.result;
    const text = (ev: readonly RunEvent[]) => renderMemory(memoryFromEvents(ev), { labelOf: (id) => id }).text;
    expect(text(events)).toContain('Decisiones durante la ejecución:');
    expect(text(events)).toContain('(lo decidió un agente, no la persona: La entrega sí tiene la música)');
    expect(text(events.map((e) => (e.type === 'agent.answer' ? { ...e, by: undefined } : e)) as RunEvent[])).toContain('Decisiones de la persona:');
  });

  it('[R106.13] al reanudar se reutiliza y sigue firmada por el agente', async () => {
    const first = rig(async () => SEGUIR);
    first.handle.delegate(await question(first.handle));
    const plan = replayPlan((await first.handle.result).events);
    const resolve = vi.fn<Resolve>();
    const { handle } = rig(resolve, { reuse: plan });
    const { events } = await handle.result;
    expect(ofType(events, 'agent.answer')).toMatchObject([{ text: UNFINISHED_CONTINUE, reused: true, by: 'delegate', reason: SEGUIR.reason, evidence: SEGUIR.evidence }]);
    expect(resolve).not.toHaveBeenCalled();
  });
});
