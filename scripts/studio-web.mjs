import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import electron from 'electron';

const profiles = [
  ['Diseno', 'Diseño visual y CSS responsive', 'Crea solo estilos.css. Entrega outputs.css con la ruta y las clases.'],
  ['Calculo', 'Motor de precios y validación de plazas en JavaScript', 'Crea solo motor.js. Entrega outputs.api con la ruta y la firma de la función.'],
  ['Integracion', 'Integración de HTML accesible y eventos DOM', 'Crea solo index.html y app.js. Usa los dos contratos recibidos. Entrega outputs.web con las rutas.'],
  ['Auditoria', 'QA independiente de interfaces y cálculos', 'Lee los cuatro archivos, contrasta requisitos y calcula casos límite. Entrega outputs.veredicto y declara issues. No afirmes que abriste el navegador.'],
  ['Traduccion', 'Traducción al japonés', 'Traduce al japonés.'],
];
const brief = 'Crea una web local en español de reservas de talleres, llamada Oficio. Diseño editorial cuidado y adaptable a 390 y 1440 px, sin dependencias ni recursos externos. Muestra tres fichas estáticas con data-taller="barro", "tinta" y "luz". Cada ficha tiene etiqueta y un input numérico min=0, max igual a las plazas, valor inicial 0. Precios por plaza y cupos respectivos: Barro 19,95 € (3), Tinta 12,50 € (5), Luz 8,25 € (2). Descuento del 10% desde cuatro plazas en conjunto. Redondea el descuento al céntimo, mitades hacia arriba. Actualiza en input y limita cantidades al cupo. Muestra el total visible en euros en #total con data-cents entero y dos decimales visibles. Buscador input#buscar por nombre sin distinguir mayúsculas que oculta fichas sin alterar la reserva. Botón #reiniciar limpia todo. Usa estilos.css, motor.js, index.html y app.js con rutas relativas. Incluye viewport y etiquetas accesibles. Sin peticiones de red ni servidor.';
const goal = 'Entrega la web funcional del contexto. Delega en paralelo el diseño CSS y el motor de cálculo a especialistas distintos. Después otro especialista integrará sus dos contratos mediante inputs. Por último exige una revisión independiente de solo lectura con reviewOf sobre la integración. Transfiere css de diseño y api de cálculo al integrador mediante inputs. El integrador entrega web y la auditoría veredicto. Los totales visibles llevan dos decimales. Informa de riesgos y pendientes.';

export function checkTeam(chat) {
  assert.equal(chat.status, 'completed');
  const ids = new Map();
  for (const round of chat.rounds) {
    assert.equal(round.status, 'succeeded');
    assert.equal(round.verification?.status, 'met');
    for (const task of round.tasks) {
      const result = round.records.find(r => r.kind === 'result' && r.taskId === task.id);
      if (round.verification.by === 'planner') {
        assert.equal(chat.usage?.supervisor, undefined);
        assert.equal(result.data?.coordinated, true);
        assert.equal(result.status, 'succeeded');
        assert.equal(result.supervisor, undefined);
      } else {
        assert.equal(result?.supervisor?.status, 'reviewed');
        assert.ok(!result.supervisor.alerts.some(a => a.confirmed || a.level === 'high'));
      }
      assert.ok(!result.declared?.issues?.length);
      assert.ok(!ids.has(task.agentId));
      ids.set(task.agentId, { round, task, outputs: result.declared?.outputs });
    }
  }
  assert.deepEqual([...ids.keys()].sort(), ['auditoria','calculo','diseno','integracion']);
  assert.equal(ids.get('diseno').round, ids.get('calculo').round);
  const integration = ids.get('integracion');
  const received = JSON.parse(integration.task.received);
  for (const [agent, key] of [['diseno','css'],['calculo','api']]) {
    const source = ids.get(agent);
    assert.ok(source.outputs?.[key]);
    assert.deepEqual(received.find(r => r.kind === 'result' && r.taskId === source.task.id)?.declared?.outputs?.[key], source.outputs[key]);
  }
  assert.ok(integration.outputs?.web);
  assert.equal(ids.get('auditoria').task.reviewOf, integration.task.id);
  assert.ok(ids.get('auditoria').outputs?.veredicto);
}

export function reportOf(chat, ms) {
  const cached = Object.values(chat.usage ?? {}).reduce((s,v) => s + (v.cachedTokens ?? 0), 0);
  const attempts = chat.rounds.flatMap(r => r.tasks.map(t => r.activity?.[t.id]?.attempt));
  const retries = attempts.every(n => Number.isInteger(n) && n > 0) ? attempts.reduce((a,n) => a+n-1,0) : undefined;
  const tasks = chat.rounds.flatMap(r => r.tasks);
  const assessment = { corrections: tasks.filter(t => t.followUpKind === 'correction').length,
    repeats: tasks.filter(t => t.followUpKind === 'repeat').length, resumedAgents: tasks.filter(t => t.resumed).length };
  return { ms, assessment, coordination:chat.coordination, retries, status: chat.status, tokens: chat.tokens, cached, uncachedAndOutput: chat.tokens - cached,
    usage: chat.usage, rounds: chat.rounds.map(r => ({ agents: r.tasks.map(t => t.agentId), verification: r.verification, status: r.status,
      reviews: r.records.filter(x => x.kind === 'result').map(x => x.supervisor ?? (x.data?.coordinated && x.status === 'succeeded' ? { status: 'coordinated', alerts: [] } : null)) })) };
}

export function retryOf(state, count) {
  const q = state.pending?.[0];
  if (!count && state.pending?.length === 1 && q.kind === 'unfinished' && q.options?.includes('Repetir el paso'))
    return { chatId: state.id, questionId: q.questionId, text: 'Repetir el paso' };
}

export async function testWeb(call, project) {
  const base = resolve('out/web');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, 'oficio-'));
  console.log('Resultados', dir);
  const api = async (method, payload) => {
    const r = await call('call_api', { method, payload });
    assert.ok(r.ok, JSON.stringify(r.error));
    return r.value;
  };
  const allowed = [];
  for (const [name, description, instructions] of profiles) {
    const { id } = await call('create_agent', { name, description, instructions: instructions + ' Termina con <handoff>{"outputs":{...},"issues":[]}</handoff>.', model: 'codex-default' });
    const agent = (await api('listAgents')).find(a => a.id === id);
    await api('saveAgent', { ...agent, permissions: allowed.length < 3 ? 'auto' : 'readonly' });
    allowed.push(id);
  }
  await call('team_context', { scope: 'project', text: brief });
  const start = Date.now();
  let state = await call('team_start', { goal, allowed, mode: 'auto', parallel: 2, rounds: 4 });
  const interventions = [];
  while (Date.now() - start < 900000) {
    if (state.pending?.length) {
      const reply = retryOf(state, interventions.length);
      const entry = { ms: Date.now() - start, tokens: state.tokens, usage: state.usage,
        round: state.rounds.length, questions: state.pending, retry: !!reply };
      interventions.push(entry);
      await writeFile(join(dir, 'intervenciones.json'), JSON.stringify(interventions, null, 2));
      console.log('Intervención', entry);
      if (!reply) break;
      state = await call('team_reply', reply);
      continue;
    }
    if (!['planning','running'].includes(state.status)) break;
    state = await call('team_wait', { timeoutMs: 20000 });
  }
  if (['approval','planning','running','question'].includes(state.status)) await call('team_control', { action: 'cancel' });
  const { chat } = await api('studio', { action: 'team' });
  const report = reportOf(chat, Date.now() - start);
  report.interventions = interventions;
  report.stop = state.pending?.length ? 'Intervención requerida' : state.status;
  try {
    for (const file of ['index.html','estilos.css','motor.js','app.js']) {
      const src = join(project, file);
      const stat = await lstat(src).catch(() => undefined);
      if (stat?.isFile() && stat.nlink === 1 && stat.size < 500000) await writeFile(join(dir, file), await readFile(src));
    }
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const proc = spawn(electron, ['scripts/web-browser.cjs', dir], { env, stdio: 'inherit', timeout: 45000 });
    const [exit] = await once(proc, 'exit');
    report.browser = exit === 0;
    checkTeam(chat);
    assert.equal(exit, 0, 'Fallo en el navegador');
    report.passed = true;
  } catch (error) {
    report.passed = false;
    report.error = error.message;
    throw error;
  } finally {
    await writeFile(join(dir, 'informe.json'), JSON.stringify(report, null, 2));
    console.log(dir, report);
  }
}
