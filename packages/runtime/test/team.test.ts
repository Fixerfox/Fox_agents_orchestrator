import { expect, it, vi } from 'vitest';
import type { RunEvent } from '@orquestador/core';
import { TeamSession } from '../src';

it('[R118.1] el coordinador aclara el objetivo y delega según los resultados observados', async () => {
  const inputs: string[] = [];
  const plans = [
    { action: 'ask', message: '¿Plataforma?' },
    { action: 'work', message: 'Analizar', tasks: [{ agentId: 'dev', task: 'Investiga' }] },
    { action: 'work', message: 'Verificar', tasks: [{ agentId: 'dev', task: 'Verifica', parent: 't1' }] },
    { action: 'finish', message: 'Hecho' },
  ];
  const startTeam = vi.fn(async () => 'run' + inputs.length);
  const session = new TeamSession({
    async agents() { return [{ id: 'dev', name: 'Dev', description: '', permission: 'readonly', skills: [] }]; },
    context: async () => 'Juego', save: async () => undefined,
    async decide(input) { inputs.push(input); return { proposal: plans.shift(), tokens: 10 }; },
    runs: {
      startTeam, pause: vi.fn(), resume: vi.fn(), cancel: vi.fn(), pending: () => [], answer: () => true,
      settled: async () => undefined,
      subscribe: async runId => ({ unsubscribe: () => undefined, backlog: [
        { type: 'agent.request', input: { text: '', files: [] }, nodeId: 't1', agentId: 'dev', task: 'Investiga', attempt: 1, runId, seq: 1 },
        { type: 'node.finished', status: 'succeeded', nodeId: 't1', output: { text: 'Hallazgo' }, runId, seq: 2 },
        { type: 'run.finished', status: 'succeeded', runId, seq: 3 },
      ] as RunEvent[] }),
    },
  }, 'chat','Objetivo',{ mode: 'auto', allowed: ['dev'], parallel: 1, depth: 1, rounds: 2, tokens: 200 });
  session.start();
  await vi.waitFor(() => expect(session.chat.status).toBe('question'));
  session.control('reply', 'Windows');
  await vi.waitFor(() => expect(session.chat.status).toBe('completed'));
  expect(inputs[1]).toContain('Windows');
  expect(inputs[2]).toContain('Hallazgo');
  expect(startTeam).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(startTeam.mock.calls[1])).toContain('Hallazgo');
  expect(session.chat.tokens).toBe(40);
});
