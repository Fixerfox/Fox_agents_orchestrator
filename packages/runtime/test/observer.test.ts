import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockAgent, MockDecider, Orchestrator, defaultSettings, type Diagram, type ObserverReport, type ObserverRequest, type RunEvent, type SupervisorVerdict } from '@orquestador/core';
import { ProjectStore, observationsOf } from '@orquestador/store';
import { RunService, createDemoParts, runDefaultsFrom } from '../src';
import { FakeTimers, MIN } from '../../core/test/fake-timers';
import { portsOf } from './ports';

const D: Diagram = {
  id: 'd',
  name: 'Juego',
  schemaVersion: 1,
  nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'a' }, { id: 'b', kind: 'agent', agentId: 'b' }, { id: 'output', kind: 'output' }],
  edges: [{ id: 'e1', from: 'entry', to: 'a' }, { id: 'e2', from: 'a', to: 'b' }, { id: 'e3', from: 'b', to: 'output' }],
};
const OK: SupervisorVerdict = { ok: true, reason: '', summary: 'ok' };
const BAD: SupervisorVerdict = { ok: false, reason: 'Falta la música', severity: 'high', problems: [{ text: 'No hay música', evidence: 'gdd.md:40' }], summary: 'Se detuvo' };
const EMPTY: ObserverReport = { findings: [], retire: [] };

let dir: string;
let store: ProjectStore;
beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'orq-obs-'));
  store = await ProjectStore.create(dir, { name: 'p' });
  await store.diagrams.save(D);
});
afterEach(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));

type Observe = (r: ObserverRequest, s: AbortSignal) => Promise<ObserverReport>;
/** `bad`: cuántas veces protesta el Supervisor, cada una con su pregunta. */
function rig(observe: Observe, o: { bad?: number; max?: number; on?: boolean } = {}) {
  let left = o.bad ?? 0;
  const timers = new FakeTimers();
  const decider = new MockDecider({ supervise: async () => (left-- > 0 ? BAD : OK), verifyRun: async () => ({ met: true, missing: '' }), observe });
  const orch = new Orchestrator({ getAdapter: () => new MockAgent({ a: { output: 'Música: tres temas' }, b: { output: 'fin' } }), decider, supervisor: { review: () => true } });
  const settings = { ...defaultSettings(), developerMode: o.on ?? true, observerMax: o.max ?? 20 };
  const svc = new RunService({ ...portsOf(store), observations: observationsOf(store.paths, () => store.getWorkFolder()), timers }, orch, () => runDefaultsFrom(settings));
  return { svc, timers };
}
const logOf = async (runId: string) => (await fs.readFile(join(store.paths.runDir(runId), 'events.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as RunEvent & Record<string, unknown>);
const types = (events: readonly { type: string }[], type: string) => events.filter((e) => e.type === type) as (RunEvent & Record<string, unknown>)[];
const pending = async (svc: RunService, runId: string) => {
  await vi.waitFor(() => expect(svc.pending(runId)).toHaveLength(1));
  return svc.pending(runId)[0]!;
};

describe('SPEC-105 · cuándo trabaja', () => {
  it('[R105.2] con el modo apagado, o quitado al ejecutar, no hay Observador, ni documento, ni eventos', async () => {
    const observe = vi.fn<Observe>(async () => EMPTY);
    for (const [on, input] of [[false, {}], [true, { observe: false }]] as const) {
      const { svc } = rig(observe, { on });
      const { runId } = await svc.start({ diagramId: 'd', order: 'x', ...input });
      await svc.observed(runId);
      expect(await svc.observations(runId)).toBeNull();
      expect((await logOf(runId)).some((e) => e.type.startsWith('observer.'))).toBe(false);
    }
    expect(observe).not.toHaveBeenCalled();
  });

  it('[R105.5] sin señales solo hay una consulta, al terminar, y deja el documento cerrado', async () => {
    const observe = vi.fn<Observe>(async () => EMPTY);
    const { svc } = rig(observe);
    const { runId } = await svc.start({ diagramId: 'd', order: 'Haz un juego' });
    await svc.observed(runId);
    expect(observe.mock.calls.map(([r]) => r.final)).toEqual([true]);
    expect(observe.mock.calls[0]![0]).toMatchObject({ order: 'Haz un juego', model: 'claude-sonnet-5-5' });
    expect((await svc.observations(runId))!.doc).toMatchObject({ status: 'succeeded', consults: 1, findings: [] });
  });

  it('[R105.5] una pregunta se mira al momento; nunca hay dos consultas a la vez', async () => {
    let now = 0;
    let most = 0;
    const { svc } = rig(async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      return EMPTY;
    }, { bad: 2 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    for (let i = 0; i < 2; i++) svc.answer(runId, (await pending(svc, runId)).questionId, 'Seguir igualmente');
    await svc.observed(runId);
    expect(most).toBe(1);
  });

  it('[R105.5][R105.20] reserva una para el final y, al llegar al máximo, lo dice', async () => {
    const observe = vi.fn<Observe>(async () => EMPTY);
    const { svc } = rig(observe, { bad: 1, max: 1 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    svc.answer(runId, (await pending(svc, runId)).questionId, 'Seguir igualmente');
    await svc.observed(runId);
    expect(observe.mock.calls.map(([r]) => r.final)).toEqual([true]);
    expect(types(await logOf(runId), 'observer.skipped')[0]).toMatchObject({ reason: 'limit' });
  });

  it('[R105.20] cerca del límite de la suscripción solo hace la del final', async () => {
    const observe = vi.fn<Observe>(async () => ({ ...EMPTY, nearLimit: true }));
    const { svc } = rig(observe, { bad: 2 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    const first = await pending(svc, runId);
    await vi.waitFor(async () => expect((await svc.observations(runId))!.doc.consults).toBe(1));
    svc.answer(runId, first.questionId, 'Seguir igualmente');
    svc.answer(runId, (await pending(svc, runId)).questionId, 'Seguir igualmente');
    await svc.observed(runId);
    expect(observe.mock.calls.map(([r]) => r.final)).toEqual([false, true]);
    expect(types(await logOf(runId), 'observer.skipped')[0]).toMatchObject({ reason: 'near-limit' });
  });
});

describe('SPEC-105 · lo que deja', () => {
  it('[R105.11] opina junto a la pregunta, sin responderla; después, el registro lo conserva', async () => {
    const { svc } = rig(async (r) => ({ findings: [], retire: [], ...(r.question ? { advice: { option: 'Seguir igualmente', reason: 'La entrega tiene la música', evidence: [{ seq: 1 }] } } : {}) }), { bad: 1 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    await vi.waitFor(() => expect(svc.pending(runId)[0]?.advice).toMatchObject({ option: 'Seguir igualmente', reason: 'La entrega tiene la música', evidence: [{ ok: true, seq: 1 }] }));
    expect(svc.pending(runId)).toHaveLength(1);
    svc.answer(runId, svc.pending(runId)[0]!.questionId, 'Seguir igualmente');
    await svc.observed(runId);
    expect(types(await logOf(runId), 'observer.advice')).toHaveLength(1);
  });

  it('[R105.11] si la persona responde antes, la opinión se descarta', async () => {
    let free!: () => void;
    const gate = new Promise<void>((r) => (free = r));
    const observe = vi.fn<Observe>(async (r) => {
      if (!r.question) return EMPTY;
      await gate;
      return { ...EMPTY, advice: { option: 'Repetir el paso', reason: 'Falta', evidence: [] } };
    });
    const { svc } = rig(observe, { bad: 1 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    const q = await pending(svc, runId);
    await vi.waitFor(() => expect(observe).toHaveBeenCalled());
    svc.answer(runId, q.questionId, 'Seguir igualmente');
    await svc.settled(runId);
    free();
    await svc.observed(runId);
    expect(types(await logOf(runId), 'observer.advice')).toHaveLength(0);
  });

  it('[R105.12][R105.14][R105.21] los hallazgos llegan al documento y al registro, y la persona los cambia', async () => {
    const { svc } = rig(async () => ({ findings: [{ title: 'Nadie lee el veredicto', type: 'diagram', severity: 'high', what: 'x', evidence: [{ seq: 1 }] }, { title: 'Inventado', type: 'app', severity: 'high', what: 'y', evidence: [{ seq: 9999 }] }], retire: [], usage: { inputTokens: 100, outputTokens: 7, costUsd: 0.01 } }));
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    await svc.observed(runId);
    const { doc, file } = (await svc.observations(runId))!;
    expect(doc.findings.map((f) => [f.id, f.confirmed, f.severity])).toEqual([['H1', true, 'high'], ['H2', false, 'low']]);
    expect(doc.usage).toMatchObject({ inputTokens: 100, outputTokens: 7 });
    expect(await fs.readFile(join(dir, file), 'utf8')).toContain('Nadie lee el veredicto');
    const log = await logOf(runId);
    expect(types(log, 'observer.finding').map((e) => e['id'])).toEqual(['H1', 'H2']);
    expect(types(log, 'observer.usage').map((e) => e['consults'])).toEqual([0, 1]);
    expect(new Set(log.map((e) => e.seq)).size).toBe(log.length);
    expect((await svc.decideFinding(runId, 'H1', { state: 'dismissed', note: 'Es a propósito' })).doc.findings[0]).toMatchObject({ state: 'dismissed', note: 'Es a propósito' });
    await expect(svc.decideFinding(runId, 'H9', { state: 'fixed' })).rejects.toThrow('ya no existe');
    expect((await svc.observations(runId))!.doc.findings[0]!.state).toBe('dismissed');
  });

  it('[R105.15] lo que apunta no llega a los agentes ni a los archivos del paso', async () => {
    const { svc } = rig(async (r) => ({ findings: [{ title: 'SOLO PARA LA PERSONA', type: 'agent', severity: 'low', what: 'x', evidence: [{ seq: 1 }] }], retire: [], ...(r.question ? { advice: { option: 'Seguir igualmente', reason: 'ok', evidence: [] } } : {}) }), { bad: 1 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    await vi.waitFor(() => expect(svc.pending(runId)[0]?.advice).toBeDefined());
    svc.answer(runId, svc.pending(runId)[0]!.questionId, 'Seguir igualmente');
    await svc.observed(runId);
    const log = await logOf(runId);
    expect(JSON.stringify(types(log, 'agent.request'))).not.toContain('SOLO PARA LA PERSONA');
    expect(types(log, 'file.produced')).toEqual([]);
  });
});

describe('SPEC-105 · no estorba', () => {
  it('[R105.19] si falla, la ejecución termina igual y queda el motivo', async () => {
    const { svc } = rig(async () => Promise.reject(new Error('Sin sesión')));
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    await svc.observed(runId);
    expect((await svc.list()).find((r) => r.runId === runId)?.status).toBe('succeeded');
    expect(types(await logOf(runId), 'observer.skipped')[0]).toMatchObject({ reason: 'failed', detail: 'Sin sesión' });
    expect((await svc.observations(runId))!.doc.skipped).toHaveLength(1);
  });

  it('[R105.19] la ejecución termina sin esperarlo, y la última consulta se corta a los 5 minutos', async () => {
    let cut = false;
    const observe = vi.fn<Observe>((_r, signal) => new Promise(() => signal.addEventListener('abort', () => (cut = true))));
    const { svc, timers } = rig(observe);
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    await svc.settled(runId);
    expect((await svc.list()).find((r) => r.runId === runId)?.status).toBe('succeeded');
    await vi.waitFor(() => expect(observe).toHaveBeenCalled());
    await timers.advance(5 * MIN);
    await svc.observed(runId);
    expect(cut).toBe(true);
    expect(types(await logOf(runId), 'observer.skipped')[0]).toMatchObject({ reason: 'timeout' });
  });

  it('[R105.20] su gasto va aparte: no suma en la ejecución', async () => {
    const { svc } = rig(async () => ({ ...EMPTY, usage: { inputTokens: 5_000_000, outputTokens: 1, costUsd: 9 } }), { bad: 1 });
    const { runId } = await svc.start({ diagramId: 'd', order: 'x' });
    const q = await pending(svc, runId);
    await vi.waitFor(async () => expect((await svc.observations(runId))!.doc.consults).toBe(1));
    svc.answer(runId, q.questionId, 'Seguir igualmente');
    await svc.observed(runId);
    expect((await svc.list()).find((r) => r.runId === runId)!.usage.inputTokens).toBeLessThan(5_000_000);
  });

  it('[R105.21] con el motor simulado hay un Observador simulado', async () => {
    const { decider } = createDemoParts();
    const r = await decider.observe!({ signals: '- [alert] a: Falta algo (evento 7)' } as ObserverRequest, new AbortController().signal);
    expect(r.findings[0]).toMatchObject({ evidence: [{ seq: 7 }] });
  });
});
