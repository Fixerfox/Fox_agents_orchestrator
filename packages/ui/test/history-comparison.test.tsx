// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type RunEvent, type RunComparison } from '@orquestador/core';
import { createDiagram, EMPTY_LIVE, fail, type ApiResult, type RunSummary } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { RunsScreen } from '../src/runs/RunsScreen';

function mount() {
  const diagram = createDiagram('d','Pedido');
  const pastRuns = ['a','b','c','live'].map((runId,i) => {
    const summary: RunSummary = {
      runId,diagramId:'d',startedAt:'2026-01-01T10:00:00Z',finishedAt:'2026-01-01T10:00:10Z',status:i === 3 ? 'running' : 'succeeded',
      usage:{inputTokens:100-i*10,cachedTokens:60,outputTokens:20,costUsd:0},order:'Orden ' + runId,eventCount:2,
    };
    const events = [
      { type:'run.started',diagramId:'d' },
      { type:'agent.request',model:i === 0 ? 'alpha':'beta' },
      { type:'check.result',nodeId:'task',checkId:'cantidad',ok:i===0 },
      { type:'supervisor.verified',met:true,forPerson:i === 1 ? 'Revisar' : '' },
    ].map((e,seq) => ({...e,runId,seq:seq+1,ts:summary.startedAt}) as RunEvent);
    return { diagram, summary, events };
  });
  const api = createMemoryApi([diagram], { pastRuns });
  const index = { runs:pastRuns.map(r=>r.summary),pending:[],queue:[],loaded:true,diagramNames:{d:'Pedido'},refresh:vi.fn() };
  const open = vi.fn();
  render(<RunsScreen api={api} nav={{section:'history'}} main={{ version:0, events:[], live:EMPTY_LIVE }} index={index} onNav={open}
    subOpen={false} onToggleSub={vi.fn()} onControlMain={vi.fn()} onAnswerMain={vi.fn()} agentNames={{}} onExport={vi.fn()}/>);
  return {api,open};
}
const pick = (id: string) => screen.getByRole('checkbox',{name:'Comparar Pedido · '+id}) as HTMLInputElement;
const click = (name:string) => userEvent.click(screen.getByRole('button',{name}));
async function choose() {
  await click('Comparar dos ejecuciones');
  await userEvent.click(pick('a'));
  await userEvent.click(pick('b'));
}
describe('Historial comparado',()=>{
  it('[R226.1][R226.2][R226.3][R226.4] conserva el orden de selección entre filtros, enseña la evidencia perdida y permite volver',async()=>{
    const {api,open}=mount();
    const compare=vi.spyOn(api,'compareRuns');
    await click('Comparar dos ejecuciones');
    expect(pick('live').disabled).toBe(true);
    await userEvent.click(pick('a'));
    const search=screen.getByLabelText('Buscar por diagrama o entrada');
    await userEvent.type(search,'Orden b');
    await userEvent.click(pick('b'));
    expect(compare).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    await click('Comparar');
    expect(compare).toHaveBeenCalledWith({before:'a',after:'b'});
    const metrics = within(await screen.findByRole('table',{name:'Tiempo y consumo'}));
    expect(metrics.getByRole('row',{name:'Tokens brutos 120 110 -10'})).toBeTruthy();
    expect(metrics.getByRole('row',{name:'Nuevos y salida 60 50 -10'})).toBeTruthy();
    expect(screen.getByText('Revisión humana pendiente')).toBeTruthy();
    expect(screen.getByText(/A superó un control que B no acredita/)).toBeTruthy();
    expect(screen.getAllByText('Diferentes')).toHaveLength(2);
    await click('Volver al historial');
    expect((screen.getByLabelText('Buscar por diagrama o entrada') as HTMLInputElement).value).toBe('Orden b');
    expect(pick('b').checked).toBe(true);
    await click('Retirar Pedido · a');
    await click('Limpiar selección');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
  it('[R226.5] ignora una respuesta tardía de otra pareja y deja consultar el detalle si la lectura falla',async()=>{
    const {api,open} = mount();
    let resolve!: (value: ApiResult<RunComparison>) => void;
    const read=api.compareRuns({before:'a',after:'b'});
    vi.spyOn(api,'compareRuns').mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockResolvedValue(fail('error','fallo de disco'));
    await choose();
    await click('Comparar');
    expect(screen.getByRole('status')).toBeTruthy();
    await click('Volver al historial');
    await userEvent.click(pick('b'));
    await userEvent.click(pick('c'));
    await click('Comparar');
    await act(async()=>resolve(await read));
    expect(screen.getByRole('alert').textContent).toContain('No se pudieron leer');
    expect(screen.queryByText('Revisión humana pendiente')).toBeNull();
    await click('Ver ejecución B');
    expect(open).toHaveBeenCalledWith({section:'history',runId:'c'});
  });
});
