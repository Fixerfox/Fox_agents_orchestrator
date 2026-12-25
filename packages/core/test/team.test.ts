import { expect, it } from 'vitest';
import { MockAgent, MockDecider, Orchestrator, inheritedRecords, handoffOf, plannerInput, recordContext, recordsOf, teamDiagram, teamPlan, validateDiagram, type RunEvent, type TeamAgent, type TeamChat } from '../src';

const agents: TeamAgent[] = ['a','b'].map(id => ({ id, name: id, description: '', permission: id === 'a' ? 'readonly' : 'auto', skills: [] }));
function conversation(): TeamChat {
  return { schemaVersion: 1, goal: 'Objetivo', id: 'chat', status: 'planning', messages: [], tokens: 0, limits: { mode: 'guided', rounds: 3, depth: 1, allowed: ['a','b'], parallel: 2, tokens: 10000 }, rounds: [] };
}
const plan = (chat: TeamChat, ...tasks: unknown[]) => teamPlan({ action: 'work', important: false, message: 'Plan', tasks }, chat, agents);
const a = { agentId: 'a', task: 'Investiga' };
const b = { agentId: 'b', task: 'Redacta' };
function reports(task: string) {
  return recordsOf([
    { type: 'agent.request', input: { text: '', files: [] }, agentId: 'a', attempt: 2, task: 'Investiga' },
    { type: 'tool.called', tool: 'Read' },
    { type: 'file.produced', path: 'a.txt', change: 'created' },
    { type: 'check.result', label: 'Prueba', detail: 'Error', ok: false },
    { type: 'node.finished', status: 'succeeded', output: { text: 'Bien <handoff>{"requests":["Pregunta a arte"],"outputs":{"password":"abc"},"status":"failed"}</handoff>' } },
  ].map((e,i) => ({ ...e, nodeId: task, runId: 'run', seq: i + (task === 't1' ? 1 : 7) })) as RunEvent[]);
}

it('[R116.1] reconstruye autor, intento, acciones y pruebas desde eventos', () => {
  const r = reports('t1');
  expect(r.map(x => x.kind)).toEqual(['task','action','artifact','validation','result']);
  expect(r[3]).toMatchObject({ schemaVersion: 1, agentId: 'a', attempt: 2, status: 'failed', taskId: 't1', id: 'run:4' });
});

it('[R116.2] separa declaraciones y evidencia, permite texto o JSON inválido', () => {
  expect(handoffOf('Normal')).toBeUndefined();
  expect(handoffOf('<handoff>{</handoff>')).toBeUndefined();
  expect(reports('t1').at(-1)).toMatchObject({ status: 'succeeded', declared: { outputs: { password: '[REDACTED]' } } });
});

it('[R119.1] rechaza ciclos, exceso de profundidad, escalada, exceso de paralelismo y agentes externos', () => {
  const chat = conversation();
  expect(plan(chat,a).approval).toBe(false);
  expect(plan(chat,b).approval).toBe(true);
  for (const tasks of [[a,b,b],[{ ...a, dependsOn: ['t1'] }],[{ ...a, agentId: 'c' }]]) expect(() => plan(chat,...tasks)).toThrow();
  chat.rounds.push({ tasks: plan(chat,a).tasks, status: 'succeeded', records: [] });
  expect(() => plan(chat,{ ...b, parent: 't1' })).toThrow(/permisos/);
  chat.limits.depth = 0;
  expect(() => plan(chat,{ ...a, parent: 't1' })).toThrow(/profundidad/);
});

it('[R117.1] [R119.2] reenvía solicitudes y solo los resultados de la ascendencia, una vez y con presupuesto', () => {
  const chat = conversation();
  chat.rounds.push({ tasks: plan(chat,a,b).tasks, records: [...reports('t1'),...reports('t2')], status: 'succeeded', runId: 'one' });
  chat.rounds.push({ tasks: plan(chat,{ ...a, parent: 't1' }).tasks, records: [], status: 'succeeded', runId: 'two' });
  const task = plan(chat,{ ...b, dependsOn: ['t3','t1'] }).tasks[0]!;
  const records = inheritedRecords(task,chat.rounds);
  const context = recordContext([...records,...records]);
  expect(context).toContain('Pregunta a arte');
  expect(context).not.toContain('t2');
  expect(JSON.parse(context)).toHaveLength(3);
  expect(recordContext(records,100).length).toBeLessThanOrEqual(100);
  expect(plannerInput(chat, agents, 'Proyecto')).toContain('Pregunta a arte');
});

it('[R120.2] convierte dos tandas paralelas en flujo válido sin respuestas', () => {
  const chat = conversation();
  for (const runId of ['uno','dos']) chat.rounds.push({ runId, status: 'succeeded', tasks: plan(chat,a,b).tasks, records: reports('t1') });
  const diagram = teamDiagram('flow','Flujo',chat.rounds);
  expect(validateDiagram(diagram)).toEqual([]);
  expect(diagram.nodes).toHaveLength(6);
  expect(JSON.stringify(diagram)).not.toContain('Pregunta a arte');
});

it('[R125.3] conversar no requiere catálogo, no ejecuta tareas y no equivale a certificar una entrega', () => {
  const chat = conversation();
  chat.limits.allowed = [];
  const answer = { action: 'answer', message: 'Podrías organizarlo por temas.' };
  expect(teamPlan(answer, chat, [])).toEqual({ ...answer, tasks: [], approval: false });
  expect(() => teamPlan({ ...answer, tasks: [a] }, chat, [])).toThrow();
  expect(() => teamPlan({ ...answer, action: 'finish' }, chat, [])).toThrow();
  chat.rounds.push({ status: 'succeeded', tasks: [], records: [] });
  expect(() => teamPlan(answer, chat, [])).toThrow();
});

it('[R125.4] las dependencias de otros encargos solo admiten resultados completados y conservan sus identificadores', () => {
  const chat = conversation();
  chat.rounds.push({ tasks: plan(chat, a).tasks, records: reports('t1'), status: 'succeeded' });
  chat.rounds.push({ tasks: plan(chat, b).tasks, records: [], status: 'cancelled' });
  chat.rounds.push({ tasks: plan(chat, b).tasks, records: [], status: 'succeeded', verification: { status: 'unmet', detail: 'Error' } });
  chat.turnStart = 3;
  chat.limits.rounds = 1;
  const input = JSON.parse(plannerInput(chat, agents, 'Proyecto'));
  expect(input.tasks).toEqual([]);
  expect(input.previousTasks).toMatchObject([{ id: 't1' }]);
  expect(input.records).toContainEqual(expect.objectContaining({ kind: 'result', taskId: 't1' }));
  expect(() => teamPlan({ action: 'finish', message: 'Listo' }, chat, agents)).toThrow();
  for (const id of ['t2', 't3']) expect(() => plan(chat, { ...b, dependsOn: [id] })).toThrow();
  const tasks = plan(chat, { ...b, dependsOn: ['t1'] }).tasks;
  expect(tasks).toMatchObject([{ id: 't4', dependsOn: ['t1'] }]);
  chat.rounds.push({ tasks, records: [], status: 'succeeded' });
  expect(() => plan(chat, a)).toThrow();
});

it('[R122.5] el flujo exportado y el chat combinan los mismos dos resultados sin convocar al especialista ajeno', async () => {
  const chat = conversation();
  const members: TeamAgent[] = ['sonido','arsenal','fortaleza','balance'].map(id => ({ id, name: id, description: '', permission: 'readonly', skills: [] }));
  chat.limits.allowed = members.map(m => m.id);
  const propose = (tasks: unknown[]) => teamPlan({ action: 'work', message: 'Plan', tasks }, chat, members).tasks;
  const adapter = new MockAgent({
    arsenal: { latencyMs: 20, output: 'ATAQUE=90' },
    fortaleza: { latencyMs: 20, output: 'DEFENSA=86' },
    balance: { output: req => {
      const data = [req.task, req.input.text].join(' ');
      return String(3 * Number(/ATAQUE=(\d+)/.exec(data)?.[1]) + 2 * Number(/DEFENSA=(\d+)/.exec(data)?.[1]));
    } },
  });
  const orch = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() });
  const run = async (tasks: ReturnType<typeof propose>) => {
    const round = { status: 'running', tasks, records: [] };
    const result = await orch.start(teamDiagram('wave','Tanda',chat.rounds,round), 'Calcula').result;
    chat.rounds.push({ ...round, runId: result.runId, status: result.status, records: recordsOf(result.events) });
    return result;
  };
  await run(propose([{ agentId: 'arsenal', task: 'Ataque' }, { agentId: 'fortaleza', task: 'Defensa' }]));
  const synthesized = await run(propose([{ agentId: 'balance', task: 'Combina', dependsOn: ['t1','t2'] }]));
  const flow = await orch.start(teamDiagram('replay','Combate',chat.rounds), 'Calcula').result;
  expect(adapter.maxActive).toBe(2);
  expect(adapter.callsOf('sonido')).toHaveLength(0);
  expect(synthesized.output?.text).toBe('442');
  expect(flow.output?.text).toBe('442');
});

it('[R127.1] [R127.2] solo entrega campos elegidos y no recupera descartados en el siguiente salto', () => {
  const chat = conversation();
  const tasks = plan(chat, a, b).tasks;
  const records = [...reports('t1'), ...reports('t2')];
  const record = records.find(r => r.kind === 'result' && r.taskId === 't1')!;
  record.declared = { outputs: { units: 37, batch: 'LIMA-427', big: 'z'.repeat(8500) }, issues: ['privado'] };
  record.supervisor = { status: 'reviewed', messages: [{ seq: 5, text: 'LIMA-427', decisions: ['privado'] }],
    alerts: [{ seq: 4, rule: 'privado', detail: 'LIMA-427', evidence: ['privado'], level: 'high', confirmed: false }] };
  chat.rounds.push({ tasks, records, status: 'succeeded', runId: 'uno' });
  const picked = plan(chat, { ...b, inputs: [{ taskId: 't1', outputs: ['units'] }] }).tasks[0]!;
  expect(() => plan(chat, { ...b, inputs: [{ taskId: 't1', outputs: ['big'] }] })).toThrow(/presupuesto/);
  expect(picked.dependsOn).toEqual(['t1']);
  expect(JSON.parse(picked.received!)).toMatchObject([{ taskId: 't1', declared: { outputs: { units: 37 } }, supervisor: { status: 'reviewed', messages: [], alerts: [{ level: 'high', confirmed: false, evidence: [] }] } }]);
  expect(picked.received).not.toMatch(/t2|a\.txt|LIMA-427|privado/);
  for (const inputs of [[{ taskId: 't2', outputs: ['ausente'] }], [{ taskId: 't1', outputs: ['constructor'] }], [{ taskId: 't4' }]]) {
    expect(() => plan(chat, { ...a, inputs })).toThrow();
  }
  chat.rounds.push({ tasks: [picked], status: 'succeeded', runId: 'dos', records: reports('t3') });
  const third = plan(chat, { ...a, dependsOn: ['t3'] }).tasks[0]!;
  expect(third.received).not.toMatch(/LIMA-427|privado/);
  expect(JSON.stringify(teamDiagram('flujo', 'Guardado', chat.rounds))).not.toContain('units');
});

it('[R128.1] [R128.3] [R128.4] exige el MCP asignado y pide revisar toda especialización temporal', () => {
  const chat = conversation();
  const available = [{ ...agents[0]!, mcp: ['inventario'] }, agents[1]!];
  const choose = (task: object) => teamPlan({ action: 'work', important: false, message: 'Consultar', tasks: [{ ...task, requiredMcp: 'inventario' }] }, chat, available);
  expect(() => choose(b)).toThrow(/MCP habilitado/);
  expect(choose(a).approval).toBe(true);
  chat.limits.mode = 'auto';
  const temp = choose({ ...a, temporary: { name: 'Auditor', instructions: 'Comprueba el total' } });
  expect(temp.approval).toBe(true);
  expect(() => choose({ ...a, temporary: { name: 'Auditor', instructions: 'sk-' + 'a'.repeat(30) } })).toThrow();
  const round = { status: 'succeeded', tasks: temp.tasks, records: [], runId: 'uno' };
  const flow = teamDiagram('vivo', 'Prueba', [round], round);
  expect(flow.nodes[1]?.extra?.mcpIds).toEqual(['inventario']);
  expect(() => teamDiagram('guardado','Flujo',[round])).toThrow(/permanente/);
});

it('[R132.1][R132.2] combina modelos por dificultad en paralelo sin alterar las fichas y conserva los nodos al guardar', () => {
  const chat = conversation();
  const catalog = agents.map(x => ({ ...x, engine: 'codex', model: 'codex-default' }));
  chat.limits.simpleModel = 'gpt-5.4-mini';
  chat.limits.complexModel = 'gpt-5.4';
  const work = (...tasks: unknown[]) => teamPlan({ action: 'work', tasks, message: 'Dos tareas' }, chat, catalog);
  const simple = { ...a, difficulty: 'simple', rationale: 'Extracción literal' };
  const hard = { ...b, difficulty: 'complex', rationale: 'Cruzar restricciones' };
  const { tasks } = work(simple, hard);
  expect(tasks.map(t => t.profile?.model)).toEqual(['gpt-5.4-mini', 'gpt-5.4']);
  expect(catalog[0]?.model).toBe('codex-default');
  const round = { status: 'succeeded', tasks, runId: 'r', records: [] };
  for (const live of [round, undefined]) {
    const diagram = teamDiagram('d', 'Dos', [round], live);
    expect(diagram.nodes.filter(n => n.kind === 'agent').map(n => n.model)).toEqual(['gpt-5.4-mini','gpt-5.4']);
    expect(diagram.edges.filter(e => e.from === 'entry')).toHaveLength(2);
  }
  expect(() => work({ ...simple, model: 'claude-haiku-5-5' })).toThrow(/Modelo/);
  expect(() => work({ ...simple, difficulty: 'imposible' })).toThrow(/Dificultad/);
  delete chat.limits.simpleModel;
  expect(() => work({ ...simple, model: 'gpt-5.4-mini' })).toThrow(/Modelo/);
  catalog[1]!.model = 'gpt-5.4-mini';
  expect(work({ ...simple, model: 'gpt-5.4-mini' }).tasks[0]?.model).toBe('gpt-5.4-mini');
  expect(work({ ...simple, temporary: { name: 'Lector', instructions: 'Evalúa' } }).approval).toBe(true);
  expect(teamPlan({ action: 'answer', message: '126' }, chat, catalog).tasks).toEqual([]);
});

it('[R213.5] [R213.4] [R206.4] [R132.3] requiere un revisor independiente, conserva la entrega dirigida y plantea desacuerdos', () => {
  const chat = conversation();
  chat.rounds.push({ status: 'succeeded', runId: 'r', records: reports('t1'), tasks: plan(chat, a).tasks });
  const review = { ...b, reviewOf: 't1', task: 'Contrasta', inputs: [{ taskId: 't1', outputs: ['units'] }] };
  chat.rounds[0]!.records.at(-1)!.declared = { outputs: { units: 7, private: 'OCULTO' } };
  expect(() => plan(chat, review)).toThrow(/opinión/);
  expect(() => plan(chat, { ...review, agentId: 'a' })).toThrow(/opinión/);
  const catalog = agents.map(t => ({ ...t, permission: 'readonly' as const }));
  const { tasks } = teamPlan({ action: 'work', tasks: [review], message: 'Contraste' }, chat, catalog);
  expect(tasks[0]?.received).toContain('units');
  expect(tasks[0]?.received).not.toContain('OCULTO');
  const records = reports('t2');
  records.at(-1)!.declared = { issues: ['Unidades sin confirmar'] };
  chat.rounds.push({ status: 'succeeded', records, tasks });
  const end = { action: 'finish', message: 'Listo' };
  expect(JSON.parse(plannerInput(chat, agents, '')).reviewGuidance).toContain('datos verificados');
  const exact = { ...end, message:'{"units":7}', separateResolution:true };
  expect(teamPlan({...exact,resolution:'Recuento confirmado'},chat,agents)).toMatchObject({
    action:'finish',message:exact.message,reviewNote:'Recuento confirmado',
  });
  expect(teamPlan(exact,chat,agents).action).toBe('ask');
  const blocked = teamPlan(end, chat, agents);
  expect(blocked.action).toBe('ask');
  expect(blocked.message).toContain('Resumen provisional');
  expect(blocked.message).toContain('Unidades sin confirmar');
  expect(blocked.message).not.toContain('OCULTO');
  records.at(-1)!.declared = { issues: ['x'.repeat(10000), {}, 'otra', 'cuarta'] };
  const bounded = teamPlan(end, chat, agents);
  expect(bounded.message.length).toBeLessThan(5000);
  expect(bounded.message).not.toContain('cuarta');
  expect(teamPlan({ ...end, resolution: 'Recuento confirmado' }, chat, agents).message).toContain('Recuento confirmado');
});

it('[R132.4] impide perder el MCP, elevar permisos, repetir el intento o volver a ejecutar efectos sin aprobación', () => {
  const chat = conversation();
  chat.limits.mode = 'auto';
  const catalog = agents.map(t => ({ ...t, mcp: ['inventario'] }));
  const choose = (item: object) => teamPlan({ action: 'work', tasks: [item], message: 'Cambio' }, chat, catalog);
  const original = { ...a, requiredMcp: 'inventario' };
  chat.rounds.push({ runId: 'r', status: 'failed', records: reports('t1'), tasks: choose(original).tasks });
  const retry = { ...original, retryOf: 't1', rationale: 'Otro origen' };
  expect(() => choose(retry)).toThrow(/repite/);
  expect(() => choose({ ...retry, agentId: 'b' })).toThrow(/permisos/);
  expect(() => choose({ ...retry, requiredMcp: undefined })).toThrow(/MCP/);
  expect(() => choose(a)).toThrow(/fallida/);
  expect(choose({ ...retry, task: 'Verifica antes de repetir' }).approval).toBe(true);
  expect(() => teamDiagram('d','D',chat.rounds)).toThrow(/fallidas/);
});

it('[R132.4] una sustitución no puede ampliar los campos de una entrega ni borrar su selección', () => {
  const chat = conversation();
  const records = reports('t1');
  records.at(-1)!.declared = { outputs: { units: 7, private: 'OCULTO' } };
  chat.rounds.push({ status: 'succeeded', records, tasks: plan(chat, a).tasks });
  const selected = plan(chat, { ...a, inputs: [{ taskId: 't1', outputs: ['units'] }] });
  chat.rounds.push({ status: 'failed', records: [], tasks: selected.tasks });
  const change = { ...a, task: 'Contrastar', retryOf: 't2', rationale: 'Nuevo cálculo' };
  const retry = plan(chat, change);
  expect(retry.approval).toBe(true);
  expect(retry.tasks[0]?.received).toContain('units');
  expect(retry.tasks[0]?.received).not.toContain('OCULTO');
  expect(() => plan(chat, { ...change, inputs: [{ taskId: 't1' }] })).toThrow(/restringida/);
});

it('[R136.4] evita trabajo duplicado sin bloquear tareas distintas en paralelo', () => {
  expect(() => plan(conversation(), a, a)).toThrow(/duplicada/);
  expect(plan(conversation(), a, { ...a, task: 'Contrasta' }).tasks).toHaveLength(2);
});

it('[R140.1] [R140.3] compacta solo la vista sin perder resultados, correcciones ni evidencias', () => {
  const chat = conversation();
  chat.goal = 'Analiza el inventario de diciembre';
  chat.messages.push({ by: 'user', text: chat.goal }, { by: 'user', text: 'Incluye incidencias' });
  const first = plan(chat, a).tasks;
  const records = recordsOf([{ type: 'agent.request', agentId: 'a', nodeId: 't1', attempt: 1, input: { text: '', files: [] }, runId: 'private-run', seq: 0, ts: '' } as RunEvent, { type: 'node.finished', status: 'succeeded', output: { text: '<handoff>{"summary":"Recuento validado","outputs":{"units":37}}</handoff>', files: [] }, nodeId: 't1', runId: 'private-run', seq: 1, ts: '' } as RunEvent]);
  chat.rounds.push({ status: 'succeeded', tasks: first, records });
  const before = JSON.stringify(chat);
  const input = plannerInput(chat, agents, 'Proyecto');
  expect(input.split(chat.goal)).toHaveLength(2);
  expect(input).toContain('Incluye incidencias');
  expect(input).toContain('Recuento validado');
  expect(input).not.toContain('private-run');
  const tasks = plan(chat, { agentId: 'b', task: 'Valida', dependsOn: ['t1'] }).tasks;
  const diagram = teamDiagram('d','D',chat.rounds,{ tasks, records: [], status: 'running' });
  expect(diagram.nodes[1]?.task).toContain('units');
  expect(diagram.nodes[1]?.task).not.toContain('private-run');
  expect(tasks[0]?.received).toContain('private-run');
  expect(JSON.stringify(chat)).toBe(before);
});

it('[R142.1] [R142.3] reutiliza una entrega verificada sin repetir el relato ni impedir una corrección', () => {
  const chat = conversation();
  const result = reports('t1').at(-1)!;
  result.declared = { outputs: { units: 7 } };
  result.supervisor = { status: 'reviewed', alerts: [], messages: [] };
  chat.rounds.push({ status: 'succeeded', tasks: plan(chat, a).tasks, records: [result], verification: { status: 'met', detail: '' } });
  chat.messages.push({ by: 'planner', text: 'Narración anterior', round: 0 });
  const input = plannerInput(chat, agents, '');
  expect(input).not.toContain('Narración anterior');
  expect(input).toContain('units');
  expect(() => plan(chat, a)).toThrow(/Ya se verificó t1/);
  expect(plan(chat, { ...a, repeatReason: 'Cambio de inventario' }).tasks[0]?.rationale).toBe('Cambio de inventario');
  expect(plan(chat, { ...a, dependsOn: ['t1'] }).tasks).toHaveLength(1);
  result.declared['issues'] = ['Duda pendiente'];
  expect(plan(chat, a).tasks).toHaveLength(1);
  delete result.declared['issues'];
  chat.messages.push({ by: 'user', text: 'Repite ahora' });
  expect(plan(chat, a).tasks).toHaveLength(1);
});

it('[R142.1] el historial voluminoso deja espacio para los nuevos resultados', () => {
  const chat = conversation();
  for (let i = 1; i <= 8; i++) {
    const result = reports('t' + i).at(-1)!;
    result.id = 'id' + i;
    result.declared = { outputs: { value: 'x'.repeat(5000) } };
    chat.rounds.push({ status: 'succeeded', tasks: plan(chat, a).tasks, records: [result] });
    chat.turnStart = i;
  }
  const fresh = reports('t9').at(-1)!;
  fresh.id = 'fresh';
  fresh.declared = { outputs: { value: 'Y'.repeat(4000) } };
  chat.rounds.push({ status: 'succeeded', tasks: plan(chat, b).tasks, records: [fresh] });
  const ctx = JSON.parse(plannerInput(chat, agents, ''));
  expect(ctx.records.at(-1).declared.outputs.value).toBe('Y'.repeat(4000));
  expect(ctx.previousTasks).toHaveLength(8);
});

it('[R148.1] [R148.2] detecta repetición no consecutiva y respeta cifras y rutas', () => {
  const chat = conversation();
  for (const task of ['Revisa A/1', 'Investiga']) {
    const tasks = plan(chat, { ...a, task }).tasks;
    const result = reports(tasks[0]!.id).at(-1)!;
    result.declared = {};
    result.supervisor = { status: 'reviewed', alerts: [], messages: [] };
    chat.messages.push({ by: 'planner', text: task, round: chat.rounds.length });
    chat.rounds.push({ tasks, records: [result], status: 'succeeded', verification: { status: 'met', detail: '' } });
  }
  expect(() => plan(chat, { ...a, task: 'Por favor, revisa A/1' })).toThrow(/Ya se verificó/);
  for (const task of ['Revisa A/2', 'Revisa a/1', 'No revises A/1']) expect(plan(chat, { ...a, task }).tasks).toHaveLength(1);
});

it('[R180.1] [R180.2] conserva salidas, alertas y reservas en la proyección sin alterar el registro', () => {
  const chat = conversation();
  const records = reports('t1');
  const result = records.at(-1)!;
  result.attempt = 1;
  result.summary = '';
  result.declared = { outputs: { a: 0, b: false }, issues: ['Pendiente'] };
  result.supervisor = { status: 'reviewed', messages: [], alerts: [] };
  chat.rounds.push({ status: 'succeeded', tasks: plan(chat,a).tasks, records });
  const raw = JSON.stringify(records);
  const projected = () => JSON.parse(plannerInput(chat,agents,'')).records.find((r: { kind: string }) => r.kind === 'result');
  expect(projected()).toMatchObject({ taskId: 't1', declared: result.declared, supervisor: { status: 'reviewed' } });
  expect(projected().supervisor).not.toHaveProperty('messages');
  expect(JSON.stringify(records)).toBe(raw);
  result.supervisor.alerts.push({ seq: 4, level: 'high', detail: 'Riesgo', rule: 'review', evidence: ['prueba'] });
  expect(projected().supervisor.alerts).toEqual(result.supervisor.alerts);
});

it('[R187.2] evita duplicar una entrega pendiente del coordinador y excluye el cotejo privado del traspaso', () => {
  const chat = conversation();
  const result = reports('t1').at(-1)!;
  delete result.supervisor;
  result.data = { coordinated: true, privateMatch: true };
  result.declared = { outputs: { units: 7 } };
  chat.rounds.push({ status: 'succeeded', tasks: plan(chat, a).tasks, records: [result],
    verification: { by: 'planner', status: 'unverified', detail: '' } });
  chat.messages.push({ by: 'planner', text: 'Plan', round: 0 });
  expect(() => plan(chat, a)).toThrow(/Ya se entregó t1/);
  const dependent = plan(chat, { ...a, dependsOn: ['t1'] }).tasks[0]!;
  expect(dependent.received).not.toContain('privateMatch');
  expect(plannerInput(chat, agents, '')).toContain('privateMatch');
});

it('[R194.1] el prefijo permanece estable tras nuevas indicaciones y preserva el orden', () => {
  const chat = conversation();
  const first = plannerInput(chat, agents, 'Proyecto');
  chat.messages.push({ by: 'user', text: 'Cambio' });
  const next = plannerInput(chat, agents, 'Proyecto');
  expect(next.startsWith(first.split('"messages"')[0]!)).toBe(true);
  expect(Object.keys(JSON.parse(next)).slice(0,4)).toEqual(['agents','limits','goal','context']);
  expect(JSON.parse(next).messages).toEqual(chat.messages);
  expect(JSON.parse(next).agents).toEqual(agents);
});

it('[R195.2] recupera el contrato auditado sin borrar alertas ni alterar las entregas', () => {
  const chat = conversation();
  const source = reports('t1').at(-1)!;
  const audit = reports('t2').at(-1)!;
  audit.id = 'audit:1';
  const data = 'A'.repeat(7100);
  const verdict = 'B'.repeat(9000);
  source.declared = { outputs: { data, keep: 42 }, issues: ['Aviso'] };
  audit.declared = { outputs: { verdict } };
  chat.rounds.push({ status: 'succeeded', tasks: plan(chat,a).tasks, records: [source] });
  const task = { ...chat.rounds[0]!.tasks[0]!, id:'t2', reviewOf:'t1', inputs:[{taskId:'t1',outputs:['data']}],
    received: JSON.stringify([source]) };
  chat.rounds.push({ status:'succeeded', tasks:[task], records:[audit] });
  const before = JSON.stringify(chat);
  const project = () => JSON.parse(plannerInput(chat, agents, '')).records;
  const view = project();
  expect(view[0]).toMatchObject({ consumedOutputs:['data'], declared:{ outputs:{ keep:42 }, issues:['Aviso'] } });
  expect(view[1].declared.outputs.verdict).toBe(verdict);
  expect(JSON.stringify(view).length).toBeLessThanOrEqual(16000);
  expect(JSON.stringify(chat)).toBe(before);
  task.received = task.received.replace('AAAA', 'ZZZZ');
  expect(project()[0].declared.outputs.data).toBe(data);
  expect(project()[1].truncated).toBe(true);
  task.received = '[]';
  expect(project()[0].declared.outputs.data).toBe(data);
  expect(project()[1].truncated).toBe(true);
});

it('[R198.1] valida tipos sin convertir valores y evita el cierre con contrato incumplido', () => {
  const chat = conversation();
  expect(() => plan(chat,{ ...a,outputTypes:{ amount:'money' } })).toThrow(/tipo/);
  const tasks = plan(chat,{ ...a,outputTypes:{ amount:'integer', ready:'boolean' } }).tasks;
  const events: RunEvent[] = [
    { type:'agent.request',input:{text:'',files:[]},nodeId:'t1',agentId:'a',attempt:1,runId:'r',seq:1,ts:'now' },
    { type:'node.finished',nodeId:'t1',runId:'r',seq:2,ts:'now',status:'succeeded',output:{ files:[],text:'<handoff>{"outputs":{"amount":"4","ready":false}}</handoff>' } },
  ];
  const records = recordsOf(events,tasks);
  expect(records.at(-1)?.data?.['contractErrors']).toEqual(['amount']);
  expect(records.at(-1)?.declared?.['outputs']).toEqual({amount:'4',ready:false});
  chat.rounds.push({status:'succeeded',tasks,records});
  expect(teamPlan({action:'finish',message:'Listo'},chat,agents).action).toBe('ask');
  expect(recordsOf(events).at(-1)?.declared).not.toHaveProperty('issues');
});

it('[R199.1] conserva riesgos, verificaciones externas y defectos por separado', () => {
  const declared = handoffOf('<handoff>{"risks":["Carga"],"pending":["Lector"],"issues":["No abre"]}</handoff>');
  expect(declared).toEqual({risks:['Carga'],pending:['Lector'],issues:['No abre']});
  const result = reports('t1').at(-1)!;
  result.declared = {...declared,outputs:{large:'x'.repeat(2000)}};
  expect(JSON.parse(recordContext([result],650))[0].declared).toMatchObject(declared!);
});

it('[R210.1] infiere solo campos seleccionados del siguiente paso sin sustituir el contrato explícito', () => {
  const next = [{action:'work',requires:{t1:{n:'integer'}},tasks:[{inputs:[{taskId:'t1',outputs:['n']}]}]}];
  const base = {action:'work',message:'Plan',tasks:[a],next};
  expect(teamPlan(base,conversation(),agents).tasks[0]?.outputTypes).toEqual({n:'integer'});
  expect(teamPlan({...base,tasks:[{...a,outputTypes:{other:'number'}}]},conversation(),agents)
    .tasks[0]?.outputTypes).toEqual({other:'number'});
  next[0]!.tasks[0]!.inputs[0]!.outputs = ['other'];
  expect(teamPlan(base,conversation(),agents).tasks[0]?.outputTypes).toBeUndefined();
});

it('[R213.1] impide repetir el mismo contraste sin motivo y permite una revisión justificada', () => {
  const chat = conversation();
  const result = reports('t1').at(-1)!;
  result.declared = { outputs: { units: 7 } };
  chat.rounds.push({status:'succeeded',tasks:plan(chat,b).tasks,records:[result]});
  const review = {...a,reviewOf:'t1',task:'Contrasta'};
  const checked = reports('t2').at(-1)!;
  checked.declared = { outputs:{ok:true} };
  checked.supervisor = {status:'reviewed',alerts:[],messages:[]};
  chat.rounds.push({status:'succeeded',tasks:plan(chat,review).tasks,records:[checked],verification:{status:'met',detail:''}});
  chat.messages.push({by:'planner',text:'Contraste',round:1});
  expect(() => plan(chat,review)).toThrow(/Ya se verificó/);
  expect(plan(chat,{...review,repeatReason:'Cambio de evidencia'}).tasks[0]?.reviewOf).toBe('t1');
});

it('[R214.1] acota las capacidades adicionales y separa riesgo de disponibilidad por turno', () => {
  const chat = conversation();
  const author = {...agents[1]!,skills:['shared'],mcp:['base']};
  const auditor = {...agents[0]!,skills:['shared','units'],mcp:['base','catalog']};
  const team = [author,auditor,{...auditor,id:'external'}];
  const result = reports('t1').at(-1)!;
  result.declared = {issues:['discrepancia']};
  chat.rounds.push({status:'succeeded',records:[result],tasks:[{...plan(chat,b).tasks[0]!,profile:author}]});
  const options = () => JSON.parse(plannerInput(chat,team,'')).reviewOptions;
  expect(options()).toEqual([{taskId:'t1',risk:true,checks:[],extra:[{agentId:'a',skill:'units',mcp:'catalog'}]}]);
  chat.limits.allowed.push('external');
  team[2]!.permission = 'auto';
  expect(options()[0].extra).toHaveLength(1);
  result.declared = {};
  auditor.skills.pop();
  auditor.mcp.pop();
  expect(options()).toBeUndefined();
  result.declared = {questions:['pendiente']};
  chat.turnStart = 1;
  expect(options()).toBeUndefined();
});

it('[R214.2] comprueba la skill de cada revisión antes del despacho', () => {
  const chat = conversation();
  chat.rounds.push({status:'succeeded',records:reports('t1'),tasks:plan(chat,b).tasks});
  const task = {...a,reviewOf:'t1',requiredSkill:'units'};
  expect(() => plan(chat,task)).toThrow(/skill/);
  const team = [{...agents[0]!,skills:['units']},agents[1]!];
  const review = teamPlan({action:'work',message:'Validar',tasks:[task]},chat,team);
  expect(review.tasks[0]?.requiredSkill).toBe('units');
  const round = {status:'succeeded' as const,runId:'second',tasks:review.tasks,records:[]};
  for (const diagram of [teamDiagram('check','Check',chat.rounds,round),teamDiagram('check','Check',[round])])
    expect(diagram.nodes[1]).toMatchObject({extra:{skillIds:['units'],required:{skillIds:['units']}}});
  chat.rounds.push({...round,status:'failed'});
  const retry = {...task,retryOf:'t2',task:'Recalcular',rationale:'Otro método'};
  const recover = (requiredSkill?: string) => teamPlan({action:'work',message:'Validar',tasks:[{...retry,requiredSkill}]},chat,team);
  expect(() => recover()).toThrow(/skill/);
  expect(recover('units').tasks[0]?.requiredSkill).toBe('units');
});
