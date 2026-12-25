import { expect, it } from 'vitest';
// @ts-expect-error Scripts de validación externos al motor TypeScript.
import { casesFor, schedule, telemetry } from '../../../scripts/transfer-cases.mjs';

it('[R206.1] solo selecciona los dos dominios del banco independiente', () => {
  expect(() => casesFor('web')).toThrow();
  expect(casesFor('schedule')).toHaveLength(304);
  expect(casesFor('telemetry')).toHaveLength(504);
});

it('[R206.2] distingue empates, ciclos y la dependencia más rentable', () => {
  const cases = casesFor('schedule');
  expect(cases[1].jobs[0].id).toBe('B');
  expect(schedule(cases[1])).toEqual({ score: 1, end: 1, starts: { A: 0 } });
  expect(schedule(cases[2])).toEqual({ score: 0, end: 0, starts: {} });
  expect(schedule(cases[3])).toEqual({ score: 11, end: 3, starts: { B: 0, C: 1 } });
});

it('[R206.2] respeta cortes, umbrales, cambios de sensor y borrados', () => {
  const cases = casesFor('telemetry');
  const snapshot = structuredClone(cases[1]);
  expect(telemetry(cases[1])).toEqual([
    { device: 'A', start: 0, end: 15, peak: 80 },
    { device: 'A', start: 26, end: null, peak: 99 },
  ]);
  expect(cases[1]).toEqual(snapshot);
  expect(telemetry(cases[2])).toEqual([]);
  expect(telemetry(cases[3])).toEqual([]);
});
