import { expect, it } from 'vitest';
import { recordContext, recordsOf, type RunEvent, type WorkRecord } from '../src';

function delivery(taskId: string): WorkRecord {
  return {
    schemaVersion: 1, id: 'run:' + taskId, runId: 'run', seq: 1, path: [], taskId, agentId: 'dev', attempt: 2,
    kind: 'result', status: 'succeeded', summary: 'Informe'.repeat(200),
    declared: {
      outputs: { long: 'X'.repeat(9000), score: 90, flags: [true, false] },
      requests: ['Revisar el total'], constraints: ['No redondear'],
    },
    supervisor: {
      status: 'reviewed', messages: [{ seq: 3, text: 'Comprobar', decisions: ['Repetir'] }],
      alerts: [{ seq: 4, level: 'high', confirmed: true, rule: 'ai-review', detail: 'Riesgo', evidence: ['prueba'] }],
    },
  };
}

it('[R127.4] reparte el presupuesto entre predecesores y conserva salidas breves íntegras, avisos y peticiones', () => {
  const first = delivery('t1');
  const last = delivery('t2');
  last.declared!['outputs'] = { title: 'ángulo "A"\n', mandatory: false, number: 0, text: 'Y'.repeat(7000) };
  const records = [first, first, last];
  const text = recordContext(records, 1500);
  expect(text.length).toBeLessThanOrEqual(1500);
  const result = JSON.parse(text);
  expect(result).toHaveLength(2);
  expect(result[0].declared.outputs).toEqual({ score: 90, flags: [true, false] });
  expect(result[1].declared.outputs).toEqual({ title: 'ángulo "A"\n', mandatory: false, number: 0 });
  for (const [i, taskId] of ['t1', 't2'].entries()) {
    expect(result[i]).toMatchObject({
      truncated: true, taskId, agentId: 'dev',
      supervisor: { status: 'reviewed', alerts: [{ level: 'high', confirmed: true, detail: 'Riesgo' }] },
      declared: { requests: ['Revisar el total'], constraints: ['No redondear'] },
    });
  }
  expect(first.declared!['outputs']).toHaveProperty('long');
});

it('[R127.4] una entrega breve se conserva completa y los eventos auxiliares no desplazan resultados', () => {
  const short = { ...delivery('t1'), summary: 'Valor 86', declared: { outputs: { score: 86 } } };
  const long = delivery('t2');
  const recent = Array.from({ length: 20 }, (_, i) => ({ ...long, kind: 'artifact' as const, id: 'run:file' + i }));
  const records = [short, long, ...recent];
  const text = recordContext(records, 1600);
  const data = JSON.parse(text);
  expect(data[0]).toEqual(short);
  expect(data[1]).toMatchObject({ taskId: 't2', truncated: true, declared: { outputs: { score: 90 } } });
  for (const max of [2, 34, 96, 201, 309, 615, 1703, 8129]) {
    const compact = recordContext(records, max);
    expect(compact.length).toBeLessThanOrEqual(max);
    expect(Array.isArray(JSON.parse(compact))).toBe(true);
  }
  const complete = JSON.stringify([short, long]);
  expect(recordContext([short, long], complete.length)).toBe(complete);
});

it('[R127.4] la revisión auxiliar no cambia el autor ni el intento de la entrega ni borra sus avisos', () => {
  const events = [
    { type: 'agent.request', input: { text: '', files: [] }, agentId: 'dev', attempt: 2 },
    { type: 'supervisor.alert', severity: 'warning', rule: 'ai-review', detail: 'Aviso previo' },
    { type: 'agent.request', kind: 'verify', input: { text: '', files: [] }, agentId: 'verifier', attempt: 1 },
    { type: 'tool.called', tool: 'Read' },
    { type: 'verify.result', met: true, findings: [] },
    { type: 'node.finished', status: 'succeeded', output: { text: 'OK' } },
    { type: 'supervisor.note', reviewed: true, text: 'Nota posterior' },
  ].map((e, i) => ({ ...e, runId: 'r', nodeId: 'n', seq: i + 1 })) as RunEvent[];
  const records = recordsOf(events);
  expect(records.find(r => r.kind === 'action')).toMatchObject({ agentId: 'verifier', attempt: 1 });
  expect(records.find(r => r.kind === 'validation')).toMatchObject({ agentId: 'verifier', attempt: 1 });
  expect(records.find(r => r.kind === 'result')).toMatchObject({
    agentId: 'dev', attempt: 2, summary: 'OK',
    supervisor: { status: 'reviewed', alerts: [{ detail: 'Aviso previo' }], messages: [{ text: 'Nota posterior' }] },
  });
});
