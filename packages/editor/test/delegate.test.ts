import { describe, expect, it } from 'vitest';
import type { RunEvent } from '@orquestador/core';
import { CHANNELS, auditEntries, deriveLive, parseRequest, runStory, runTimeline, summarizeEvent, summarizeRun, transcriptItems } from '../src';

let seq = 0;
const ev = (body: Record<string, unknown>) => ({ runId: 'r', seq: ++seq, ts: new Date(Date.parse('2026-12-10T10:00:00Z') + seq * 1000).toISOString(), ...body }) as unknown as RunEvent;
const ask = (questionId = 'q-1') => ev({ type: 'agent.question', nodeId: 'a', questionId, text: 'El Supervisor cree…', options: ['Repetir el paso'], kind: 'unfinished' });
const start = [ev({ type: 'run.started', diagramId: 'd' }), ev({ type: 'node.started', nodeId: 'a' }), ask()];
const deciding = [...start, ev({ type: 'delegate.started', nodeId: 'a', questionId: 'q-1' })];
const back = [...deciding, ev({ type: 'delegate.returned', nodeId: 'a', questionId: 'q-1', outcome: 'person', reason: 'Es de gusto', evidence: ['gdd.md:3'] })];
const decided = [...deciding, ev({ type: 'agent.answer', nodeId: 'a', questionId: 'q-1', text: 'Seguir igualmente', by: 'delegate', reason: 'Sí está hecho', evidence: ['gdd.md:40'] })];

describe('SPEC-106 · cómo se ve', () => {
  it('[R106.1][R106.2][R106.8] la pregunta dice si se puede delegar, si se está decidiendo y con qué vuelve', () => {
    expect(deriveLive(start).pending[0]!.delegate).toEqual({ state: 'idle', spent: false });
    expect(deriveLive(deciding).pending[0]!.delegate).toEqual({ state: 'deciding', spent: false });
    const view = { state: 'returned', spent: false, outcome: 'person', reason: 'Es de gusto', evidence: ['gdd.md:3'] };
    expect(deriveLive(back).pending[0]!.delegate).toEqual(view);
    expect(transcriptItems(back, 'a').find((i) => i.kind === 'question')).toMatchObject({ delegate: view });
    expect(deriveLive([...start, ev({ type: 'agent.question', nodeId: 'b', questionId: 'q-9', text: '¿Color?' })]).pending[1]!.delegate).toBeUndefined();
  });

  it('[R106.11] conversación, línea de tiempo, Resumen, auditoría y registro dicen que lo decidió un agente', () => {
    expect(deriveLive(decided).pending).toEqual([]);
    const signed = { reason: 'Sí está hecho', evidence: ['gdd.md:40'] };
    expect(transcriptItems(decided, 'a').find((i) => i.kind === 'question')).toMatchObject({ answer: 'Seguir igualmente', decidedBy: signed });
    expect(runTimeline(decided, Date.parse('2026-12-10T11:00:00Z')).steps.find((s) => s.nodeId === 'a')!.decisions[0]).toMatchObject({ delegate: { reason: 'Sí está hecho' } });
    expect(summarizeRun(decided).questions[0]).toMatchObject({ answer: 'Seguir igualmente', delegate: signed });
    expect(auditEntries(decided)[0]).toMatchObject({ answer: 'Seguir igualmente', delegate: signed });
    expect(runStory(decided).at(-1)).toMatchObject({ whoKind: 'step', text: 'Lo decidió un agente: «Seguir igualmente» — Sí está hecho' });
    expect(summarizeEvent(decided.at(-1)!)).toBe('Lo decidió un agente: Seguir igualmente — Sí está hecho (gdd.md:40)');
  });

  it('[R106.2] el canal solo admite una ejecución y una pregunta válidas', () => {
    expect(parseRequest(CHANNELS.delegateRun, { runId: 'r', questionId: 'q-1', cancel: true })).toBeTruthy();
    for (const bad of [{ runId: '../r', questionId: 'q' }, { runId: 'r', questionId: '' }, { runId: 'r', questionId: 'q', cancel: 1 }, { runId: 'r', questionId: 'q', text: 'x' }]) expect(() => parseRequest(CHANNELS.delegateRun, bad)).toThrow();
  });
});
