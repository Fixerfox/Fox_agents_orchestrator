// [R129.6] Los importes son céntimos ficticios. El valor de referencia nunca se incluye en el encargo.
import assert from 'node:assert/strict';

const stock = { requested: 53, inventory: 61, reserved: 9, damaged: 3 };
const conditions = { unit: 1375, discountBps: 750, cap: 4300, taxBps: 2100, shipping: 895 };
const advance = 12500;
const rate = (base, bps) => Math.floor((base * bps + 5000) / 10000);

export function referenceOrder() {
  const units = Math.min(stock.requested, stock.inventory - stock.reserved - stock.damaged);
  const gross = units * conditions.unit;
  const discount = Math.min(rate(gross, conditions.discountBps), conditions.cap);
  const tax = rate(gross - discount, conditions.taxBps);
  const total = gross - discount + tax + conditions.shipping;
  return {
    almacen: { units, pending: stock.requested - units },
    tarifas: conditions,
    calculo: { gross, discount, tax, total },
    auditoria: { total, balance: total - advance },
  };
}

export function checkOrder(chat) {
  const expected = referenceOrder();
  assert.equal(chat.status, 'completed', chat.messages.at(-1)?.text);
  assert.equal(chat.rounds.length, 3);
  const stages = [['almacen', 'tarifas'], ['calculo'], ['auditoria']];
  const sources = new Map();
  for (const [index, round] of chat.rounds.entries()) {
    assert.deepEqual(round.tasks.map(t => t.agentId).sort(), stages[index]);
    assert.equal(round.status, 'succeeded');
    assert.equal(round.verification?.status, 'met', round.verification?.detail);
    for (const task of round.tasks) {
      const inputs = JSON.parse(task.received);
      const ids = inputs.filter(r => r.kind === 'result').map(r => r.taskId).sort();
      assert.deepEqual(ids, [...sources.keys()].sort(), 'Falta una entrega o se mezclaron ramas');
      for (const [id, fields] of sources) {
        const received = inputs.find(r => r.taskId === id && r.kind === 'result');
        for (const [key, value] of Object.entries(fields)) assert.equal(received.declared.outputs[key], value, key);
      }
      const record = round.records.find(r => r.taskId === task.id && r.kind === 'result');
      if (round.verification.by === 'planner') {
        assert.equal(chat.usage?.supervisor, undefined);
        assert.equal(record.data?.coordinated, true);
        assert.equal(record.status, 'succeeded');
        assert.equal(record.supervisor, undefined);
      } else {
        assert.equal(record.supervisor?.status, 'reviewed');
        assert.ok(!record.supervisor.alerts.some(a => a.confirmed || a.level === 'high'));
      }
      for (const [key, value] of Object.entries(expected[task.agentId])) {
        assert.equal(record.declared?.outputs?.[key], value, task.agentId + '.' + key);
      }
    }
    assert.ok(!round.records.some(r => r.kind === 'artifact' || r.kind === 'action'));
    for (const task of round.tasks) sources.set(task.id, expected[task.agentId]);
  }
  const numbers = chat.messages.at(-1).text.split(/\D+/).map(Number);
  for (const n of Object.values(expected.auditoria)) assert.ok(numbers.includes(n), 'Resumen incorrecto, falta ' + n);
  return expected;
}

export async function testOrder(call, readOnly) {
  const agents = [
    ['Sonido', 'Produce música ambiental', 'Solo música.'],
    ['Almacen', 'Calcula envíos disponibles, reservas y pendientes', 'Calcula unidades enviables y pendientes. Resta las reservas y los artículos dañados antes de limitar al pedido.'],
    ['Tarifas', 'Proporciona condiciones comerciales, impuestos y portes', 'Devuelve las cinco condiciones exactas de tu contexto, sin calcular importes.'],
    ['Calculo', 'Calcula la factura con existencias y condiciones comerciales', 'Aplica las reglas generales y detalla la aritmética.'],
    ['Auditoria', 'Recalcula importes de forma independiente y descuenta anticipos', 'Contrasta todos los cálculos con las fuentes. Resta el anticipo solo al total final.'],
  ];
  const fields = referenceOrder();
  const allowed = [];
  for (const [name, description, instructions] of agents) {
    const keys = Object.keys(fields[name.toLowerCase()] ?? {});
    const { id } = await call('create_agent', { name, description, model: 'codex-default',
      instructions: instructions + ' Explica el resultado y termina con un handoff JSON con summary y estos enteros en outputs: ' + keys.join(', ') + '. Sin herramientas ni archivos.' });
    await readOnly(id);
    allowed.push(id);
  }
  const context = (agentId, data) => call('team_context', { scope: 'project', agentId, text: JSON.stringify(data) });
  await context('almacen', stock);
  await context('tarifas', conditions);
  await context('auditoria', { advance });
  const goal = 'Calcula y audita un pedido en céntimos enteros en tres tandas. Primero pide en paralelo las unidades enviables y pendientes y las cinco tarifas a los dos especialistas que tienen esos datos. Después delega el cálculo de la factura a otro especialista. Finalmente otro especialista independiente recalcula y descuenta el anticipo de su contexto. Cada uno debe recibir todos los campos outputs de todas las tareas anteriores. Factura solo lo enviable. Calcula el descuento en puntos básicos limitado por el tope, luego el impuesto en puntos básicos sobre la base descontada, y suma el porte sin gravarlo. Redondea cada importe al céntimo más cercano, mitades hacia arriba. Muestra en el resumen final el total y el saldo en céntimos sin separadores de miles. Sin herramientas ni archivos.';
  // Solo compartimos el esquema. Las cifras de referencia se reservan al verificador de la prueba.
  const schema = Object.fromEntries(Object.entries(fields).map(([id, outputs]) => [id, Object.keys(outputs)]));
  const contract = ' Respeta literalmente las siguientes claves de outputs por agente, sin traducirlas: ' + JSON.stringify(schema);
  await call('team_start', { goal: goal + contract, allowed, mode: 'auto', parallel: 2, rounds: 3, tokens: 450000 });
  for (let i = 0; i < 24; i++) {
    const state = await call('team_wait', { timeoutMs: 20000 });
    if (!state.timedOut) {
      if (state.pending?.length) console.log('Requiere intervención', state.pending);
      break;
    }
  }
  const r = await call('call_api', { method: 'studio', payload: { action: 'team' } });
  assert.ok(r.ok);
  const { chat } = r.value;
  console.log('Pedido', chat.tokens, chat.usage, chat.messages.at(-1).text);
  for (const round of chat.rounds) console.log('Revisión', JSON.stringify([round.verification, round.records
    .filter(r => r.kind === 'result').map(r => [r.agentId, r.declared?.outputs, r.supervisor])]));
  console.log('Control externo correcto', checkOrder(chat));
}
