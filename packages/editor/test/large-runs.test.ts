import { describe, expect, it } from 'vitest';
import type { Diagram, RunEvent } from '@orquestador/core';
import { cachedHint, computeProblems, historyRows, newTokens, runFiles, stepFacts, stepOverview, usageText, type RunSummary } from '../src';

const at = { runId: 'r', ts: '2026-12-10T10:00:00.000Z' };
const events = [
  { ...at, seq: 1, type: 'node.started', nodeId: 'a', input: { text: '', files: [] } },
  { ...at, seq: 2, type: 'file.produced', nodeId: 'a', path: 'duda.md', change: 'modified', via: 'command', uncertain: true },
  { ...at, seq: 3, type: 'file.produced', nodeId: 'a', path: 'claro.md', change: 'created' },
  { ...at, seq: 4, type: 'agent.usage', nodeId: 'a', inputTokens: 58_000_000, outputTokens: 2_000_000, cachedTokens: 53_000_000, costUsd: 1 },
  { ...at, seq: 5, type: 'file.produced', nodeId: 'b', path: 'duda2.md', change: 'modified', via: 'command', uncertain: true },
  { ...at, seq: 6, type: 'file.produced', nodeId: 'c', path: 'duda2.md', change: 'modified' },
] as unknown as RunEvent[];

describe('SPEC-107 · tokens', () => {
  it('[R107.15] primero lo nuevo y aparte lo releído de la caché', () => {
    expect(usageText({ inputTokens: 58_781_153, outputTokens: 2_005_357, cachedTokens: 53_698_360 })).toBe('7,1 M tokens · 53,7 M releídos de caché');
    expect(newTokens({ inputTokens: 10, outputTokens: 5 })).toBe(15);
  });

  it('[R107.16][R107.17] el paso, la pregunta y el historial usan la misma cuenta; sin el dato, como antes', () => {
    expect(stepOverview(events, 'a')).toMatchObject({ tokens: 7_000_000, cachedTokens: 53_000_000 });
    expect(stepFacts(events, 'a')).toMatchObject({ tokens: 7_000_000, cachedTokens: 53_000_000 });
    const run = (usage: RunSummary['usage']) => ({ runId: 'x', diagramId: 'd', status: 'succeeded', startedAt: at.ts, usage }) as RunSummary;
    const [row] = historyRows([run({ inputTokens: 100, outputTokens: 10, costUsd: 0, cachedTokens: 90 })], {}, 0);
    expect(row).toMatchObject({ tokens: 20, cachedTokens: 90 });
    expect(historyRows([run({ inputTokens: 100, outputTokens: 10, costUsd: 0 })], {}, 0)[0]).toMatchObject({ tokens: 110, cachedTokens: 0 });
    expect(cachedHint(90)).toBe('Además, 90 releídos de la caché');
    expect(cachedHint(0)).toBeUndefined();
  });
});

describe('SPEC-107 · archivos y veredictos', () => {
  it('[R107.6] un archivo queda «sin confirmar» solo si ningún paso lo cambió seguro', () => {
    expect(Object.fromEntries(runFiles(events).map((f) => [f.path, f.uncertain]))).toEqual({ 'duda.md': true, 'claro.md': false, 'duda2.md': false });
  });

  it('[R107.18] avisa si una tarea pide un veredicto y ninguna conexión lo usa, sin impedir ejecutar', () => {
    const d = (next: 'output' | 'review', task: string): Diagram => ({
      id: 'd',
      name: 'D',
      schemaVersion: 1,
      nodes: [{ id: 'entry', kind: 'entry' }, { id: 'qa', kind: 'agent', agentId: 'qa', label: 'QA', task }, ...(next === 'review' ? [{ id: 'rev', kind: 'review' as const, review: { maxRounds: 2, mode: 'verdict' as const } }] : []), { id: 'output', kind: 'output' }],
      edges: [{ id: 'e1', from: 'entry', to: 'qa' }, { id: 'e2', from: 'qa', to: next === 'review' ? 'rev' : 'output' }, ...(next === 'review' ? [{ id: 'e3', from: 'rev', to: 'output', port: 'approved' as const }] : [])],
    });
    const task = 'Audita y termina con «VEREDICTO: APRUEBA» o «VEREDICTO: RECHAZA».';
    const p = computeProblems(d('output', task), []);
    expect(p.all.map((x) => [x.code, x.severity, x.nodeId])).toEqual([['verdict-unread', 'warning', 'qa']]);
    expect(p.runnable).toBe(true);
    expect(computeProblems(d('review', task), []).all.map((x) => x.code)).not.toContain('verdict-unread');
    expect(computeProblems(d('output', 'Escribe la ruta: src/a.ts'), []).all).toEqual([]);
  });
});
