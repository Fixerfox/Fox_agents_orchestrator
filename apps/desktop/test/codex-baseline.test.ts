import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const { measure, compare } = await import(pathToFileURL(join(__dirname, '../../../scripts/codex-baseline.mjs')).href);

it('[R169.1] mide una consulta explícita y conserva la caché separada', async () => {
  const usage = { inputTokens: 25, cachedTokens: 15, outputTokens: 1 };
  expect(await measure(async () => ({ text: 'OK', ms: 14, usage }))).toEqual({ model: 'codex-default', ms: 14, ...usage });
  await expect(measure(async () => ({ text: 'error' }))).rejects.toThrow();
});

it('[R169.2] la comparación local conserva el gasto íntegro', () => {
  const planner = { inputTokens: 40, outputTokens: 5, cachedTokens: 15 };
  expect(compare({ inputTokens: 25 }, [{ label: 'x', usage: { planner } }]))
    .toEqual([{ label: 'x', ...planner, total: 45, inputAboveReference: 15 }]);
});
