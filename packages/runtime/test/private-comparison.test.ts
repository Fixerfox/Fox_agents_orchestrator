import { expect, it } from 'vitest';
import type { TeamTask } from '@orquestador/core';
import { privateComparison } from '../src/private-comparison';

const task: TeamTask = { id: 't1', agentId: 'a', task: 'Extrae', depth: 0, dependsOn: [],
  profile: { id: 'a', name: 'A', description: '', permission: 'readonly', skills: [] } };
const sources = [{ id: 'a', instructions: 'Privado' }];
const output = '<handoff>{"outputs":{"units":3,"valid":true}}</handoff>';

it('[R179.1] solo acredita el objeto completo del titular y no serializa los datos', () => {
  const match = privateComparison([task],sources,() => '{"valid":true, "units":3}');
  expect(match('t1','a',output)).toBe(true);
  expect(match('t1','b',output)).toBe(false);
  expect(match('t2','a',output)).toBe(false);
  expect(match('t1','a',output.replace('3','"3"'))).toBe(false);
  expect(match('t1','a',output.replace('3','4'))).toBe(false);
  expect(match('t1','a',output.replace(',"valid":true',''))).toBe(false);
  expect(JSON.stringify({ match })).toBe('{}');
});

it('[R179.2] descarta fuentes ambiguas, credenciales y mezclas de entregas', () => {
  for (const raw of ['{"units":1,"units":3,"valid":true}', '{"units":3,"valid":true,"secret":1}', 'texto', '{}']) {
    expect(privateComparison([task],sources,() => raw)('t1','a',output)).toBe(false);
  }
  expect(privateComparison([task],sources,() => '{"pin":123}')('t1','a','<handoff>{"outputs":{"pin":123}}</handoff>')).toBe(false);
  expect(privateComparison([{...task,dependsOn:['t0']}],sources,() => '{"valid":true,"units":3}')('t1','a',output)).toBe(false);
});

it('[R179.2] distingue PIN de palabras ordinarias en el contrato de un proveedor', () => {
  for (const [key,expected] of [['shipping',true],['userPin',false],['pinCode',false],['bank_PIN',false],['userPINCode',false]] as const) {
    const raw = JSON.stringify({ [key]: 44 });
    const check = privateComparison([task],sources,() => raw);
    expect(check('t1','a','<handoff>{"outputs":' + raw + '}</handoff>')).toBe(expected);
  }
});
