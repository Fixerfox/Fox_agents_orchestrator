
import { expect, it } from 'vitest';
import { estimateUsage } from '../src/shell/ChatUsage';

it('[R164.1] [R164.2] estima por categorías y exige precios completos', () => {
  expect(estimateUsage([1e6, 2e6, 1e6], ['2', '0,5', '4'])).toBe(7);
  expect(estimateUsage([1, 2, 3], ['', '1', '1'])).toBeUndefined();
  expect(estimateUsage([-1, 2, 3], ['2', '1', '1'])).toBeUndefined();
});

it('[R164.1] [R164.2] no duplica reintentos ni cuenta supervisión como ejecución del agente', async () => {
  const { taskMetrics } = await import('../src/shell/ChatUsage');
  const records = [
    { taskId: 't', kind: 'result', status: 'succeeded' },
    { taskId: 't', kind: 'usage', attempt: 2, data: { input: 10, output: 2, cache: 7 } },
    { taskId: 't', kind: 'usage', attempt: 2, data: { input: 12, output: 3, source: 'supervisor' } },
  ];
  const rounds = [{ tasks: [{ id: 't', retryOf: 'x' }], records, status: 'succeeded', verification: { status: 'met' } }];
  expect(taskMetrics(rounds as unknown as import('@orquestador/core').TeamChat['rounds'])).toEqual({ verified: 1, retries: 12 });
});
