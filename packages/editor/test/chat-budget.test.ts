import { expect, it } from 'vitest';
import { CHANNELS, parseRequest } from '../src';

it('[R135.2] el tope es opcional, se conservan los límites anteriores y se rechazan cifras inválidas', () => {
  const request = (extra: object) => parseRequest(CHANNELS.studio, { action: 'start', goal: 'Consulta',
    limits: { mode: 'auto', parallel: 1, rounds: 2, depth: 1, ...extra } });
  expect(request({})).not.toHaveProperty('limits.tokens');
  expect(request({ tokens: 200000 })).toHaveProperty('limits.tokens', 200000);
  for (const tokens of [null, 0, '500', -1, 200.2, 5000001]) expect(() => request({ tokens })).toThrow();
});
