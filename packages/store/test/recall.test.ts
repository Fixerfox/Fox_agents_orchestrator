import { expect, it } from 'vitest';
import { ProjectStore } from '../src';
import { cleanupTmp, tmp } from './helpers';

cleanupTmp();
it('[R131.3] persiste por proyecto, serializa y limita los recuerdos, permite olvidar y pausar', async () => {
  const root = await tmp();
  const a = await ProjectStore.create(root, { name: 'uno' });
  const b = await ProjectStore.create(await tmp(), { name: 'dos' });
  const item = (n: number) => ({ kind: 'decision' as const, text: 'Estilo ' + n, source: 'r' });
  await Promise.all([1, 2, 1].map(n => a.recall({ add: [item(n)] })));
  const reopened = await ProjectStore.open(root);
  expect((await reopened.recall()).items).toHaveLength(2);
  expect((await b.recall()).items).toHaveLength(0);
  await a.recall({ enabled: false });
  expect((await a.recall({ add: [item(3)] })).items).toHaveLength(2);
  await a.recall({ enabled: true });
  const index = await a.recall({ add: Array.from({ length: 305 }, (_, i) => item(i)) });
  expect(index.items).toHaveLength(300);
  expect((await a.recall({ forget: index.items[0]!.id })).items).toHaveLength(299);
  expect((await a.recall({ clear: true })).items).toEqual([]);
});
