import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const { checkTeam, reportOf, retryOf } = await import(pathToFileURL(join(__dirname, '../../../scripts/studio-web.mjs')).href);

function scenario() {
  const round = (agentIds: string[]) => ({
    status: 'succeeded', verification: { status: 'met' },
    tasks: agentIds.map(agentId => ({ agentId, id: agentId, reviewOf: 'integracion', received: JSON.stringify([
      { kind: 'result', taskId: 'diseno', declared: { outputs: { css: 'ficha' } } },
      { kind: 'result', taskId: 'calculo', declared: { outputs: { api: 'total' } } },
    ]) })),
    records: agentIds.map(taskId => ({ taskId, kind: 'result', supervisor: { status: 'reviewed', alerts: [] },
      declared: { outputs: { css: 'ficha', api: 'total', web: 'index.html', veredicto: 'ok' }, issues: [] as string[] } })),
  });
  return { status: 'completed', tokens: 100, usage: { agents: { cachedTokens: 60 }, supervisor: { cachedTokens: 5 } },
    rounds: [round(['diseno','calculo']), round(['integracion']), round(['auditoria'])] };
}

it('[R138.1] [R138.2] rechaza contratos perdidos, selección ajena y discrepancias pendientes', () => {
  const chat = scenario();
  expect(() => checkTeam(chat)).not.toThrow();
  for (const change of [
    (s: typeof chat) => { s.rounds[1]!.tasks[0]!.received = '[]'; },
    (s: typeof chat) => { s.rounds[0]!.tasks[0]!.agentId = 'traduccion'; },
    (s: typeof chat) => { s.rounds[2]!.records[0]!.declared.issues.push('Total incorrecto'); },
    (s: typeof chat) => { s.rounds[2]!.verification.status = 'unmet'; },
  ]) {
    const copy = scenario();
    change(copy);
    expect(() => checkTeam(copy)).toThrow();
  }
});
it('[R138.3] contabiliza la caché una vez e informa de las tres tandas', () => {
  const report = reportOf(scenario(), 7500);
  expect(report).toMatchObject({ ms: 7500, cached: 65, tokens: 100, uncachedAndOutput: 35 });
  expect(report.rounds).toHaveLength(3);
});

it('[R139.2] solo repite una tarea incompleta sin resolver permisos ni omitir la revisión', () => {
  const q = { kind: 'unfinished', questionId: 'q', options: ['Repetir el paso','Seguir igualmente'] };
  const state = { id: 'c', pending: [q] };
  expect(retryOf(state, 0)).toEqual({ chatId: 'c', questionId: 'q', text: 'Repetir el paso' });
  expect(retryOf(state, 1)).toBeUndefined();
  expect(retryOf({ ...state, pending: [{ ...q, kind: 'permission' }] }, 0)).toBeUndefined();
  expect(retryOf({ ...state, pending: [q,q] }, 0)).toBeUndefined();
});

it('[R139.3] separa las pruebas ejecutables de las revisiones en Codex', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const { TEAM_PLANNER } = await import('@orquestador/core');
  expect(teamInstructions('claude')).toBe(TEAM_PLANNER);
  expect(teamInstructions('codex')).toContain('Sin shell');
  expect(teamInstructions('codex')).toContain('MCP específico');
  expect(teamInstructions('codex')).toContain('verificación externa');
});

it('[R154.1] [R154.2] reduce las instrucciones solo en conversación sin equipo ni trabajo previo', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const full = teamInstructions('codex');
  const turn = { agents: [], tasks: [], previousTasks: [] };
  const brief = teamInstructions('codex', JSON.stringify(turn));
  expect(brief.length).toBeLessThan(full.length / 3);
  expect(brief).toContain('supervisor');
  for (const change of [{ agents: [{}] }, { checkpoint: {} }, { previousTasks: [{}] }, { tasks: [{}] }])
    expect(teamInstructions('codex', JSON.stringify({ ...turn, ...change }))).toBe(full);
});

it('[R165.1] [R165.2] compara medianas y rechaza el ahorro con pérdida de calidad', async () => {
  const { compare } = await import(pathToFileURL(join(__dirname, '../../../scripts/compare-runs.mjs')).href);
  const sample = (ms: number) => ({ ms, tokens: 10, usage: { supervisor: { inputTokens: 7, cachedTokens: 3, outputTokens: 3 } },
    status: 'completed', passed: true, browser: true, rounds: [['calculo', 'diseno'], ['integracion'], ['auditoria']].map(agents => ({ agents, status: 'succeeded', verification: { status: 'met' }, reviews: agents.map(() => ({ status: 'reviewed', alerts: [] })) })) });
  const result = compare([sample(90), sample(30), sample(50)], [{ ...sample(1), browser: false }]);
  expect(result[0].metrics.ms).toEqual({ min: 30, median: 50, max: 90 });
  expect(result[0].quality).toBe(true);
  expect(result[1].quality).toBe(false);
  expect(() => compare([sample(2)], [{}])).toThrow();
  const bad = sample(10);
  bad.usage.supervisor.cachedTokens = 8;
  expect(() => compare([sample(2)], [bad])).toThrow();
});

it('[R158.1] [R158.2] consulta literal vigente y sin ambigüedad', async () => {
  const { exactPreference } = await import('../src/main/team-capabilities');
  const item = { kind: 'preference' as const, text: 'Prefiero el formato PDF para este proyecto.', version: 1, id: 'm', source: 's', at: '' };
  const query = '¿Qué formato está vigente en este proyecto? Devuelve solo el valor.';
  const index = { enabled: true, items: [item] };
  expect(exactPreference(query, index)).toBe('PDF');
  expect(exactPreference('¿Cuál es mi formato preferido en este proyecto?', index)).toBe('PDF');
  expect(exactPreference(item.text + ' Responde solo entendido.', index)).toBe('entendido');
  expect(exactPreference(item.text + ' Crea el informe. Responde solo entendido.', index)).toBeUndefined();
  for (const items of [[item, item], [{ ...item, stale: true }], [{ ...item, agentId: 'privado' }]])
    expect(exactPreference(query, { enabled: true, items })).toBeUndefined();
});

it('[R171.2] exige índice vacío habilitado y una alternativa explícita', async () => {
  const { exactPreference } = await import('../src/main/team-capabilities');
  const goal = '¿Qué formato tengo configurado? Responde solo el valor o DESCONOCIDO.';
  const index = { enabled: true, items: [] };
  expect(exactPreference(goal,index)).toBe('DESCONOCIDO');
  expect(exactPreference(goal,{ ...index, enabled: false })).toBeUndefined();
  expect(exactPreference(goal.replace(' o DESCONOCIDO',''),index)).toBeUndefined();
  expect(exactPreference(goal + ' Y crea un PDF.',index)).toBeUndefined();
});

it('[R181.1] [R181.2] mide dispersión robusta y marca muestras individuales y fallos', async () => {
  const { compare } = await import(pathToFileURL(join(__dirname, '../../../scripts/compare-runs.mjs')).href);
  const sample = (ms: number) => ({ ms, tokens: 10, usage: { supervisor: { inputTokens: 7, cachedTokens: 3, outputTokens: 3 } },
    status: 'completed', passed: true, browser: true, rounds: [['calculo','diseno'],['integracion'],['auditoria']].map(agents =>
      ({ agents, status: 'succeeded', verification: { status: 'met' }, reviews: agents.map(() => ({ status: 'reviewed', alerts: [] })) })) });
  const result = compare([sample(90),sample(30),sample(50)], [{ ...sample(1), browser: false }]);
  expect(result[0].mad.ms).toBe(20);
  expect(result[0].metrics.uncachedAndOutput.median).toBe(7);
  expect(result[1].mad.ms).toBeNull();
  expect(result[1].quality).toBe(false);
});

it('[R185.2] lista solo operaciones verificadas de una conversación inequívoca', async () => {
  const { exactPreference } = await import('../src/main/team-capabilities');
  const item = { kind: 'conversation' as const, id: 'x', at: '', source: 's', text: 'Hecho', inventoryComplete: true as const,
    facts: { evidence: ['Creados: a.ts, b.ts','Modificados: c.ts'] }, dependencies: ['a.ts','b.ts','c.ts'] };
  const goal = '¿Qué archivos creó el equipo?';
  expect(exactPreference(goal, { enabled: true, items: [item] })).toBe('Creados: a.ts, b.ts');
  for (const items of [[item,item],[{ ...item, stale: true }],[{ ...item, inventoryComplete: undefined }],
    [{ ...item, dependencies: ['a.ts'] }],[{ ...item, facts: { ...item.facts, pending: ['Revisar'] } }]])
    expect(exactPreference(goal, { enabled: true, items })).toBeUndefined();
  expect(exactPreference(goal+' Y ejecuta', { enabled: true, items: [item] })).toBeUndefined();
});

it('[R187.1] [R187.3] distingue un cierre del coordinador de una revisión independiente', async () => {
  const { compare } = await import(pathToFileURL(join(__dirname, '../../../scripts/compare-runs.mjs')).href);
  const c = scenario();
  const usage = { inputTokens: 7, cachedTokens: 2, outputTokens: 3 };
  const chat = { ...c, tokens: 20, usage: { planner: usage, agents: usage },
    rounds: c.rounds.map(r => ({ ...r, verification: { by: 'planner', status: 'met' }, records: r.records.map(e =>
      ({ ...e, status: 'succeeded', supervisor: undefined, data: { coordinated: true } })) })) };
  checkTeam(chat);
  const report = { ...reportOf(chat, 1000), passed: true, browser: true };
  expect(compare([report], [report])[1]).toMatchObject({ quality: true, metrics: { supervisor: { median: 0 } } });
  expect(() => checkTeam({ ...chat, usage: c.usage })).toThrow();
});

it('[R193.1] [R193.2] el banco separa metadatos ausentes de cero y no lanza proveedores', async () => {
  const { suites } = await import(pathToFileURL(join(__dirname,'../../../scripts/orchestration-bank.mjs')).href);
  expect(suites.length).toBeGreaterThanOrEqual(10);
  expect(suites.every((s: string) => s.includes('/test/') && s.endsWith('.test.ts'))).toBe(true);
  const { compare } = await import(pathToFileURL(join(__dirname,'../../../scripts/compare-runs.mjs')).href);
  const report = { ms: 100, tokens: 10, usage: { supervisor: { inputTokens: 7, cachedTokens: 2, outputTokens: 3 } },
    rounds: [{ agents: ['a'], reviews: [] }] };
  const full = { ...report, coordination: { decisions: 2, resumed: 1 }, retries: 0 };
  const [a,b] = compare([report],[full]);
  expect(a.metrics.decisions).toBeUndefined();
  expect(b.metrics.decisions.median).toBe(2);
  expect(b.metrics.retries.median).toBe(0);
  expect(compare([full,report],[full])[0].metrics.retries).toBeUndefined();
});

it('[R197.1] conserva muestras fallidas, calcula medianas y evita dividir por cero', async () => {
  const { compare } = await import(pathToFileURL(join(__dirname,'../../../scripts/compare-runs.mjs')).href);
  const sample = (ms: number) => ({ ms, tokens: 10, usage: { supervisor: { inputTokens: 7, cachedTokens: 0, outputTokens: 3 } }, rounds: [{ agents: ['a'], reviews: [] }] });
  const [,b] = compare([sample(100)],[sample(50),sample(80),sample(140)]);
  expect(b.runs.map((r: {ok:boolean}) => r.ok)).toEqual([false,false,false]);
  expect(b.changePercent.ms).toBe(-20);
  expect(b.changePercent.cache).toBeNull();
  const [,failure] = compare([sample(100)],[{ ...sample(80), browser: true, passed: false, error: 'Aviso' }]);
  expect(failure.runs[0]).toMatchObject({ ok: false, browser: true, detail: 'Aviso' });
});

it('[R209.1] [R211.1] [R213.1] distingue el protocolo breve de los perfiles con capacidades', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const agent = {engine:'codex',permission:'readonly',skills:[]};
  const prompt = (extra = {}) => teamInstructions('codex',JSON.stringify({agents:[{...agent,...extra}],previousTasks:[],tasks:[]}));
  const full = teamInstructions('codex');
  expect(prompt().length).toBeLessThan(full.length / 2);
  expect(prompt()).toContain('directamente');
  expect(prompt()).toContain('reviewOf');
  expect(prompt()).toContain('exhaustive');
  expect(prompt({mcp:['inventario']})).toBe(full);
  expect(prompt({skills:['guía']})).not.toBe(prompt());
  expect(prompt({permission:'auto'})).toBe(full);
});

it('[R216.2] el catálogo con skills conserva el protocolo de lectura en apertura y avance válidos', async () => {
  const { teamInstructions } = await import('../src/main/team-capabilities');
  const agent = {engine:'codex',permission:'readonly',skills:['guía']};
  const turn = {agents:[agent,{...agent,skills:[]}],previousTasks:[],tasks:[]};
  const prompt = (extra = {}) => teamInstructions('codex',JSON.stringify({...turn,...extra}));
  const full = teamInstructions('codex');
  const brief = prompt();
  expect(brief.length).toBeLessThan(full.length / 2);
  expect(brief).toBe(prompt({tasks:[{id:'t1'}],reviewOptions:[{taskId:'t1'}]}));
  for (const word of ['Sin shell','directamente','requiredSkill','reviewOf','unlessChecks','exhaustive',
    'repeatReason','resolution','privateMatch','outputTypes','after','inputs','riesgo','inspect','continueOf'])
    expect(brief).toContain(word);
  for (const extra of [{previousTasks:[{}]},{recovery:{}},{checkpoint:{}},{unavailableModels:['x']}])
    expect(prompt(extra)).toBe(full);
  for(const other of [{engine:'claude'},{permission:'auto'},{servers:[{}]},{mcp:['datos']}])
    expect(prompt({agents:[agent,{...agent,...other}]})).toBe(full);
  expect(teamInstructions('claude',JSON.stringify(turn))).toBe(teamInstructions('claude'));
});
