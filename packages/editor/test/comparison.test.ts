import { describe, expect, it } from 'vitest';
import { compareRunSamples, type Diagram, type RunEvent, type RunSample } from '@orquestador/core';
import { CHANNELS, ContractError, comparisonControls, comparisonMetrics, parseRequest, type RunSummary } from '../src';

const diagram: Diagram = { id: 'd', schemaVersion: 1, name: 'Pedido', nodes: [{ id:'start', kind:'entry' }], edges:[] };
const event = (type: RunEvent['type'], fields: Record<string,unknown> = {}) => ({ type, ...fields, runId:'r', seq:1, ts:'2026-01-01T10:00:00Z' }) as RunEvent;
const sample = (more: RunEvent[] = [], text = 'Pedido privado'): RunSample => ({
  diagram, copies: [], events: [event('run.started',{ diagramId:'d' }), event('node.started',{ nodeId:'start', input:{ text } }),...more],
});
const summary: RunSummary = {
  runId:'r', diagramId:'d', status:'succeeded', startedAt:'2026-01-01T10:00:00.000Z', finishedAt:'2026-01-01T10:00:04.500Z',
  usage:{ inputTokens:0,outputTokens:0,costUsd:0 },eventCount:10,
};

describe('Comparación del historial', () => {
  it('[R226.2] descuenta las lecturas una vez y conserva la escritura en la entrada nueva', () => {
    const before = sample([event('agent.request'),event('node.retrying'),event('agent.request'),event('agent.usage',{ inputTokens:100,outputTokens:15,cachedTokens:80,cacheWriteTokens:12,turns:4 })]);
    const data = compareRunSamples(before,sample());
    expect(comparisonMetrics(summary,data.before)).toEqual({seconds:4.5,requests:2,turns:4,retries:1,gross:115,input:100,cached:80,fresh:20,output:15,uncached:35});
    expect(comparisonMetrics({...summary,usage:{ inputTokens:100,outputTokens:15,costUsd:0,cachedTokens:120 }})).toMatchObject({ cached:null,uncached:null });
  });
  it('[R226.2] distingue cero de datos ausentes e interrupciones y conserva los brutos si falta la caché', () => {
    const side = compareRunSamples(sample([event('agent.usage',{inputTokens:0,outputTokens:0,cachedTokens:0})]),sample()).before;
    expect(comparisonMetrics(summary,side)).toMatchObject({ gross:0, output:0,cached:0,uncached:0,turns:null });
    expect(comparisonMetrics({...summary,status:'interrupted',finishedAt:''})).toMatchObject({ seconds:null, gross:null,cached:null,retries:null,requests:null });
    expect(comparisonMetrics({...summary,usage:{inputTokens:90,outputTokens:10,costUsd:0}})).toMatchObject({ gross:100,cached:null,uncached:null });
  });
  it('[R226.3] distingue las entradas completas, modelos e instantáneas de subdiagramas y no expone las transcripciones', () => {
    const a = sample([event('agent.request',{ model:'alpha', task:'instrucción privada' })]);
    const b = sample([event('agent.session',{ model:'beta' })], 'Otro pedido');
    a.diagram = b.diagram = { ...diagram,nodes:[...diagram.nodes,{id:'x',kind:'subdiagram',subdiagram:{ templateId:'sub',version:'latest' }}]};
    a.copies = [{ ...diagram,id:'sub' }];
    b.copies = [{ ...diagram,id:'sub',name:'Versión nueva' }];
    const result = compareRunSamples(a,b);
    expect(result).toMatchObject({input:'different',flow:'different',models:'different'});
    expect(JSON.stringify(result)).not.toMatch(/pedido|privada|versión nueva/i);
    expect(compareRunSamples(a,{...b,copies:[]})).toMatchObject({flow:'unknown'});
    expect(compareRunSamples(a,a)).toMatchObject({flow:'same',models:'same',input:'same'});
    expect(compareRunSamples(sample(),{...b,diagram:null})).toMatchObject({input:'unknown',flow:'unknown',models:'unknown'});
  });
  it('[R226.4] distingue un control ausente de un fallo, separa rutas y conserva reintentos, entregable y supervisor', () => {
    const check = (scope:string,ok:boolean) => event('check.result',{ nodePath:[scope],nodeId:'task',checkId:'test',ok, detail:'contenido oculto' });
    const result = compareRunSamples(
      sample([check('x',false),check('x',true),check('y',true),event('verify.result',{nodeId:'check',met:true})]),
      sample([check('x',false),event('verify.result',{nodeId:'check',met:true}),event('supervisor.verified',{met:false,forPerson:'leer el informe'}),
        event('deliverable.done',{ nodeId:'out', ok:true,markdown:'contenido oculto' })]),
    );
    const rows = comparisonControls(result);
    expect(rows.filter(r=>r.lost)).toMatchObject([
      { before:{step:'x/task',failures:1,ok:true}, after:{ok:false} },
      { before:{step:'y/task',ok:true}, after:undefined },
    ]);
    expect(result.after.human).toBe(true);
    expect(result.after.controls.map(c=>c.kind)).toEqual(['check','verify','supervisor','deliverable']);
    expect(JSON.stringify(result)).not.toMatch(/informe|oculto/);
  });
  it('[R226.5] el IPC exige exactamente dos identificadores diferentes del proyecto', () => {
    const valid = { before:'a', after:'b' };
    expect(parseRequest(CHANNELS.compareRuns, valid)).toEqual(valid);
    for (const bad of [null, {}, {...valid, before:'b'}, {...valid,after:'../x'}, {...valid,folder:'d'}]) {
      expect(()=>parseRequest(CHANNELS.compareRuns,bad)).toThrow(ContractError);
    }
  });
});
