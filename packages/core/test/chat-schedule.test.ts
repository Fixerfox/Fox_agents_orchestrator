import { expect, it } from 'vitest';
import { MockAgent, MockDecider, Orchestrator, teamPlan, teamDiagram, type TeamAgent, type TeamChat } from '../src';
import { ResourceGate } from '../src/execution/chat-schedule';

const agents: TeamAgent[] = ['fast','slow','consumer'].map(id => ({
  id, name: id, description: '', permission: 'readonly', skills: [], engine: 'codex', model: 'codex-default',
}));
function plan(tasks: unknown[], profile?: 'quality' | 'economy' | 'exhaustive' | 'custom') {
  const chat: TeamChat = { schemaVersion: 1, id: 'test', status: 'planning', goal: 'Informe', messages: [], rounds: [], tokens: 0,
    limits: { mode: 'auto', depth: 2, rounds: 3, parallel: 2, allowed: agents.map(a => a.id), ...(profile ? { profile } : {}) } };
  return teamPlan({ action: 'work', tasks, message: 'Plan' }, chat, agents).tasks;
}
const one = { agentId: 'fast', task: 'Extrae' };
const two = { agentId: 'slow', task: 'Investiga' };
const three = { agentId: 'consumer', task: 'Contrasta', after: [{ taskId: 't1', outputs: ['units'] }] };

it('[R188.1] el consumidor arranca antes de terminar la rama lenta y recibe solo su contrato', async () => {
  const tasks = plan([one,two,three]);
  const diagram = teamDiagram('wave','Equipo',[],{ status: 'running', records: [], tasks });
  const adapter = new MockAgent({
    fast: { output: '<handoff>{"outputs":{"units":17,"internal":"NO-COPIAR"}}</handoff>' },
    slow: { latencyMs: 180, output: 'OTRA-RAMA' },
    consumer: { output: 'Bien' },
  });
  const result = await new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() })
    .start(diagram,'Informe',{ coordinatedChat: true, chatTasks: tasks, maxConcurrency: 2 }).result;
  expect(result.status).toBe('succeeded');
  const start = result.events.find(e => e.type === 'agent.request' && e.nodeId === 't3');
  expect(JSON.stringify(start)).toContain('units');
  expect(JSON.stringify(start)).not.toMatch(/NO-COPIAR|OTRA-RAMA/);
  expect(start!.seq).toBeLessThan(result.events.find(e => e.type === 'node.finished' && e.nodeId === 't2')!.seq);
  expect(JSON.parse(tasks[2]!.received!)[0].declared.outputs).toEqual({ units: 17 });
});

it('[R188.2] no abre el consumidor ante ciclo o campo ausente', async () => {
  expect(() => plan([three,one])).toThrow();
  const tasks = plan([one,three]);
  const adapter = new MockAgent({ fast: { output: 'Sin entrega' }, consumer: { output: 'Mal' } });
  const diagram = teamDiagram('wave','Equipo',[],{ status: 'running', records: [], tasks });
  const result = await new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() })
    .start(diagram,'Informe',{ coordinatedChat: true, chatTasks: tasks }).result;
  expect(result.status).toBe('failed');
  expect(result.events.some(e => e.type === 'agent.request' && e.nodeId === 't2')).toBe(false);
});

it('[R189.1] ordena archivos comunes pero no transfiere su contenido y rechaza rutas ambiguas', () => {
  const write = (paths: string[]) => teamPlan({ action:'work',message:'Plan',tasks:paths.map((path,i) => ({
    agentId:'fast',task:'Archivo '+i,writes:[path] })) }, {
    schemaVersion: 1,id:'c',goal:'Trabajo',status:'planning',messages:[],tokens:0,rounds:[],
    limits:{mode:'auto',depth:1,parallel:2,rounds:1,allowed:['fast']},
  }, [{ ...agents[0]!, permission:'auto' }]).tasks;
  const tasks = write(['src/Foo.ts','SRC/foo.ts']);
  expect(tasks[1]?.waitFor).toEqual(['t1']);
  expect(tasks[1]?.received).toBe('[]');
  for (const file of ['../foo','a//b','C:/x','/src/x','a/./b']) expect(() => write([file])).toThrow();
  expect(() => plan([{ ...one, writes:['src/a.ts'] }])).toThrow();
});

it('[R189.2] cancela esperas sin retener recursos y libera incluso tras un fallo', async () => {
  const gate = new ResourceGate();
  const signal = new AbortController().signal;
  const cancel = new AbortController();
  const release = await gate.acquire(['unity'], signal);
  const pending = gate.acquire(['unity','blender'],cancel.signal);
  const other = await gate.acquire(['audio'], signal);
  other();
  cancel.abort();
  await expect(pending).rejects.toThrow();
  release();
  const done = await gate.acquire(['unity','blender'], signal);
  done();
});

it('[R191.1] [R191.2] aplica el perfil sin cambiar el agente ni degradar tareas complejas', () => {
  const simple = { ...one, difficulty: 'simple' };
  expect(plan([simple],'economy')[0]?.effort).toBe('low');
  expect(plan([one],'quality')[0]?.effort).toBe('high');
  expect(plan([one],'exhaustive')[0]?.effort).toBe('xhigh');
  expect(plan([one],'custom')[0]?.effort).toBeUndefined();
  expect(plan([{ ...one, difficulty: 'complex' }],'economy')[0]?.effort).not.toBe('low');
  expect(agents[0]!.model).toBe('codex-default');
});

it('[R192.1] [R192.2] separa lo declarado de la evidencia y no acepta controles fallidos sin resolver', async () => {
  const { taskEvidence } = await import('../src');
  const tasks = plan([one]);
  const base = { schemaVersion: 1 as const, id: 'a',runId: 'r',seq: 1,taskId: 't1',path: [],agentId:'fast',attempt:1 };
  const result = { ...base, kind: 'result' as const, status: 'succeeded',summary:'Compila y pasa todo' };
  const check = { ...base, kind: 'validation' as const, status: 'failed',summary:'Compila',data:{checkId:'build:ui'} };
  expect(taskEvidence([result])).toMatchObject({ delivered: true, checks: [], failures: [] });
  expect(taskEvidence([check,result])).toMatchObject({ failures: ['build:ui'] });
  expect(taskEvidence([check,{ ...check,status:'passed' },result])).toMatchObject({ checks: ['build:ui'], failures: [] });
  const chat: TeamChat = { schemaVersion: 1, id:'c', goal:'Entrega', status:'planning', messages:[],tokens:0,
    limits:{mode:'auto',parallel:2,depth:1,rounds:2,allowed:['fast']},
    rounds:[{ tasks, records:[check,result], status:'succeeded',verification:{by:'planner',status:'unverified',detail:''} }] };
  expect(teamPlan({action:'finish',message:'Listo'}, chat,agents).action).toBe('ask');
});

it('[R190.1] [R190.2] aprende del evento con archivo y control, sin texto ni valores privados', async () => {
  const { procedureSignals, normalizeSettings, validateSettings } = await import('../src');
  const base = { schemaVersion: 1 as const,id:'w',taskId:'t1',runId:'r',path:[],agentId:'dev',seq:1,attempt:1 };
  const events = [
    { ...base,kind:'artifact' as const,summary:'motor.ts',data:{path:'motor.ts',uncertain:false} },
    { ...base,kind:'validation' as const,status:'passed',summary:'PRIVADO',data:{checkId:'build:ui'} },
    { ...base,kind:'result' as const,status:'succeeded',summary:'PRIVADO' },
  ];
  expect(procedureSignals(events,false)).toEqual([]);
  const items = procedureSignals(events,true);
  expect(items[0]).toMatchObject({ kind:'procedure', control:'build:ui',dependencies:['motor.ts'] });
  expect(JSON.stringify(items)).not.toContain('PRIVADO');
  const settings = normalizeSettings({ globalPreferences: 'Responde en español' });
  expect(settings.globalPreferences).toBe('Responde en español');
  expect(validateSettings({ ...settings, globalPreferences: 'x'.repeat(201) }).some(p => p.field === 'globalPreferences')).toBe(true);
});

it('[R189.1] [R189.2] dos clientes del mismo MCP no se solapan y se libera tras error', async () => {
  const { ChatSchedule, linkResources } = await import('../src/execution/chat-schedule');
  const tasks = plan([one,two]);
  for (const t of tasks) t.profile!.mcp = ['studio'];
  linkResources(tasks);
  expect(tasks[1]?.waitFor).toEqual(['t1']);
  const input = { text:'', files:[] };
  const make = () => new ChatSchedule([tasks[0]!], () => [], input);
  const node = { id:'t1',kind:'agent' as const,agentId:'fast',position:{x:0,y:0} };
  const sequence: string[] = [];
  const signal = new AbortController().signal;
  const first = make().execute(node,input,signal,async () => {
    sequence.push('a');
    await Promise.resolve();
    sequence.push('b');
    throw Error('fallo');
  });
  const second = make().execute(node,input,signal,async () => { sequence.push('c'); });
  await expect(first).rejects.toThrow('fallo');
  await second;
  expect(sequence).toEqual(['a','b','c']);
});

it('[R203.1] el contexto aislado solo se ofrece cuando el plan es inequívoco', () => {
  expect(plan([{ ...one,contextOnly:true }])[0]?.contextOnly).toBe(true);
  expect(plan([{ ...one,contextOnly:true,readInputs:true }])[0]?.contextOnly).toBeUndefined();
});

it('[R204.1] anticipa solo rutas seleccionadas, literales y acreditadas', async () => {
  const { initialReads } = await import('../src/execution/chat-schedule');
  const [src,consumer] = plan([one,two]);
  src!.evidence = { delivered:true,uncertain:false,files:['a.ts','b.ts','../x.ts','c.exe'],checks:[],failures:[] };
  consumer!.inputs = [{taskId:src!.id,outputs:['contract']}];
  consumer!.received = JSON.stringify([{kind:'result',taskId:src!.id,declared:{outputs:{contract:['a.ts','lee b.ts','../x.ts','c.exe','missing.ts']}}}]);
  const round = { status:'succeeded' as const, tasks:[src!], records:[] };
  expect(initialReads(consumer!,[round])).toEqual(['a.ts']);
  expect(initialReads(consumer!,[{...round,hadAlerts:true}])).toEqual([]);
  expect(initialReads(consumer!,[{...round,excludedFromReuse:true}])).toEqual([]);
});

it('[R217.1] solicita el perfil de datos con skills sin forzarlo cuando interviene un MCP',()=>{
  const chat:TeamChat={schemaVersion:1,id:'chat',goal:'Consulta',status:'planning',messages:[],rounds:[],tokens:0,
    limits:{mode:'auto',allowed:['fast'],depth:1,rounds:2,parallel:1}};
  const request=(mcp:string[])=>teamPlan({action:'work',message:'Consulta',tasks:[{...one,contextOnly:true}]},
    chat,[{...agents[0]!,skills:['units'],mcp}]).tasks[0];
  expect(request([])?.contextOnly).toBe(true);
  expect(request(['catalog'])?.contextOnly).toBeUndefined();
});
