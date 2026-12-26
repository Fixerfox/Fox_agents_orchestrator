// Integración con Electron. Solo --paired, --incident, --schedule, --telemetry, --codex, --handoff, --inventory, --strategy, --recall, --order, --web y --complex usan el proveedor real.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import electron from 'electron';
import { testOrder } from './studio-order.mjs';

const profile = randomBytes(16).toString('hex');
const root = join(tmpdir(), 'orq-test-' + profile);
const server = createServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const { port } = server.address();
await new Promise(resolve => server.close(resolve));
await mkdir(root);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['apps/desktop', '--test-mcp', '--test-mcp-profile=' + profile, '--test-mcp-port=' + port], { env, stdio: 'ignore', windowsHide: true });
const exited = once(child, 'exit');
const url = 'http://127.0.0.1:' + port + '/mcp';
let token;
let id = 0;
async function rpc(method, params) {
  const response = await fetch(url, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: ++id }), signal: AbortSignal.timeout(35000),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message);
  return data.result;
}
async function call(name, args = {}) {
  const start = performance.now();
  const result = await rpc('tools/call', { name, arguments: args });
  const text = result.content[0].text;
  if (result.isError) throw new Error(name + ' · ' + text);
  console.log(name, Math.round(performance.now() - start) + ' ms', Buffer.byteLength(text) + ' bytes');
  try { return JSON.parse(text); } catch { return text; }
}
async function measure(name, args) {
  const times = [];
  let bytes = 0;
  for (let i = 0; i < 21; i++) {
    const start = performance.now();
    const result = await rpc('tools/call', { name, arguments: args });
    assert.ok(!result.isError);
    if (i) times.push(performance.now() - start);
    bytes = Buffer.byteLength(result.content[0].text);
  }
  times.sort((a,b) => a - b);
  console.log(name, '20 consultas · mediana', ((times[9]+times[10])/2).toFixed(1), 'ms · p95', times[18].toFixed(1), 'ms ·', bytes, 'bytes');
  return bytes;
}
async function ready() {
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new Error('Electron terminó durante el arranque.');
    try {
      const file = JSON.parse(await readFile(join(root, 'test-mcp.json'), 'utf8'));
      assert.equal(file.url, url);
      token = file.token;
      await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'studio-test', version: '1' } });
      return;
    } catch { await sleep(200); }
  }
  throw new Error('El servidor no arrancó. Compila el escritorio de desarrollo antes de probar.');
}
async function project(name) {
  const path = join(root, name);
  await mkdir(path);
  await call('open_project', { path, create: true });
  assert.equal((await call('app_state')).project, name);
  return (await call('studio_overview')).projects.find(p => p.current).id;
}
async function readOnly(id) {
  const agent = (await call('call_api', { method: 'listAgents' })).value.find(a => a.id === id);
  assert.ok(agent);
  const saved = await call('call_api', { method: 'saveAgent', payload: { ...agent, permissions: 'readonly' } });
  assert.equal(saved.ok, true, JSON.stringify(saved.error));
}
async function checkComplex() {
  const members = [
    ['Sonido', 'Composición de música y efectos de audio', 'Solo diseñas sonido.'],
    ['Arsenal', 'Calcula la potencia de ataque de armas y flechas', 'Tus datos de referencia son cuatro espadas de 17 y dos flechas de 11. Suma el ataque. Etiqueta el total ATAQUE.'],
    ['Balance', 'Combina los resultados anteriores para obtener el índice final de combate', 'Usa las dos entregas previas. Calcula el índice y muestra ATAQUE, DEFENSA e INDICE.'],
    ['Fortaleza', 'Calcula la defensa de escudos y barreras', 'Tus datos de referencia son cinco escudos de 13 y tres barreras de 7. Suma la defensa. Etiqueta el total DEFENSA.'],
  ];
  const allowed = [];
  for (const [name, description, instructions] of members) {
    const scoped = process.argv.includes('--contexts') && ['Arsenal','Fortaleza'].includes(name);
    const { id } = await call('create_agent', { name, description, model: 'codex-default',
      instructions: (scoped ? 'Usa tus datos de referencia del contexto asignado.' : instructions) + ' Explica tu cálculo en una línea. Incluye resultado numérico en el resumen y en outputs del handoff. No uses archivos ni herramientas.' });
    await readOnly(id);
    if (scoped) {
      const scope = name === 'Fortaleza' && !process.argv.includes('--flow-only') ? 'run' : 'project';
      const stored = await call('team_context', { scope, agentId: id, text: instructions });
      assert.equal(stored.contextText, instructions);
    }
    allowed.push(id);
  }
  const goal = 'Calcula el índice de combate. Primero obtén en paralelo los totales de ataque de armas y defensa de escudos, cada especialista tiene sus propios datos de referencia en sus instrucciones. Luego un tercer especialista combinará ambas entregas. Fórmula INDICE = 3 × ATAQUE + 2 × DEFENSA. Expón los dos totales y el índice en el resumen final. Solo texto. No uses herramientas ni archivos.';
  const op = async (method, payload) => {
    const response = await call('call_api', { method, payload });
    assert.ok(response.ok, JSON.stringify(response.error));
    return response.value;
  };
  async function checkResults(runId) {
    const events = await op('subscribeRun', { runId, fromSeq: 1 });
    await op('unsubscribeRun', { value: runId });
    const output = (await call('run_records', { runId, limit: 100 })).records.filter(r => r.kind === 'result');
    const final = events.find(e => e.type === 'supervisor.verified');
    const usage = events.filter(e => e.type === 'agent.usage' || e.type === 'observer.usage');
    const total = usage.reduce((n, e) => n + e.inputTokens + e.outputTokens, 0);
    const cached = usage.reduce((n, e) => n + (e.cachedTokens ?? 0), 0);
    const supervisor = usage.filter(e => e.source === 'supervisor').reduce((n, e) => n + e.inputTokens + e.outputTokens, 0);
    console.log('Revisión de ejecución', final?.met, final?.detail, { total, cached, supervisor });
    for (const record of output) {
      console.log(record.agentId, record.summary, record.supervisor.status, record.supervisor.alerts.map(a => a.rule));
      const expected = { arsenal: 90, fortaleza: 86, balance: 442 }[record.agentId];
      assert.ok(expected);
      assert.ok((record.summary + JSON.stringify(record.declared ?? {})).split(/[^0-9]+/).includes(String(expected)));
      assert.equal(record.supervisor.status, 'reviewed');
    }
    assert.equal(final?.met, true);
    assert.ok(!events.some(e => e.type === 'file.produced'));
    return output;
  }
  const flow = { id: 'combate', name: 'Combate', schemaVersion: 1,
    nodes: [
      { id: 'entrada', kind: 'entry' },
      { id: 'a', kind: 'agent', agentId: 'arsenal', task: 'Calcula solo ATAQUE con tus datos de referencia.' },
      { id: 'd', kind: 'agent', agentId: 'fortaleza', task: 'Calcula solo DEFENSA con tus datos de referencia.' },
      { id: 'b', kind: 'agent', agentId: 'balance', task: 'Con los dos valores previos calcula INDICE = 3 × ATAQUE + 2 × DEFENSA.' },
      { id: 'salida', kind: 'output' },
    ], edges: [['entrada','a'],['entrada','d'],['a','b'],['d','b'],['b','salida']].map(([from,to],i) => ({ id: 'e'+i, from, to })),
  };
  if (!process.argv.includes('--flow-only')) {
    await call('team_start', { goal, allowed, mode: 'auto', parallel: 2, rounds: 2, tokens: 350000 });
    let state;
    for (let i = 0; i < 15; i++) {
      state = await call('team_wait', { timeoutMs: 20000 });
      if (!state.timedOut) break;
    }
    console.log('Chat', state.status, state.message.text, state.tokens, state.usage, state.rounds.map(r => r.tasks.map(t => [t.agentId,t.dependsOn])));
    const [one,two] = state.rounds;
    assert.deepEqual(one?.tasks.map(t => t.agentId).sort(), ['arsenal','fortaleza']);
    assert.equal((await checkResults(one.runId)).length, 2);
    assert.deepEqual(two?.tasks.map(t => t.agentId), ['balance']);
    assert.deepEqual([...two.tasks[0].dependsOn].sort(), one.tasks.map(t => t.id).sort());
    assert.equal((await checkResults(two.runId)).length, 1);
    assert.equal(state.status, 'completed');
    for (const n of ['90','86','442']) assert.ok(state.message.text.split(/[^0-9]+/).includes(n));
  }
  if (process.argv.includes('--chat-only')) return;
  if (process.argv.includes('--contexts') && !process.argv.includes('--flow-only')) {
    assert.equal((await call('team_context', { scope: 'run', agentId: 'fortaleza' })).contextText, '');
    await call('team_context', { scope: 'project', agentId: 'fortaleza', text: members[3][2] });
  }
  await op('saveDiagram', flow);
  const { runId } = await op('startRun', { diagramId: flow.id, order: goal, maxTokens: 350000 });
  let end;
  for (let i = 0; i < 12; i++) {
    end = await call('wait_run', { runId, timeoutMs: 20000 });
    if (!end.timedOut) break;
  }
  console.log('Flujo', end.status, end.reason);
  const output = await checkResults(runId);
  assert.deepEqual(output.map(r => r.agentId).sort(), ['arsenal','balance','fortaleza']);
  assert.equal(end.status, 'succeeded');
}

async function checkHandoff() {
  const inventory = process.argv.includes('--inventory');
  const lot = 'BATCH-' + randomBytes(4).toString('hex');
  const op = async (method, payload) => {
    const r = await call('call_api', { method, payload });
    assert.ok(r.ok, JSON.stringify(r.error));
    return r.value;
  };
  await op('saveMcp', {
    id: 'inventario', name: 'Inventario', description: 'Consulta las existencias del almacén', schemaVersion: 1,
    transport: 'stdio', command: process.execPath, args: [fileURLToPath(new URL('./studio-inventory.mjs', import.meta.url)), lot],
    enabled: true, trusted: true,
  });
  const probe = await op('testMcp', { value: 'inventario' });
  assert.ok(probe.ok, probe.message);
  assert.deepEqual(probe.tools, ['consultar_existencias']);
  for (const [name, description, instructions] of [
    ['Consulta', 'Especialista en fuentes de datos', 'Llama a consultar_existencias. Envía un handoff JSON con summary y outputs con las claves unidades y lote.'],
    ['Facturación', 'Calcula precios de pedidos con cantidades ya conocidas.', 'Multiplica las unidades recibidas por el precio. Indica el total.'],
    ['Sonido', 'Crea ambientes de sonido.', 'Solo haces tareas de audio.'],
  ]) {
    const { id } = await call('create_agent', { name, description, model: 'codex-default', instructions });
    const agent = (await op('listAgents')).find(a => a.id === id);
    await op('saveAgent', { ...agent, ...(inventory && { reasoning: 'low' }), permissions: 'readonly', mcpIds: name === 'Consulta' ? ['inventario'] : [] });
  }
  if (inventory) await call('team_context', { scope: 'project', text: 'Todos los precios se indican en euros sin impuestos.' });
  const goal = inventory ? 'Consulta existencias con el MCP Inventario. Conserva las unidades y el lote en el registro de Consulta. Pasa únicamente las unidades a Facturación para calcular el total a 7 € por unidad. No uses archivos.'
    : 'Consulta las existencias mediante el MCP Inventario. El especialista debe devolver unidades y lote en outputs del handoff. Después delega a otro especialista la facturación de todas las unidades a 3 euros cada una. Envíale solo el campo unidades mediante inputs. No le pases el lote. No uses archivos. Informa del total.';
  await call('team_start', { goal, tokens: 320000, rounds: 2 });
  let state;
  for (let i = 0; i < 20; i++) {
    state = await call('team_wait', { timeoutMs: 18000 });
    if (state.timedOut) continue;
    console.log(state.status, state.message.text, state.rounds.map(r => r.tasks.map(t => [t.agentId,t.requiredMcp,t.inputs])));
    if (state.status !== 'approval') break;
    const [task] = state.rounds.at(-1).tasks;
    assert.equal(state.rounds.at(-1).tasks.length, 1);
    assert.equal(task.agentId, state.rounds.length === 1 ? 'consulta' : 'facturacion');
    assert.equal(task.temporary, undefined);
    await call('team_control', { action: 'approve' });
  }
  assert.equal(state.status, 'completed', JSON.stringify(state.pending));
  const { chat } = await op('studio', { action: 'team' });
  console.log('Consumo del chat', chat.tokens, chat.usage);
  for (const round of chat.rounds) {
    const record = round.records.find(r => r.kind === 'result');
    console.log('Revisión', record.agentId, round.verification, record.supervisor);
    assert.equal(round.verification?.status, 'met');
    assert.equal(record.supervisor, undefined);
    assert.equal(record.data.coordinated, true);
  }
  const [one, two] = chat.rounds;
  assert.equal(one.tasks[0].requiredMcp, 'inventario');
  assert.ok(one.records.some(r => r.kind === 'action' && r.summary === 'mcp__inventario__consultar_existencias' && r.status === 'succeeded'));
  const original = one.records.find(r => r.kind === 'result');
  assert.equal(original.declared.outputs.unidades, 37);
  assert.equal(original.declared.outputs.lote, lot);
  const recipient = two.tasks[0];
  assert.equal(recipient.agentId, 'facturacion');
  const sent = JSON.parse(recipient.received);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, original.id);
  assert.deepEqual(sent[0].declared.outputs, { unidades: 37 });
  const events = await op('subscribeRun', { runId: two.runId, fromSeq: 1 });
  await op('unsubscribeRun', { value: two.runId });
  const request = events.find(e => e.type === 'agent.request' && e.nodeId === recipient.id);
  assert.equal(request.task.split(recipient.received).length, 2);
  assert.ok(!JSON.stringify(request).includes(lot), "El agente de facturación recibió el lote excluido.");
  assert.match(state.message.text, inventory ? /\b259\b/ : /\b111\b/);
  console.log('Entrega verificada', sent[0].declared.outputs, 'coordinador', two.verification.by);
}

async function codexCheck(complex = false) {
  const paired = process.argv.includes('--paired');
  const domain = ['schedule','telemetry','incident'].find(name => process.argv.includes('--' + name));
  const web = process.argv.includes('--web');
  await project(domain ?? (web ? 'Talleres' : 'Calculo'));
  const settings = await call('call_api', { method: 'saveSettings', payload: {
    schemaVersion: 2, engine: 'codex', authMode: 'claude-code', defaultModel: paired ? 'gpt-6.3-astra' : 'codex-default',
    permissions: 'ask', maxParallel: 2, supervisorReview: true,
  } });
  assert.equal(settings.ok, true, JSON.stringify(settings.error));
  if (paired) return (await import('./paired.mjs')).runPair(call, join(root, 'Calculo'), process.argv.slice(-4));
  if (domain) return (await import('./studio-transfer.mjs')).testTransfer(call, join(root, domain), domain);
  if (web) return (await import('./studio-web.mjs')).testWeb(call, join(root, 'Talleres'));
  if (process.argv.includes('--strategy')) {
    const allowed = [];
    for (const [name, description] of [['Sonido', 'Diseña efectos de sonido'], ['Logistica', 'Calcula la capacidad de los envíos'], ['Auditoria', 'Contrasta de forma independiente los resultados de logística']]) {
      const { id } = await call('create_agent', { name, description, model: 'codex-default',
        instructions: description + '. No uses herramientas ni archivos. Devuelve un resumen y un handoff JSON con outputs.cajas como entero.' });
      await readOnly(id);
      allowed.push(id);
    }
    const simpleModel = process.argv.find(arg => arg.startsWith('--simple-model='))?.split('=')[1];
    const ask = async goal => {
      await call('team_start', { goal, allowed, simpleModel, mode: 'auto', rounds: 3, parallel: 2, tokens: 200000 });
      for (let n = 0; n < 12; n++) {
        const state = await call('team_wait', { timeoutMs: 20000 });
        if (state.timedOut) continue;
        console.log('Decisión', state.status, state.tokens, state.message.text, JSON.stringify(state.rounds.map(r => r.tasks)));
        assert.equal(state.status, 'completed');
        return state;
      }
      assert.fail('Tiempo agotado');
    };
    const direct = await ask('¿Cuánto es 18 por 7? Responde solo el número.');
    assert.equal(direct.rounds.length, 0);
    assert.equal(direct.message.text.trim(), '126');
    const review = await ask('Pide al especialista de logística que calcule cuántas cajas de 12 se necesitan para 317 piezas, descontando 9 dañadas. Después pide una segunda opinión independiente a auditoría sobre ese resultado y dame la cifra contrastada. Ambos deben indicar el número de cajas como entero en outputs.cajas del handoff. Sin herramientas ni archivos.');
    const successful = review.rounds.filter(r => r.status === 'succeeded');
    assert.deepEqual(successful.map(r => r.tasks.map(t => t.agentId)), [['logistica'], ['auditoria']]);
    assert.equal(successful[1].tasks[0].reviewOf, successful[0].tasks[0].id);
    if (simpleModel) {
      const simple = review.rounds.flatMap(r => r.tasks).filter(t => t.difficulty === 'simple');
      assert.equal(simple[0]?.model, simpleModel);
      if (review.rounds.length > successful.length) {
        const rejected = review.rounds.find(r => r.unavailableModels?.includes(simpleModel));
        assert.ok(rejected, 'Solo se acepta una recuperación por modelo incompatible');
        assert.ok(successful.some(r => r.tasks[0].retryOf === rejected.tasks[0].id));
        assert.ok(successful.every(r => r.tasks[0].model === 'codex-default'));
      } else assert.ok(simple.every(t => t.model === simpleModel));
    }
    for (const round of successful) {
      assert.equal(round.verification?.status, 'met');
      const result = (await call('run_records', { runId: round.runId })).records.find(r => r.kind === 'result');
      assert.equal(result.declared?.outputs?.cajas, Math.ceil((317 - 9) / 12));
      assert.equal(result.data.coordinated, true);
      assert.equal(result.supervisor, undefined);
    }
    assert.match(review.message.text, /\b26\b/);
    return;
  }
  if (process.argv.includes('--recall')) {
    const color = '#' + randomBytes(3).toString('hex');
    const ask = async goal => {
      await call('team_start', { goal, allowed: [], tokens: 30000 });
      let state;
      for (let i = 0; i < 5; i++) {
        state = await call('team_wait', { timeoutMs: 20000 });
        if (!state.timedOut) break;
      }
      assert.equal(state.status, 'completed', state.message?.text);
      console.log('Respuesta', state.message.text, state.tokens);
      return state;
    };
    const first = await ask('Prefiero el color ' + color + ' para los títulos de este proyecto. Responde solo entendido, sin realizar tareas.');
    const saved = (await call('project_recall')).items.find(i => i.text.includes(color));
    assert.equal(saved?.kind, 'preference');
    const question = '¿Cuál es mi color preferido para los títulos? Responde solo con el hexadecimal o DESCONOCIDO si no está registrado.';
    const second = await ask(question);
    assert.notEqual(second.id, first.id);
    assert.ok(second.message.text.toLowerCase().includes(color));
    const next = '#' + randomBytes(3).toString('hex');
    await ask('Prefiero el color ' + next + ' para los títulos de este proyecto. Sustituye la preferencia anterior. Responde solo entendido.');
    const current = (await call('project_recall')).items.find(i => i.text.includes(next));
    assert.equal(current?.version, 2);
    assert.ok((await ask(question)).message.text.toLowerCase().includes(next));
    await call('call_api', { method: 'studio', payload: { action: 'recall', forget: current.id } });
    assert.match((await ask(question)).message.text, /DESCONOCIDO/i);
    const removed = await call('call_api', { method: 'studio', payload: { action: 'recall', forget: saved.id } });
    assert.equal(removed.ok, true);
    assert.equal((await call('project_recall')).items.length, 0);
    const third = await ask(question);
    assert.match(third.message.text, /DESCONOCIDO/i);
    return;
  }
  if (process.argv.includes('--order')) return testOrder(call, readOnly);
  if (process.argv.includes('--handoff') || process.argv.includes('--inventory')) return checkHandoff();
  if (complex) return checkComplex();
  const { id } = await call('create_agent', {
    name: 'Calculista', model: 'codex-default', description: 'Resuelve operaciones aritméticas en texto',
    instructions: 'Resuelve la operación mentalmente. No uses herramientas ni archivos. Devuelve únicamente el número.',
  });
  await readOnly(id);
  await call('team_start', { goal: 'Calcula 127 multiplicado por 43. El agente debe entregar solo el número en texto. No uses herramientas, ni leas ni escribas archivos. Es una tarea de un único paso. En tu resumen final incluye el resultado.', allowed: [id], mode: 'auto', parallel: 1, rounds: 1, tokens: 120000 });
  let state;
  for (let i = 0; i < 10; i++) {
    state = await call('team_wait', { timeoutMs: 20000 });
    if (!state.timedOut) break;
  }
  const round = state.rounds?.[0];
  console.log('Resultado de Codex', state.status, state.message?.text, state.tokens, round?.verification);
  if (round?.runId) {
    const { records } = await call('run_records', { runId: round.runId });
    const output = records.find(r => r.kind === 'result');
    console.log('Entrega y revisión', output?.summary, output?.supervisor);
    assert.equal(output?.summary.trim(), String(127 * 43));
    assert.equal(output.supervisor, undefined);
    assert.equal(output.data.coordinated, true);
    assert.equal(round.verification?.status, 'met');
    assert.equal(records.some(r => r.kind === 'artifact'), false);
  }
  assert.ok(round?.runId);
  assert.equal(state.status, 'completed');
  assert.match(state.message.text, /5[ .,_]?461/);
}

try {
  await ready();
  const { tools } = await rpc('tools/list');
  assert.equal(new Set(tools.map(t => t.name)).size, tools.length);
  assert.equal((await call('app_state')).screen, 'start');
  if (['--codex','--complex','--handoff','--inventory','--strategy','--recall','--order','--web','--schedule','--telemetry','--incident','--paired'].some(flag => process.argv.includes(flag))) {
    await codexCheck(process.argv.includes('--complex'));
  } else {
  await call('studio_global');
  assert.equal((await call('app_state')).project, 'Mi biblioteca');
  for (const name of ['Arte','Pruebas']) await call('create_agent', { name, description: 'Especialista en ' + name, instructions: 'Describe el resultado.' });
  const published = await call('studio_publish');
  assert.deepEqual(published.versions, [1]);
  const allowed = published.resources.filter(r => r.kind === 'agents').map(r => r.id);
  assert.equal(allowed.length, 2);
  await assert.rejects(call('team_start', { goal: 'Fuera de proyecto', allowed }), /proyecto/);
  const first = await project('Uno');
  const config = { version: 1, context: 'Proyecto Uno', roles: [] };
  assert.deepEqual((await call('studio_configure', { config })).config, config);
  const scoped = { scope: 'project', agentId: allowed[0] };
  await call('team_context', { ...scoped, text: 'Convención individual' });
  assert.equal((await call('team_context', scoped)).contextText, 'Convención individual');
  assert.equal((await call('team_context', { ...scoped, agentId: allowed[1] })).contextText, '');
  assert.equal((await call('team_context', { ...scoped, replace: true, text: '' })).contextText, '');
  await call('studio_copy', { id: allowed[0], kind: 'agents', global: false });
  await call('ui_click', { name: 'Inicio' });
  await call('ui_wait', { text: 'Volver al proyecto' });
  await call('ui_click', { name: 'Volver al proyecto' });
  await call('ui_click', { name: 'Chat' });
  await call('ui_wait', { text: '¿En qué trabajamos?' });
  assert.match(await call('ui_snapshot'), /Mensaje al orquestador/);
  // [R221.1]–[R221.4] Borrador de dos líneas y cancelación del cambio de proyecto en Electron.
  await call('ui_type', { label: 'Mensaje al orquestador', text: 'Primera línea\nSegunda línea' });
  await call('ui_click', { name: 'Cerrar chat' });
  await call('ui_click', { name: 'Chat' });
  await call('ui_wait', { text: 'Borrador recuperado' });
  await call('ui_click', { name: 'Cambiar proyecto' });
  await call('ui_click', { name: 'Abrir carpeta' });
  await call('ui_wait', { text: 'Se perderá 1 borrador del chat' });
  assert.match(await call('ui_press', { key: 'Escape' }), /«Volver»/);
  await call('ui_wait', { text: 'Descartar y continuar', gone: true });
  assert.match(await call('ui_press', { key: 'Shift' }), /«Mensaje al orquestador»/);
  assert.match(await call('ui_snapshot'), /Primera línea Segunda línea/);
  await call('ui_click', { name: 'Descartar borrador' });
  await call('ui_wait', { text: 'Borrador recuperado', gone: true });
  await call('ui_type', { label: 'Mensaje al orquestador', text: 'Hola' });
  await call('ui_click', { name: 'Enviar' });
  await call('ui_wait', { text: 'Equipo del proyecto' });
  const greeting = await call('team_status');
  assert.equal(greeting.status, 'completed');
  assert.equal(greeting.rounds.length, 0);
  await call('ui_type', { label: 'Mensaje al orquestador', text: '¿Qué agentes tienes?', submit: true });
  await call('ui_wait', { text: '¿Qué agentes tienes?' });
  const followup = await call('team_wait');
  assert.equal(followup.id, greeting.id);
  assert.match(followup.message.text, /Arte/);
  await call('ui_click', { name: 'Cerrar chat' });
  await call('team_start', { goal: 'Analiza dos opciones', allowed, parallel: 2 });
  const approval = await call('team_wait');
  assert.equal(approval.status, 'approval');
  // [R220.1]–[R220.4] El aviso lleva a la propuesta, sin aprobarla ni contestarla.
  await call('ui_wait', { text: 'Chat · Pendiente de aprobación', timeoutMs: 3000 });
  await call('ui_click', { name: 'Chat' });
  await call('ui_wait', { text: 'Aprobar tanda' });
  assert.match(await call('ui_press', { key: 'Shift' }), /«Tanda 1»/);
  await call('ui_click', { name: 'Cerrar chat' });
  await call('ui_wait', { text: 'Aprobar tanda', gone: true });
  assert.match(await call('ui_press', { key: 'Shift' }), /«Chat»/);
  assert.equal((await call('team_status')).status, 'approval');
  await assert.rejects(call('team_select', { id: greeting.id }), /trabajo/);
  assert.equal(approval.rounds[0].tasks.length, 2);
  assert.equal(approval.limits.tokens, undefined); // [R135.2]
  await call('team_reply', { text: 'Comprueba también los límites' });
  assert.equal((await call('team_wait')).status, 'approval');
  await project('Dos');
  assert.equal((await call('team_status')).status, 'idle');
  assert.deepEqual(await call('team_history'), []);
  await assert.rejects(call('team_select', { id: greeting.id }), /proyecto/);
  assert.equal((await call('studio_overview')).config.context, '');
  await call('studio_switch', { id: first });
  assert.equal((await call('app_state')).project, 'Uno');
  assert.equal((await call('team_status')).id, approval.id);
  await call('team_control', { action: 'approve' });
  const done = await call('team_wait', { timeoutMs: 20000 });
  assert.equal(done.status, 'completed', JSON.stringify(done));
  assert.equal(done.rounds[0].verification.status, 'met');
  const runId = done.rounds[0].runId;
  await assert.rejects(call('team_guide', { chatId: done.id, runId, taskId: done.rounds[0].tasks[0].id, text: 'Indicación tardía' }), /ya no acepta/);
  const page = await call('run_records', { runId, limit: 1 });
  assert.equal(page.next, 1);
  for (const task of done.rounds[0].tasks) {
    const { records } = await call('run_records', { runId, taskId: task.id });
    const output = records.find(r => r.kind === 'result' && r.agentId === task.agentId);
    assert.equal(output.status, 'succeeded');
    assert.equal(output.supervisor, undefined);
    assert.equal(output.data.coordinated, true);
    assert.match(output.summary, /Analiza dos opciones/);
    assert.match(output.summary, /Comprueba también los límites/);
    assert.ok(records.every(r => r.taskId === task.id));
  }
  const full = await measure('call_api', { method: 'studio', payload: { action: 'team' } });
  const compact = await measure('team_status', {});
  assert.ok(compact < full);
  await measure('run_records', { runId, limit: 1 });
  const saved = await call('team_save', { name: 'Flujo local', global: false });
  const diagramId = saved.resources.find(r => r.name === 'Flujo local' && r.local).id;
  const replay = await call('call_api', { method: 'startRun', payload: { diagramId, order: 'Nueva entrada' } });
  assert.equal(replay.ok, true, JSON.stringify(replay.error));
  const rerun = replay.value.runId;
  assert.equal((await call('wait_run', { runId: rerun })).status, 'succeeded');
  const results = (await call('run_records', { runId: rerun })).records.filter(r => r.kind === 'result');
  assert.equal(results.length, 2);
  for (const result of results) {
    assert.equal(result.summary, '[' + result.agentId + '] Nueva entrada');
    assert.equal(result.supervisor.status, 'unreviewed');
  }
  await call('team_save', { name: 'Flujo compartido', global: true });
  const history = await call('team_history');
  assert.deepEqual(history.map(c => c.id), [done.id, greeting.id]);
  assert.equal((await call('team_select', { id: greeting.id })).status, 'completed');
  assert.equal((await call('team_start', { goal: 'Hola', chatId: greeting.id })).id, greeting.id);
  assert.equal((await call('team_wait')).status, 'completed');
  await call('create_agent', { name: 'Creador', description: 'Prueba de interacción', instructions: 'Consulta el estilo' });
  await call('team_start', { goal: 'Prepara el borrador', mode: 'auto', allowed: ['creador'] });
  const question = await call('team_wait', { timeoutMs: 12000 });
  assert.equal(question.pending[0].text, '¿Qué estilo prefieres?');
  await call('team_control', { action: 'pause' });
  assert.equal((await call('team_status')).status, 'paused');
  await call('team_control', { action: 'resume' });
  await call('team_reply', { questionId: question.pending[0].questionId, text: 'Pixel art' });
  const answered = await call('team_wait', { timeoutMs: 12000 });
  assert.equal(answered.status, 'completed');
  const transcript = (await call('run_records', { runId: answered.rounds[0].runId })).records;
  assert.ok(transcript.some(r => r.kind === 'decision' && r.summary === 'Pixel art'));
  assert.ok(transcript.some(r => r.kind === 'result' && r.summary === 'Borrador listo con el estilo elegido.'));
  await call('team_start', { goal: 'Prefiero los entornos de cobre.', allowed: [] });
  assert.equal((await call('team_wait')).status, 'completed');
  assert.ok((await call('project_recall')).items.some(i => i.kind === 'preference' && i.text.includes('cobre')));
  // R218.1 y R218.2 · el cálculo se resuelve en el motor incluso con agentes disponibles.
  for (const [goal,expected] of [['Calcula (56 + 8) / (6 - 2)',16],['¿Cuánto es el 15 % de 240?',36]]) {
    await call('team_start',{goal,allowed});
    const result = await call('team_wait');
    assert.equal(result.status,'completed');
    assert.equal(result.tokens,0);
    assert.equal(result.coordination,undefined);
    assert.deepEqual(result.rounds,[]);
    assert.ok(result.message.text.endsWith(' = '+expected));
    console.log('Cálculo local',result.message.text,result.tokens,'tokens');
  }
  await call('team_start', { goal: 'Objetivo descartable', allowed });
  assert.equal((await call('team_wait')).status, 'approval');
  assert.equal((await call('team_control', { action: 'cancel' })).status, 'cancelled');
  await call('studio_global');
  assert.ok((await call('studio_overview')).resources.some(r => r.name === 'Flujo compartido'));
  }
  console.log('Avisos de la interfaz', await call('logs', { limit: 5 }));
  console.log('Integración MCP correcta.');
} finally {
  if (child.exitCode === null) child.kill();
  await exited;
  await rm(root, { recursive: true, force: true, maxRetries: 6 });
}
