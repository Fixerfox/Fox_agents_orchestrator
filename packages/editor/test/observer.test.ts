import { describe, expect, it } from 'vitest';
import type { RunEvent } from '@orquestador/core';
import { CHANNELS, deriveLive, observerView, parseRequest, transcriptItems } from '../src';

let seq = 0;
const ev = (type: string, body: Record<string, unknown> = {}) => ({ runId: 'r', seq: ++seq, ts: '2026-12-10T10:00:00.000Z', type, ...body }) as unknown as RunEvent;
const finding = (id: string, severity: string, action = 'added') => ev('observer.finding', { action, id, title: `Título ${id}`, kind: 'app', severity, confirmed: true });

describe('SPEC-105 · la vista del Observador', () => {
  it('[R105.2] sin Observador no hay vista; con él, existe desde el principio', () => {
    expect(observerView([ev('run.started')])).toBeUndefined();
    expect(observerView([ev('observer.usage', { consults: 0, max: 20, inputTokens: 0, outputTokens: 0 })])).toMatchObject({ count: 0, consults: 0, max: 20 });
  });

  it('[R105.16][R105.18] cuenta los hallazgos que hay y se queda con el último grave', () => {
    const v = observerView([finding('H1', 'low'), finding('H2', 'high'), finding('H1', 'low', 'retired'), finding('H2', 'high', 'updated')])!;
    expect(v).toMatchObject({ count: 1, grave: { id: 'H2', title: 'Título H2' } });
    expect(observerView([finding('H2', 'high'), finding('H2', 'high', 'retired')])).not.toHaveProperty('grave');
  });

  it('[R105.20] suma su gasto y dice lo último que no se pudo mirar', () => {
    const usage = (consults: number) => ev('observer.usage', { consults, max: 3, inputTokens: 10, outputTokens: 2, cachedTokens: 5 });
    expect(observerView([usage(1), usage(2), ev('observer.skipped', { reason: 'limit' })])).toMatchObject({ consults: 2, usage: { inputTokens: 20, outputTokens: 4, cachedTokens: 10 }, skipped: { reason: 'limit' } });
    expect(observerView([ev('observer.skipped', { reason: 'failed', detail: 'x' }), usage(2)])).not.toHaveProperty('skipped');
  });

  it('[R105.11] la opinión acompaña a la pregunta abierta, en la lista y en el paso', () => {
    const events = [ev('run.started', { diagramId: 'd' }), ev('node.started', { nodeId: 'a' }), ev('agent.question', { nodeId: 'a', questionId: 'q', text: '¿?', options: ['Sí'] }), ev('observer.advice', { nodeId: 'a', questionId: 'q', option: 'Sí', reason: 'Está', evidence: [] })];
    expect(deriveLive(events).pending[0]!.advice).toEqual({ option: 'Sí', reason: 'Está', evidence: [] });
    expect(transcriptItems(events, 'a').find((i) => i.kind === 'question')).toMatchObject({ advice: { option: 'Sí' } });
    const answered = [...events, ev('agent.answer', { nodeId: 'a', questionId: 'q', text: 'Sí' })];
    expect(transcriptItems(answered, 'a').find((i) => i.kind === 'question')).not.toHaveProperty('advice');
  });
});

describe('SPEC-105 · contrato', () => {
  it('[R105.14][R105.17] valida lo que manda la interfaz', () => {
    expect(() => parseRequest(CHANNELS.decideObservation, { runId: 'r', id: 'H1', state: 'fixed', note: 'ya' })).not.toThrow();
    for (const bad of [{ runId: '../x', id: 'H1' }, { runId: 'r', id: 'H1', state: 'otro' }, { runId: 'r', id: 'H1', extra: 1 }, { runId: 'r', id: 'H1', note: 'x'.repeat(2001) }]) expect(() => parseRequest(CHANNELS.decideObservation, bad)).toThrow();
    expect(() => parseRequest(CHANNELS.exportObservations, { runId: 'r', how: 'copy' })).not.toThrow();
    expect(() => parseRequest(CHANNELS.exportObservations, { runId: 'r', how: 'D:/otro.md' })).toThrow();
    expect(() => parseRequest(CHANNELS.runObservations, '../x')).toThrow();
  });

  it('[R105.2] «Ejecutar» puede quitar el Observador', () => {
    expect(() => parseRequest(CHANNELS.startRun, { diagramId: 'd', order: 'x', observe: false })).not.toThrow();
    expect(() => parseRequest(CHANNELS.startRun, { diagramId: 'd', order: 'x', observe: 'no' })).toThrow();
  });
});
