import { expect, it } from 'vitest';
import { PartialProof } from '../src/execution/run/adaptive';
import type { TeamTask } from '../src/execution/team';

const event = { nodeId: 't1', runId: 'r', seq: 1, ts: '' };
const received = JSON.stringify([{ taskId: 'source', declared: { outputs: { unidades: 37 } } }]);
function start(extra: Partial<TeamTask> = {}, goal = 'Calcula a 7 € por unidad') {
  const proof = new PartialProof({ goal, task: { id: 't1', depth: 0, agentId: 'a', task: goal, dependsOn: [],
    profile: { id: 'a', name: 'A', description: '', permission: 'readonly', skills: [] }, ...extra } });
  proof.observe({ ...event, type: 'agent.request', agentId: 'a', input: { text: '', files: [] }, attempt: 1 });
  return proof;
}

it('[R134.2] solo reutiliza una revisión si el importe cuadra con el registro y la tarifa del usuario', () => {
  const valid = '259 € <handoff>{"outputs":{"total":259}}</handoff>';
  const p = start({ received, dependsOn: ['source'] });
  p.reviewed(valid);
  expect(p.result()).toContain('259');
  const currency = start({ received });
  currency.reviewed('259 € <handoff>{"outputs":{"total_sin_impuestos":259,"moneda":"EUR"}}</handoff>');
  expect(currency.result()).toContain('259');
  p.observe({ ...event, type: 'file.produced', path: 'datos' });
  expect(p.result()).toBeUndefined();
  for (const [proof, text] of [
    [start({ received }), '259 € <handoff>{"outputs":{"total_sin_impuestos":259,"moneda":"USD"}}</handoff>'],
    [start({ received }), valid.replaceAll('259','258')],
    [start({ received }), valid.replace('259','99')],
    [start({ received }, '7 € por unidad con descuento'), valid],
    [start({ received, difficulty: 'complex' }), valid],
    [start({ received: '[]' }), valid],
  ] as const) {
    proof.reviewed(text);
    expect(proof.result()).toBeUndefined();
  }
});

it('[R134.2] conserva la segunda revisión ante cambios, errores y datos omitidos o alterados', () => {
  for (const [name, ok, output, pass] of [
    ['get_stock', true, '{"a":1}', true], ['set_stock', true, '{"a":1}', false],
    ['get_stock', false, '{"a":1}', false], ['get_stock', true, '{"a":2}', false],
    ['get_stock', true, '{"a":1,"b":2}', false], ['get_stock', true, 'texto', false],
  ] as const) {
    const p = start({ requiredMcp: 'stock' });
    const tool = 'mcp__stock__' + name;
    p.observe({ ...event, type: 'tool.called', tool, input: {} });
    p.observe({ ...event, type: 'tool.result', tool, ok, output });
    p.reviewed('<handoff>{"outputs":{"a":1}}</handoff>');
    expect(!!p.result()).toBe(pass);
  }
});

it('[R146.1] [R146.2] exige concordancia exacta y un encargo acotado', () => {
  for (const [goal, value, pass] of [['Calcula 3 + 4', 7, true], ['3 * 4', 12, true], ['3 - 4', -1, true],
    ['Suma 4, 5, -1', 8, true], ['Suma 3,5', 8, false],
    ['3 + 4', 8, false], ['3 + 4 y guarda', 7, false], ['999999999 * 999999999', 1, false]] as const) {
    const p = start({}, goal);
    p.reviewed(value + ' <handoff>{"outputs":{"resultado":' + value + '}}</handoff>');
    expect(Boolean(p.result())).toBe(pass);
  }
  for (const extra of [{ difficulty: 'complex' as const }, { received: '[{}]' }]) {
    const p = start(extra, '2 + 2');
    p.reviewed('4 <handoff>{"outputs":{"result":4}}</handoff>');
    expect(p.result()).toBeUndefined();
  }
});

it('[R151.1] [R151.2] media exacta, extremos y copia comprobada, sin tolerar cambios ni alertas', () => {
  for (const [goal, value, ok] of [['Media 1, 3', 2, true], ['Media 1, 2', 2, false], ['Máximo 3, 5', 5, true], ['Mínimo 3, 5', 3, true]] as const) {
    const p = start({}, goal);
    p.reviewed(value + ' <handoff>{"outputs":{"result":' + value + '}}</handoff>');
    expect(Boolean(p.result())).toBe(ok);
  }
  for (const [value, alerts, pass] of [[7, [], true], [8, [], false], [7, [{}], false]] as const) {
    const record = { kind: 'result', taskId: 'src', status: 'succeeded', supervisor: { status: 'reviewed', messages: [], alerts }, declared: { outputs: { count: 7 } } };
    const p = start({ dependsOn: ['src'], received: JSON.stringify([record]) }, 'Devuelve solo el campo count');
    p.reviewed(value + ' <handoff>{"outputs":{"count":' + value + '}}</handoff>');
    expect(Boolean(p.result())).toBe(pass);
  }
});

it('[R157.1] [R157.2] coteja una proyección completa y rechaza discrepancias, reservas y efectos', () => {
  const goal = 'Devuelve solo los campos units, ok, name en JSON';
  const outputs = { units: 7, ok: true, name: 'azul' };
  const visible = JSON.stringify(outputs);
  const check = (out: object, shown = visible, note = 'Conforme', origin = 'src', write = false) => {
    const record = { taskId: origin, kind: 'result', status: 'succeeded', declared: { outputs: { ...outputs, other: 1 } },
      supervisor: { status: 'reviewed', alerts: [], messages: note ? [{ text: note }] : [] } };
    const proof = start({ dependsOn: ['src'], received: JSON.stringify([record]) }, goal);
    proof.reviewed(shown + ' <handoff>' + JSON.stringify({ outputs: out }) + '</handoff>');
    if (write) proof.observe({ ...event, type: 'file.produced', path: 'efecto' });
    return proof.result();
  };
  expect(check(outputs)).toContain('3 campos');
  expect(check(outputs, 'otro')).toBeUndefined();
  expect(check(outputs, visible, '')).toBeUndefined();
  expect(check(outputs, visible, 'Sin verificar: fuente')).toBeUndefined();
  expect(check(outputs, visible, 'Bien', 'otro')).toBeUndefined();
  expect(check(outputs, visible, 'Bien', 'src', true)).toBeUndefined();
  for (const altered of [{ ...outputs, units: '7' }, { ...outputs, extra: 1 }, { units: 7 }, { ...outputs, ok: false }])
    expect(check(altered, JSON.stringify(altered))).toBeUndefined();
});

it('[R159.1] [R159.2] [R160.1] [R160.2] solo reutiliza el contrato revisado si el riesgo sigue bajo', () => {
  const p = start({ difficulty: 'simple' }, 'Devuelve JSON: {"ok":true}');
  expect(p.risk()).toBe('low');
  p.reviewed('{"ok":false} <handoff>{"outputs":{"ok":false}}</handoff>');
  expect(p.result()).toBeUndefined();
  p.reviewed('{"ok":true} <handoff>{"outputs":{"ok":true}}</handoff>');
  expect(p.result()).toContain('riesgo bajo');
  p.observe({ ...event, type: 'file.produced', path: 'efecto' });
  expect(p.risk()).toBe('high');
  expect(p.result()).toBeUndefined();
  expect(start({ retryOf: 't0' }).risk()).toBe('high');
});

it('[R160.1] [R160.2] exige todas las claves y evita promover texto extra o dudas', () => {
  for (const [extra, expected] of [['', true], [',"questions":["¿Fuente?"]', false]] as const) {
    const p = start({ difficulty: 'simple' }, 'Devuelve JSON con las claves a, b');
    p.reviewed('{"a":1,"b":2} <handoff>{"outputs":{"a":1,"b":2}' + extra + '}</handoff>');
    expect(Boolean(p.result())).toBe(expected);
  }
});

it('[R159.2] una consulta exacta con una duda declarada eleva el riesgo', () => {
  const p = start({ requiredMcp: 'stock' });
  const tool = 'mcp__stock__get_stock';
  p.observe({ ...event, type: 'tool.called', tool, input: {} });
  p.observe({ ...event, type: 'tool.result', tool, ok: true, output: '{"a":1}' });
  p.reviewed('<handoff>{"outputs":{"a":1},"questions":["¿Actualizado?"]}</handoff>');
  expect(p.risk()).toBe('high');
  expect(p.result()).toBeUndefined();
});

it('[R168.2] solo acepta cocientes enteros y recuentos exactos', () => {
  for (const [goal, n, valid] of [['12 / 3', 4, true], ['12 / 0', 0, false], ['9 / 2', 4, false],
    ['cuenta 1, 2, 2', 3, true], ['cuenta 1, 2, 2', 2, false]] as const) {
    const proof = start({}, goal);
    proof.reviewed(n + ' <handoff>{"outputs":{"result":' + n + '}}</handoff>');
    expect(!!proof.result()).toBe(valid);
  }
});

it('[R172.2] mediana y rango exigen respuesta exacta sin reservas', () => {
  for (const [goal,n] of [['mediana 7, 3, 4',4], ['rango 7, -1, 1',8]] as const) {
    const valid = n + ' <handoff>{"outputs":{"result":' + n + '}}</handoff>';
    const proof = start({},goal);
    proof.reviewed(valid);
    expect(proof.result()).toContain('= ' + n);
    for (const text of [valid.replace(String(n),'0'),valid.replace('"outputs"', '"issues":["duda"],"outputs"')]) {
      const bad = start({},goal);
      bad.reviewed(text);
      expect(bad.result()).toBeUndefined();
    }
  }
});

it('[R173.2] descarta efectos, reservas y dependencias sin contrato antes del dictamen doble', () => {
  const valid = 'Datos <handoff>{"outputs":{"n":1}}</handoff>';
  expect(start().canVerifyTogether(valid)).toBe(true);
  expect(start({ dependsOn: ['x'] }).canVerifyTogether(valid)).toBe(false);
  expect(start({ difficulty: 'complex' }).canVerifyTogether(valid)).toBe(false);
  expect(start().canVerifyTogether(valid.replace('"outputs"', '"issues":["x"],"outputs"'))).toBe(false);
  const proof = start();
  proof.observe({ ...event, type: 'file.produced', path: 'a' });
  expect(proof.canVerifyTogether(valid)).toBe(false);
});
