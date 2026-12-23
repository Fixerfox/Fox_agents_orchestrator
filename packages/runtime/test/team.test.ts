import { expect, it, vi } from 'vitest';
import type { RunEvent } from '@orquestador/core';
import { TeamSession } from '../src';

it('[R122.3] [R118.1] el coordinador aclara el objetivo y delega según los resultados observados', async () => {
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
        { type: 'tool.called', tool: 'Render', input: {}, nodeId: 't1', runId, seq: 12 },
        { type: 'tool.media', tool: 'Render', mime: 'image/png', size: 123, mediaId: 'test-media', nodeId: 't1', runId, seq: 13 },
        { type: 'node.finished', status: 'succeeded', nodeId: 't1', output: { text: 'Hallazgo' }, runId, seq: 2 },
        { type: 'supervisor.note', nodeId: 't1', text: 'Revisar la escala', reviewed: true, files: [], runId, seq: 3 },
        { type: 'supervisor.verified', met: true, detail: '', forPerson: 'Validar color', runId, seq: 4 },
        { type: 'run.finished', status: 'succeeded', runId, seq: 5 },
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
  expect(inputs[2]).toContain('Revisar la escala');
  expect(inputs[2]).toContain('Validar color');
  expect(JSON.stringify(startTeam.mock.calls[0])).toContain('Evalúa solo las tareas de esta tanda');
  expect(JSON.stringify(startTeam.mock.calls[1])).toContain('Revisar la escala');
  expect(session.chat.rounds[0]?.activity?.['t1']?.recent).toContain('Herramienta · Render');
  expect(session.chat.rounds[0]?.media).toHaveLength(1);
  expect(inputs[2]).not.toContain('test-media');
  expect(session.chat.tokens).toBe(40);
});
