
import { expect, it } from 'vitest';
import { estimateUsage } from '../src/shell/ChatUsage';

it('[R164.1] [R164.2] estima por categorías y exige precios completos', () => {
  expect(estimateUsage([1e6, 2e6, 1e6], ['2', '0,5', '4'])).toBe(7);
  expect(estimateUsage([1, 2, 3], ['', '1', '1'])).toBeUndefined();
  expect(estimateUsage([-1, 2, 3], ['2', '1', '1'])).toBeUndefined();
});
