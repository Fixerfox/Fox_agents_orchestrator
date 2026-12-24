import { expect, it } from 'vitest';
import { chatRecollections, recallFor, runRecollections, type Recollection, type RunEvent, type TeamChat } from '../src';

it('[R131.1] toma preferencias y decisiones del encargo actual y separa el cierre de la conversación', () => {
  const goal = 'Prefiero los tonos cálidos. Usaremos atlas de texturas. Solo esta vez usa rojo.';
  const chat = { status: 'completed', goal, id: 'chat-1', messages: [
    { by: 'user', text: 'Prefiero lo antiguo' }, { by: 'user', text: goal }, { by: 'planner', text: 'Atlas de cobre publicado' },
  ], rounds: [{ status: 'succeeded', records: [], verification: { status: 'met' } }] } as unknown as TeamChat;
  const items = chatRecollections(chat);
  expect(items.map(i => i.kind)).toEqual(['preference', 'decision', 'conversation']);
  expect(recallFor(items, 'Atlas')).toContain('publicado');
  expect(recallFor(items, 'Atlas', 'a')).not.toContain('publicado');
  expect(chatRecollections({ ...chat, messages: [...chat.messages, { by: 'user', text: 'No lo memorices' }] })).toEqual([]);
  expect(chatRecollections({ ...chat, status: 'cancelled' })).toEqual([]);
  expect(chatRecollections({ ...chat, contexts: [['a', 'privado']] })).toEqual([]);
  chat.rounds[0]!.verification!.status = 'unmet';
  expect(chatRecollections(chat)).toEqual([]);
});

it('[R131.2] solo conserva evidencias revisadas y vincula la solución, el recurso y el paso', () => {
  const events = [
    { type: 'agent.request', agentId: 'arte', attempt: 1, task: 'Pintar', input: { files: [] } },
    { type: 'file.produced', path: 'arte/atlas.png' },
    { type: 'file.produced', path: 'secreto.txt', uncertain: true },
    ...[false, true].map(ok => ({ type: 'check.result', checkId: 'pixel', label: 'Textura cuadrada', detail: '', ok })),
    { type: 'supervisor.note', reviewed: true, text: 'correcto' },
    { type: 'node.finished', status: 'succeeded', output: { text: '<handoff>{"summary":"Reescalado del atlas","decisions":["Paleta cálida","token=privado"],"outputs":{"lote":"INTERNAL"}}</handoff>' } },
    { type: 'supervisor.verified', met: true }, { type: 'run.finished', status: 'succeeded' },
  ].map((e, seq) => ({ ...e, runId: 'r', nodeId: 't', seq })) as unknown as RunEvent[];
  const items = runRecollections(events);
  expect(items).toContainEqual(expect.objectContaining({ file: 'arte/atlas.png', agentId: 'arte', taskId: 't', source: 'r' }));
  expect(items.map(i => i.kind)).toEqual(['result', 'decision', 'resource', 'solution']);
  expect(JSON.stringify(items)).not.toMatch(/INTERNAL|secreto|privado/);
  expect(runRecollections(events.slice(0, -1))).toEqual([]);
  expect(runRecollections(events.filter(e => e.type !== 'supervisor.verified'))).toEqual([]);
});

it('[R131.4] relevancia sin acentos, aislamiento entre agentes y límites de contexto', () => {
  const items: Recollection[] = Array.from({ length: 10 }, (_, n) => ({
    kind: 'result', text: 'Iluminación ' + n + 'x'.repeat(310), source: 'r', agentId: 'arte',
  }));
  expect(recallFor(items, 'iluminacion', 'arte')).toContain('Iluminación 0');
  expect(recallFor(items, 'iluminacion', 'arte').length).toBeLessThanOrEqual(1800);
  expect(recallFor(items, 'iluminacion', 'arte', 100)).toBe('');
  expect(recallFor(items, 'iluminacion', 'otro')).toBe('');
  expect(recallFor(items, 'iluminacion')).toBe('');
  expect(recallFor(items, 'música', 'arte')).toBe('');
});

it('[R142.2] duplicados y recuerdos demasiado largos no desplazan información útil', () => {
  const item: Recollection = { source: 's', kind: 'decision', text: 'Inventario ' + 'x'.repeat(400) };
  const brief = { ...item, text: 'Inventario de repuestos' };
  const context = recallFor([...Array(7).fill(item), brief, brief], 'Inventario', undefined, 280);
  expect(context.split(brief.text)).toHaveLength(2);
});

it('[R144.1] [R144.2] [R143.2] prioriza lo literal y recupera equivalencias vigentes del ámbito', () => {
  const items: Recollection[] = ['Bug viejo', 'Bug privado', 'Bug nuevo', 'Fallo local'].map(text => ({ kind: 'result', text, source: 'r' }));
  items[0]!.supersededBy = 'v2';
  items[1]!.agentId = 'otro';
  const context = recallFor(items, 'Fallo');
  expect(context).toContain('Bug nuevo');
  expect(context.indexOf('Fallo local')).toBeLessThan(context.indexOf('Bug nuevo'));
  expect(context).not.toMatch(/viejo|privado/);
  expect(recallFor(items, 'avería', undefined, 10)).toBe('');
});

it('[R144.2] enlaza la decisión de la misma tarea sin cruzar ejecuciones ni agentes', () => {
  const origin = { taskId: 't1', agentId: 'a', source: 'run' };
  const decision = { ...origin, kind: 'decision' as const, text: 'Elegimos cobre' };
  const context = recallFor([{ ...origin, kind: 'resource', file: 'motor.obj', text: 'Pieza' },
    decision, { ...decision, source: 'otro', text: 'Plata' }, { ...decision, agentId: 'b', text: 'Zinc' }], 'motor', 'a');
  expect(context).toContain('Elegimos cobre');
  expect(context).not.toMatch(/Plata|Zinc/);
});
