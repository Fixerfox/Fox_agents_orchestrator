import { describe, expect, it } from 'vitest';
import type { Diagram } from '@orquestador/core';
import { computeProblems, tokensText, usageText } from '../src';

const twoSteps = (m1?: string, m2?: string, agent2 = 'dev'): Diagram => ({
  id: 'd',
  name: 'D',
  schemaVersion: 1,
  nodes: [{ id: 'entry', kind: 'entry' }, { id: 'a', kind: 'agent', agentId: 'dev', label: 'Hacer', ...(m1 ? { model: m1 } : {}) }, { id: 'b', kind: 'agent', agentId: agent2, label: 'Repasar', ...(m2 ? { model: m2 } : {}) }, { id: 'output', kind: 'output' }],
  edges: [{ id: 'e1', from: 'entry', to: 'a' }, { id: 'e2', from: 'a', to: 'b' }, { id: 'e3', from: 'b', to: 'output' }],
});

describe('SPEC-109 · el editor avisa de un cambio de modelo', () => {
  it('[R109.19] dos pasos seguidos del mismo agente con modelos distintos: aviso que no impide ejecutar', () => {
    const p = computeProblems(twoSteps('claude-opus-5-5', 'claude-sonnet-5-5'), []);
    expect(p.all.map((x) => [x.code, x.severity, x.nodeId])).toEqual([['model-switch', 'warning', 'b']]);
    expect(p.all[0]!.message).toContain('no comparten la caché');
    expect(p.runnable).toBe(true);
    expect(computeProblems(twoSteps('claude-opus-5-5'), []).all.map((x) => x.code)).toEqual(['model-switch']);
  });

  it('[R109.19] el mismo modelo, o agentes distintos, no avisan', () => {
    expect(computeProblems(twoSteps('claude-opus-5-5', 'claude-opus-5-5'), []).all).toEqual([]);
    expect(computeProblems(twoSteps(), []).all).toEqual([]);
    expect(computeProblems(twoSteps('claude-opus-5-5', 'claude-sonnet-5-5', 'qa'), []).all).toEqual([]);
  });
});

describe('SPEC-109 · lo escrito en caché se ve', () => {
  it('[R109.1] el texto del uso dice cuánto se escribió en caché', () => {
    expect(usageText({ inputTokens: 12_000, outputTokens: 500, cachedTokens: 8_000, cacheWriteTokens: 3_000 })).toContain('escritos en caché');
    expect(tokensText(4_500, 8_000, 3_000)).toContain('3');
    expect(usageText({ inputTokens: 12_000, outputTokens: 500, cachedTokens: 8_000 })).not.toContain('escritos en caché');
  });
});
