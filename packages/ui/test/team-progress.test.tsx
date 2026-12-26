// @vitest-environment jsdom
import './setup';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TeamChat, WorkRecord } from '@orquestador/core';
import type { StudioRequest } from '@orquestador/editor';
import { TeamPanel } from '../src/shell/TeamPanel';
import { teamProgress, progressText } from '../src/shell/teamProgress';

const agents = [{ id: 'a', name: 'Inventario' }, { id: 'b', name: 'Tarifas' }, { id: 'c', name: 'Pedido' }];
const stock: WorkRecord = { schemaVersion: 1, runId: 'r', path: [], seq: 4, attempt: 2, kind: 'result',
  status: 'succeeded', id: 'r:4', taskId: 't1', agentId: 'a', summary: 'Existencias revisadas', declared: { outputs: { unidades: 132, interno: 'reservado' } } };
function session(): TeamChat {
  return { schemaVersion: 1, id: 'hilo', goal: 'Comprar', messages: [], status: 'running', tokens: 0,
    limits: { parallel: 2, mode: 'auto', depth: 1, rounds: 2, allowed: ['a','b','c'] }, rounds: [{
      runId: 'r', status: 'running', tasks: [
        { id: 't1', depth: 0, agentId: 'a', task: 'Contar', dependsOn: [] },
        { id: 't2', depth: 0, agentId: 'b', task: 'Consultar', dependsOn: [] },
        { id: 't3', depth: 0, agentId: 'c', task: 'Calcular', dependsOn: ['t1','t2'],
          after: [{taskId:'t1',outputs:['unidades']},{taskId:'t2',outputs:['precio']}] },
      ], activity: { t2: { stage: 'working', attempt: 1, tokens: 0, recent: [] } },
      records: [stock, { ...stock, kind: 'issue', status: 'failed', attempt: 1, seq: 1, id: 'r:1', summary: 'Fallo anterior' }],
    }] };
}
const panel = (chat: TeamChat) => render(<TeamPanel agents={agents} notify={vi.fn()} onRun={vi.fn()}
  call={async () => ({ global:false, projects:[], chat })}/>);
const details = () => within(screen.getByLabelText('Detalle de la tarea'));

it('[R224.1][R224.2][R224.3] recorre los campos de una tanda con tres tareas y una sola activa', async () => {
  panel(session());
  expect(await screen.findByText(/3 tareas · 1 completada · 1 activa · 1 en espera/)).toBeTruthy();
  expect(screen.queryByText(/3 en paralelo/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Ver Pedido en el mapa · t3'}));
  expect(screen.getByLabelText('Grafo de la tanda 1').querySelectorAll('path[data-link]')).toHaveLength(2);
  expect(details().getByText(/unidades · 132 · Disponible/)).toBeTruthy();
  expect(details().getByText(/precio · Pendiente/)).toBeTruthy();
  expect(screen.queryByText(/reservado/)).toBeNull();
  fireEvent.click(details().getByRole('button',{name:/Inventario/}));
  fireEvent.click(screen.getByRole('button',{name:'Lista'}));
  expect(screen.getByLabelText('Árbol de delegación').querySelector('[aria-pressed=true]')?.textContent).toContain('Inventario');
  expect(details().getByText('Existencias revisadas')).toBeTruthy();
  expect(details().getByText(/Intento 1 · Fallo anterior/)).toBeTruthy();
  fireEvent.click(details().getByRole('button',{name:/Pedido/}));
  expect(details().getByText('Calcular')).toBeTruthy();
});

it('[R224.1][R224.3] no acredita un envío solo por estar preparado ni confunde una pausa o cancelación con progreso', () => {
  const chat = session(), round = chat.rounds[0]!, order = round.tasks[2]!;
  const steps = () => teamProgress(chat,agents);
  const target = () => steps()[2]!;
  order.received = JSON.stringify([stock]);
  expect(target().incoming[0]?.fields[0]?.state).toBe('Disponible');
  round.records.push({...stock, taskId:'t3', kind:'task', seq:6});
  expect(target().incoming[0]?.fields[0]?.state).toBe('Recibido');
  order.received = '{';
  expect(target().incoming[0]?.fields[0]?.state).not.toBe('Recibido');
  round.records = [];
  expect(steps()[0]?.stage).toBe('unknown');
  chat.status = 'paused';
  expect(target().stage).toBe('paused');
  chat.status = 'cancelled';
  expect(target().stage).toBe('cancelled');
  round.status = 'succeeded';
  round.verification = {status:'unmet',detail:'Faltan datos',seq:8};
  round.records = [stock];
  expect(steps()[0]?.stage).toBe('succeeded');
  expect(progressText(steps())).not.toContain('en paralelo');
});

it('[R224.4] distingue el orden de escritura de la entrega y conserva ambas relaciones cuando coinciden', async () => {
  const chat = session(), tasks = chat.rounds[0]!.tasks, order = tasks[2]!;
  tasks[1]!.writes = ['Pedido.csv'];
  order.writes = ['pedido.csv'];
  order.waitFor = ['t2'];
  expect(teamProgress(chat,agents)[2]!.incoming.filter(link=>link.source.task.id==='t2')).toHaveLength(2);
  delete order.after;
  order.dependsOn = [];
  panel(chat);
  fireEvent.click(await screen.findByRole('button',{name:'Ver Pedido en el mapa · t3'}));
  expect(details().getByRole('button',{name:/Tarifas.*Recurso compartido.*pedido.csv/})).toBeTruthy();
  expect(details().queryByText('Sin requisitos previos')).toBeNull();
  expect(details().queryByText(/Recibido/)).toBeNull();
});

it('[R224.1][R224.4] conserva al propietario del MCP, reconoce el reintento y el bloqueo sin inventar una entrega', () => {
  const chat = session(), round = chat.rounds[0]!, [first,second] = round.tasks;
  const server = {id:'catalogo', name:'Catálogo local', description:''};
  for (const task of [first!,second!]) task.profile = {id:task.agentId,name:task.task,description:'',permission:'auto',
    mcp:[server.id],servers:[server],skills:[]};
  second!.waitFor = ['t1'];
  round.records = [{...stock,kind:'issue',status:'failed',attempt:1}];
  round.activity = {t1:{stage:'working',attempt:2,recent:[],tokens:0}};
  const rows = teamProgress(chat,agents);
  expect(rows[0]?.result).toBeUndefined();
  expect(rows[0]?.stage).toBe('working');
  expect(rows[1]?.stage).toBe('waiting');
  expect(rows[1]?.incoming[0]?.resource).toBe('MCP · Catálogo local');
  expect(rows[1]?.incoming[0]?.fields).toEqual([]);
  round.activity = {};
  expect(teamProgress(chat,agents)[1]?.stage).toBe('blocked');
  round.records = [stock];
  round.activity = {t2:{stage:'waiting',attempt:0,tokens:0,recent:[]}};
  expect(teamProgress(chat,agents)[1]?.stage).toBe('queued');
});

it('[R224.2][R224.3] navega a una tanda previa y vuelve desde la salida registrada, incluso con otros campos disponibles', async () => {
  const chat = session(), first = chat.rounds[0]!;
  const order = first.tasks.pop()!;
  first.status = 'succeeded';
  order.inputs = [{taskId:'t1',outputs:['unidades']}];
  order.dependsOn = ['t1'];
  order.received = JSON.stringify([{...stock,declared:{outputs:{unidades:130}}}]);
  delete order.after;
  chat.rounds.push({status:'running',tasks:[order],runId:'otro',records:[{...stock,kind:'task',taskId:'t3',seq:7}]});
  panel(chat);
  fireEvent.click(await screen.findByRole('button',{name:'Ver Pedido en el mapa · t3'}));
  expect(details().getByText('unidades · 130 · Recibido')).toBeTruthy();
  fireEvent.click(details().getByRole('button',{name:/Inventario/}));
  expect(screen.getByLabelText('Grafo de la tanda 1')).toBeTruthy();
  fireEvent.click(details().getByRole('button',{name:/Pedido/}));
  expect(screen.getByLabelText('Grafo de la tanda 2')).toBeTruthy();
  expect(details().queryByText(/reservado/)).toBeNull();
});

it('[R224.5] conserva la respuesta en edición entre vistas y solo la envía al destinatario al confirmar',async()=>{
  const chat = session();
  const question = { questionId:'q2', nodeId:'t2', nodePath:[], text:'¿Qué tarifa?', options:['Base','Acuerdo'] };
  let answered = false;
  const call = vi.fn(async (request:StudioRequest)=>{
    if(request.action==='reply') answered=true;
    return {global:false, projects:[],chat,pending:answered?[]:[question]};
  });
  render(<TeamPanel agents={agents} notify={vi.fn()} onRun={vi.fn()} call={call}/>);
  fireEvent.click(await screen.findByText('Acuerdo'));
  const thread = screen.getByRole('log').parentElement!;
  Object.defineProperty(thread,'scrollHeight',{value:1200});
  thread.scrollTop = 320;
  fireEvent.scroll(thread);
  fireEvent.click(screen.getByText('Mapa de agentes'));
  expect((details().getByRole('textbox') as HTMLInputElement).value).toBe('Acuerdo');
  fireEvent.click(screen.getByText('Responder en el chat'));
  expect(screen.getByRole('log').parentElement!.scrollTop).toBe(320);
  fireEvent.click(screen.getByText('Mapa de agentes'));
  expect(answered).toBe(false);
  fireEvent.click(details().getByText('Responder al agente'));
  await waitFor(()=>expect(call).toHaveBeenCalledWith({action:'reply',chatId:'hilo',questionId:'q2',text:'Acuerdo'}));
  await waitFor(()=>expect(screen.queryByText('¿Qué tarifa?')).toBeNull());
});
