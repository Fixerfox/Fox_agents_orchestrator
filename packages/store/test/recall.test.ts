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

it('[R161.1] [R161.2] [R162.1] [R162.2] [R163.1] [R163.2] conserva evidencia por rama y amplía solo para el criterio aplicable', async () => {
  const { chatRecollections, recallFor } = await import('@orquestador/core');
  const root = await tmp();
  const store = await ProjectStore.create(root, { name: 'Ramas' });
  const fs = await import('node:fs/promises');
  const rounds = ['a', 'b', 'c', 'd'].map((id, i) => {
    const origin = { taskId: id, agentId: id, runId: 'run' + i };
    return { status: 'succeeded', verification: { status: 'met' }, tasks: [{ id, dependsOn: i === 1 ? ['a'] : i === 2 ? ['b'] : [] }],
      records: [
        { ...origin, kind: 'artifact', summary: id + '.txt' },
        { ...origin, kind: 'validation', status: 'passed', summary: 'Validación de totales', data: { checkId: 'sum-check' } },
        { ...origin, kind: 'result', summary: 'Inventario', status: 'succeeded', supervisor: { status: 'reviewed', messages: [], alerts: [] } },
      ] };
  });
  for (const id of 'abcd') await fs.writeFile(root + '/' + id + '.txt', 'original');
  const chat = { goal: 'Informe', id: 'm', status: 'completed', messages: [], rounds } as unknown as import('@orquestador/core').TeamChat;
  await store.recall({ add: chatRecollections(chat) });
  const reopened = await ProjectStore.open(root);
  const items = (await reopened.recall()).items;
  const query = 'Pruebas de validación de totales';
  expect(recallFor(items, query, 'c')).toContain('sum-check');
  expect(recallFor(items, query, 'c')).not.toContain('a.txt');
  expect(recallFor(items, 'Inventario', 'c')).not.toContain('sum-check');
  expect(recallFor(items, 'Pruebas de otro criterio', 'c')).not.toContain('sum-check');
  await fs.writeFile(root + '/a.txt', 'nuevo');
  const changed = (await reopened.recall()).items;
  expect(recallFor(changed, query, 'c')).not.toContain('sum-check');
  expect(recallFor(changed, query, 'd')).toContain('sum-check');
});

it('[R190.1] [R190.2] consolida pruebas por origen y archivo, aísla al titular e invalida fallos', async () => {
  const { recallFor } = await import('@orquestador/core');
  const fs = await import('node:fs/promises');
  const { join } = await import('node:path');
  const root = await tmp();
  const store = await ProjectStore.create(root, { name: 'Memoria de controles' });
  await fs.writeFile(join(root,'motor.ts'),'uno');
  const entry = { kind: 'procedure' as const, agentId: 'dev', text: 'Validar inventario', control: 'inventory',
    source: 'r1', dependencies: ['motor.ts'] };
  await store.recall({ add: [entry,entry,{ ...entry,source:'r2' }] });
  const active = (await store.recall()).items;
  expect(active).toHaveLength(1);
  expect(active[0]?.origins).toEqual(['r1','r2']);
  expect(recallFor(active,'inventario','dev')).toContain('2 ejecuciones');
  expect(recallFor(active,'inventario','arte')).toBe('');
  expect(recallFor(active,'inventario')).toBe('');
  await fs.writeFile(join(root,'motor.ts'),'dos');
  expect(recallFor((await store.recall()).items,'inventario','dev')).toBe('');
  await store.recall({ add:[{ ...entry,source:'r3' }] });
  expect((await store.recall()).items[0]?.origins).toEqual(['r3']);
  await store.recall({ add:[{ ...entry,source:'r4', invalidates:true }] });
  expect((await store.recall()).items).toHaveLength(0);
});
