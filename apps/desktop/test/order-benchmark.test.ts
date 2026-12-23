import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const script = pathToFileURL(join(__dirname, '../../../scripts/studio-order.mjs')).href;
const { checkOrder, referenceOrder } = await import(script) as {
  referenceOrder(): Record<string, Record<string, number>>;
  checkOrder(chat: unknown): unknown;
};

it('[R129.6] la referencia independiente rechaza redondeo incorrecto, revisión ausente, dependencias incompletas y resumen falso', () => {
  const expected = referenceOrder();
  expect(expected).toMatchObject({
    almacen: { units: 49, pending: 4 },
    calculo: { gross: 67375, discount: 4300, tax: 13246, total: 77216 },
    auditoria: { total: 77216, balance: 64716 },
  });
  const records = (names: string[]) => names.map(taskId => ({
    taskId, kind: 'result', supervisor: { status: 'reviewed', alerts: [] },
    declared: { outputs: { ...expected[taskId] } },
  }));
  const round = (names: string[], inputs: string[]) => ({
    tasks: names.map(id => ({ id, agentId: id, received: JSON.stringify(records(inputs)) })),
    status: 'succeeded', verification: { status: 'met' }, records: records(names),
  });
  const chat = {
    messages: [{ text: '77216 y 64716' }], status: 'completed', rounds: [
      round(['almacen', 'tarifas'], []), round(['calculo'], ['almacen', 'tarifas']),
      round(['auditoria'], ['almacen', 'tarifas', 'calculo']),
    ],
  };
  expect(checkOrder(chat)).toEqual(expected);
  const bad = structuredClone(chat);
  bad.rounds[1]!.records[0]!.declared.outputs['tax'] = 13245;
  expect(() => checkOrder(bad)).toThrow(/tax/);
  const missing = structuredClone(chat);
  missing.rounds[2]!.verification.status = 'unverified';
  expect(() => checkOrder(missing)).toThrow();
  const incomplete = structuredClone(chat);
  incomplete.rounds[2]!.tasks[0]!.received = '[]';
  expect(() => checkOrder(incomplete)).toThrow(/entrega/);
  expect(() => checkOrder({ ...chat, messages: [{ text: '77216 y 64715' }] })).toThrow(/64716/);
});
