import { expect, it } from 'vitest';
import { chatRecollections, recallFor, runRecollections, type Recollection, type RunEvent, type TeamChat } from '../src';

it('[R228.3] acredita únicamente las líneas vigentes incluidas en la consulta dentro del presupuesto', () => {
  const active = { source: 'hilo', kind: 'preference' as const, text: 'Prefiero el formato PDF', id: 'm1' };
  const rows = [active, { ...active, id: 'm2' }, { ...active, id: 'm3', stale: true, text: 'Formato ZIP' },
    { ...active, id: 'm4', supersededBy: 'm1', text: 'Formato JPG' }, { ...active, id: 'm5', agentId: 'privado' }];
  const ids: string[] = [];
  expect(recallFor(rows, 'Formato', undefined, 60, i => ids.push(i.id))).toBe('');
  expect(ids).toEqual([]);
  const text = recallFor(rows, 'Formato', undefined, 1800, i => ids.push(i.id));
  expect(text).toContain(active.text);
  expect(text).toBe(recallFor(rows, 'Formato'));
  expect(ids).toEqual(['m1']);
});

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

it('[R149.1] [R149.2] [R150.1] [R150.2] conserva reservas después del corte y no publica notas privadas', () => {
  const chat = { goal: 'Informe', id: 'hist', status: 'completed', messages: [
    { by: 'user', text: 'Informe' }, { by: 'planner', text: 'Informe ' + 'texto '.repeat(80) + '. Riesgo de pérdida. Falta probar en móvil. Resultado final 1234.' },
  ], rounds: [{ status: 'succeeded', verification: { status: 'met', forPerson: 'Validar contraste' }, records: [
    { kind: 'result', runId: 'r', taskId: 't', agentId: 'arte', summary: 'Informe privado', status: 'succeeded',
      declared: { decisions: ['Estilo claro'], issues: ['Baja nitidez'] },
      supervisor: { status: 'reviewed', alerts: [], messages: [{ text: 'Dictamen privado. Sin verificar: rasterizado' }] } },
  ] }] } as unknown as TeamChat;
  const items = chatRecollections(chat);
  const context = recallFor(items, 'Informe supervisor');
  expect(context).toContain('Validar contraste');
  expect(context).toContain('probar en móvil');
  expect(context).toContain('Riesgo de pérdida');
  expect(context).toContain('1234');
  expect(context).not.toContain('privado');
  expect(recallFor(items, 'Informe supervisor', 'arte')).toContain('rasterizado');
  expect(recallFor(items, 'Informe supervisor', 'otro')).not.toContain('rasterizado');
  expect(recallFor(items, 'Informe', undefined, 520)).toContain('Validar contraste');
  expect(items[0]?.facts?.risks).toEqual(['Baja nitidez']);
});

it('[R152.1] [R152.2] aprende asociaciones locales solo con corroboración dentro del ámbito', () => {
  const data = ['alfa cobre yunque', 'alfa cobre yunque', 'beta cobre yunque', 'beta cobre yunque', 'beta nuevo'].map((text, i): Recollection =>
    ({ source: String(i), kind: 'result', text }));
  const context = recallFor(data, 'alfa');
  expect(context).toContain('beta nuevo');
  expect(context.indexOf('alfa')).toBeLessThan(context.indexOf('beta'));
  data[2]!.agentId = 'otro';
  expect(recallFor(data, 'alfa')).not.toContain('beta nuevo');
  expect(recallFor(data, 'alfa', 'otro')).toContain('beta nuevo');
  data[3]!.stale = true;
  expect(recallFor(data, 'alfa', 'otro')).not.toContain('beta nuevo');
});

it('[R149.1] diferencia métricas pendientes de comprobaciones no realizadas', () => {
  const answer = 'Unidades pendientes: 4\nSaldo pendiente: 64716 céntimos\n' + 'texto '.repeat(70) +
    '\nLos datos originales de los contextos privados no pudieron contrastarse externamente.';
  const chat = { goal: 'Informe', id: 'hist', status: 'completed', messages: [
    { by: 'user', text: 'Informe' }, { by: 'planner', text: answer },
  ], rounds: [{ status: 'succeeded', verification: { status: 'met' }, records: [] }] } as unknown as TeamChat;
  const items = chatRecollections(chat);
  expect(items[0]?.facts?.pending).toEqual(['Los datos originales de los contextos privados no pudieron contrastarse externamente.']);
  expect(recallFor(items, 'saldo')).toContain('64716');
});

it('[R176.1] [R176.2] comparte archivos acreditados sin el texto privado, respetando ámbito y caducidad', () => {
  const common = { agentId: 'dev', taskId: 't1', attempt: 1, path: [], runId: 'run' };
  const chat = { status: 'completed', id: 'chat', goal: 'Entrega', messages: [
    { by: 'user', text: 'Entrega' }, { by: 'planner', text: 'Trabajo terminado.' }],
    rounds: [{ status: 'succeeded', verification: { status: 'met', forPerson: 'Probar a mano' },
      tasks: [{ agentId: 'dev', id: 't1', dependsOn: [] }],
      records: [
        ...['a.ts','b.ts','oculto.ts','../privado'].map((path,i) => ({ ...common, seq: i, kind: 'artifact', summary: path,
          data: { path, change: i === 1 ? 'modified' : 'created', uncertain: i === 2 } })),
        { ...common, seq: 5, kind: 'result', summary: 'texto privado', status: 'succeeded',
          supervisor: { status: 'reviewed', alerts: [], messages: [] } },
      ] }] } as unknown as TeamChat;
  const query = '¿Qué archivos generó el equipo?';
  const items = chatRecollections(chat);
  const context = recallFor(items,query);
  expect(context).toContain('Creados: a.ts');
  expect(context).toContain('Modificados: b.ts');
  expect(context).toContain('Probar a mano');
  expect(context).not.toMatch(/privado|oculto/);
  expect(recallFor(items,query,'otro')).not.toContain('a.ts');
  expect(recallFor(items.map(r => ({ ...r, stale: true })),query)).not.toContain('a.ts');
  chat.rounds[0]!.hadAlerts = true;
  expect(recallFor(chatRecollections(chat),query)).not.toContain('a.ts');
  chat.rounds[0]!.onlyHumanChecks = true;
  expect(recallFor(chatRecollections(chat),query)).toContain('Creados: a.ts');
  expect(recallFor(chatRecollections(chat),query)).toContain('Probar a mano');
});

it('[R186.1] [R186.2] recupera el dictamen público fuera del extracto con reservas, sin filtrar al agente', () => {
  const verdict = 'Veredicto: favorable por inspección estática, sin defectos identificados.';
  const chat = { goal: 'Informe', id: 'hist', status: 'completed', messages: [
    { by: 'user', text: 'Informe' }, { by: 'planner', text: 'Informe '.repeat(60) + '\n**' + verdict + '**' },
  ], rounds: [{ status: 'succeeded', verification: { status: 'met', forPerson: 'Probar en equipo' }, records: [] }] } as unknown as TeamChat;
  const items = chatRecollections(chat);
  const answer = recallFor(items, '¿Cuál fue el veredicto?');
  expect(answer).toContain(verdict);
  expect(answer).toContain('Probar en equipo');
  expect(recallFor(items, 'veredicto', 'otro')).toBe('');
  expect(recallFor(items, 'veredicto', undefined, 230)).not.toContain('favorable');
  expect(recallFor(items, 'Informe')).not.toContain('favorable');
});

it('[R186.1] guarda conclusiones expresas redactadas en prosa sin convertir una mención en dictamen', () => {
  const lines = ['Se encargó una auditoría.', 'La revisión estática es desfavorable, faltan datos.',
    'La auditoría emitió un veredicto condicionado a otra prueba.', 'La auditoría independiente ha sido favorable, solo por inspección.', 'Entrega aprobada en la auditoría de código.'];
  const chat = { goal: 'Informe', id: 'hist', status: 'completed', messages: [
    { by: 'user', text: 'Informe' }, { by: 'planner', text: lines.join('\n') },
  ], rounds: [{ status: 'succeeded', verification: { status: 'met' }, records: [] }] } as unknown as TeamChat;
  expect(chatRecollections(chat)[0]?.facts?.verdict).toEqual(lines.slice(1));
});
