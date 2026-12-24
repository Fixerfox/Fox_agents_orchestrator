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

it('[R143.1] [R143.2] conserva procedencia y no resucita versiones tras olvidar', async () => {
  const root = await tmp();
  const store = await ProjectStore.create(root, { name: 'Memoria' });
  const pref = (value: string) => ({ kind: 'preference' as const, source: value,
    text: 'Prefiero el prefijo de expedición ' + value + ' para este proyecto.' });
  await store.recall({ add: [pref('PX1'), { ...pref('PX2'), agentId: 'arte' }, pref('NX3')] });
  const reopened = await ProjectStore.open(root);
  const [current, privateItem, old] = (await reopened.recall()).items;
  expect(current).toMatchObject({ version: 2, source: 'NX3' });
  expect(privateItem?.supersededBy).toBeUndefined();
  expect(old).toMatchObject({ version: 1, supersededBy: current?.id, replacementReason: expect.any(String) });
  await reopened.recall({ forget: current!.id });
  expect((await reopened.recall()).items.at(-1)?.supersededBy).toBe(current?.id);
});

it('[R143.1] el último valor prevalece incluso al revertir en el mismo lote', async () => {
  const store = await ProjectStore.create(await tmp(), { name: 'Cambios' });
  const decision = (value: string) => ({ kind: 'decision' as const, source: 's', text: 'Formato: ' + value });
  const index = await store.recall({ add: ['A', 'B', 'A', 'A'].map(decision) });
  expect(index.items.map(i => i.version)).toEqual([3, 2, 1]);
  expect(index.items[0]?.text).toBe('Formato: A');
});

it('[R153.1] [R153.2] invalida resultados vinculados tras reemplazo o borrado y rechaza escapes', async () => {
  const root = await tmp();
  const store = await ProjectStore.create(root, { name: 'Recursos' });
  const fs = await import('node:fs/promises');
  const file = root + '/informe.txt';
  await fs.writeFile(file, 'uno');
  await store.recall({ add: [
    { kind: 'resource', source: 's', file: 'informe.txt', text: 'Recurso' },
    { kind: 'conversation', source: 's', dependencies: ['informe.txt'], text: 'Entregado', facts: { pending: ['Inspección'] } },
    { kind: 'resource', source: 's', file: '../externo', text: 'Fuera' },
  ] });
  const reopened = await ProjectStore.open(root);
  const read = async () => (await reopened.recall()).items.map(i => !!i.stale);
  expect(await read()).toEqual([true, false, false]);
  await fs.writeFile(file, 'dos');
  expect(await read()).toEqual([true, true, true]);
  await fs.unlink(file);
  expect(await read()).toEqual([true, true, true]);
});
