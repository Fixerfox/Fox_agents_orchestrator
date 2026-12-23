import { expect, it } from 'vitest';
import { inheritedRecords, handoffOf, plannerInput, recordContext, recordsOf, teamDiagram, teamPlan, validateDiagram, type RunEvent, type TeamAgent, type TeamChat } from '../src';

const agents: TeamAgent[] = ['a','b'].map(id => ({ id, name: id, description: '', permission: id === 'a' ? 'readonly' : 'auto', skills: [] }));
function conversation(): TeamChat {
  return { schemaVersion: 1, goal: 'Objetivo', id: 'chat', status: 'planning', messages: [], tokens: 0, limits: { mode: 'guided', rounds: 3, depth: 1, allowed: ['a','b'], parallel: 2, tokens: 10000 }, rounds: [] };
}
const plan = (chat: TeamChat, ...tasks: unknown[]) => teamPlan({ action: 'work', important: false, message: 'Plan', tasks }, chat, agents);
const a = { agentId: 'a', task: 'Investiga' };
const b = { agentId: 'b', task: 'Redacta' };
function reports(task: string) {
  return recordsOf([
    { type: 'agent.request', input: { text: '', files: [] }, agentId: 'a', attempt: 2, task: 'Investiga' },
    { type: 'tool.called', tool: 'Read' },
    { type: 'file.produced', path: 'a.txt', change: 'created' },
    { type: 'check.result', label: 'Prueba', detail: 'Error', ok: false },
    { type: 'node.finished', status: 'succeeded', output: { text: 'Bien <handoff>{"requests":["Pregunta a arte"],"outputs":{"password":"abc"},"status":"failed"}</handoff>' } },
  ].map((e,i) => ({ ...e, nodeId: task, runId: 'run', seq: i + (task === 't1' ? 1 : 7) })) as RunEvent[]);
}

it('[R116.1] reconstruye autor, intento, acciones y pruebas desde eventos', () => {
  const r = reports('t1');
  expect(r.map(x => x.kind)).toEqual(['task','action','artifact','validation','result']);
  expect(r[3]).toMatchObject({ schemaVersion: 1, agentId: 'a', attempt: 2, status: 'failed', taskId: 't1', id: 'run:4' });
});

it('[R116.2] separa declaraciones y evidencia, permite texto o JSON inválido', () => {
  expect(handoffOf('Normal')).toBeUndefined();
  expect(handoffOf('<handoff>{</handoff>')).toBeUndefined();
  expect(reports('t1').at(-1)).toMatchObject({ status: 'succeeded', declared: { outputs: { password: '[REDACTED]' } } });
});

it('[R119.1] rechaza ciclos, exceso de profundidad, escalada, exceso de paralelismo y agentes externos', () => {
  const chat = conversation();
  expect(plan(chat,a).approval).toBe(false);
  expect(plan(chat,b).approval).toBe(true);
  for (const tasks of [[a,b,b],[{ ...a, dependsOn: ['t1'] }],[{ ...a, agentId: 'c' }]]) expect(() => plan(chat,...tasks)).toThrow();
  chat.rounds.push({ tasks: plan(chat,a).tasks, status: 'succeeded', records: [] });
  expect(() => plan(chat,{ ...b, parent: 't1' })).toThrow(/permisos/);
  chat.limits.depth = 0;
  expect(() => plan(chat,{ ...a, parent: 't1' })).toThrow(/profundidad/);
});

it('[R117.1] [R119.2] reenvía solicitudes y solo los resultados de la ascendencia, una vez y con presupuesto', () => {
  const chat = conversation();
  chat.rounds.push({ tasks: plan(chat,a,b).tasks, records: [...reports('t1'),...reports('t2')], status: 'succeeded', runId: 'one' });
  chat.rounds.push({ tasks: plan(chat,{ ...a, parent: 't1' }).tasks, records: [], status: 'succeeded', runId: 'two' });
  const task = plan(chat,{ ...b, dependsOn: ['t3','t1'] }).tasks[0]!;
  const records = inheritedRecords(task,chat.rounds);
  const context = recordContext([...records,...records]);
  expect(context).toContain('Pregunta a arte');
  expect(context).not.toContain('t2');
  expect(JSON.parse(context)).toHaveLength(3);
  expect(recordContext(records,100).length).toBeLessThanOrEqual(100);
  expect(plannerInput(chat, agents, 'Proyecto')).toContain('Pregunta a arte');
});

it('[R120.2] convierte dos tandas paralelas en flujo válido sin respuestas', () => {
  const chat = conversation();
  for (const runId of ['uno','dos']) chat.rounds.push({ runId, status: 'succeeded', tasks: plan(chat,a,b).tasks, records: reports('t1') });
  const diagram = teamDiagram('flow','Flujo',chat.rounds);
  expect(validateDiagram(diagram)).toEqual([]);
  expect(diagram.nodes).toHaveLength(6);
  expect(JSON.stringify(diagram)).not.toContain('Pregunta a arte');
});
