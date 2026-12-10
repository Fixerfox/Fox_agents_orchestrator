import { describe, expect, it } from 'vitest';
import { diagramLabelOf, type Diagram, type DiagramNode, type RunEvent } from '@orquestador/core';
import { activeSteps, attentionOutside, deriveLive, EditorSession, groupTimeline, isFromEvents, runInner, runProgress, runTimeline, subdiagramProgress } from '../src';

const T0 = Date.parse('2026-12-10T10:00:00.000Z');
const agent = (id: string, label: string): DiagramNode => ({ id, kind: 'agent', agentId: `ag-${id}`, label });
const flow = (id: string, name: string, nodes: DiagramNode[]): Diagram => ({ id, name, schemaVersion: 1, nodes: [{ id: 'entry', kind: 'entry' }, ...nodes, { id: 'output', kind: 'output' }], edges: [] });
const sub = (id: string, label: string, templateId: string): DiagramNode => ({ id, kind: 'subdiagram', label, subdiagram: { templateId, version: 'latest' } });

/** Dos departamentos con los mismos ids dentro, y uno de ellos con un bucle que lleva otro subdiagrama. */
const QA = flow('qa', 'QA', [agent('agent-1', 'Probar')]);
const ARTE = flow('arte', 'Arte', [agent('agent-1', 'Bocetos'), agent('agent-2', 'Modelos')]);
const DISENO = flow('diseno', 'Diseño', [
  agent('agent-1', 'Economía'),
  agent('agent-2', 'Niveles'),
  { id: 'loop-1', kind: 'loop', label: 'Pulir', loop: { body: flow('pulir', 'Pulir', [sub('s', 'Pruebas', 'qa')]), mode: 'count', count: 3, maxIterations: 3 } } as DiagramNode,
]);
const MAIN = flow('main', 'Juego', [sub('d1', 'Dept. Diseño', 'diseno'), sub('d2', 'Dept. Arte', 'arte')]);
const COPIES = [DISENO, ARTE, QA];

let seq = 0;
const ev = (s: number, path: string, body: Record<string, unknown>) => ({ runId: 'r', seq: ++seq, ts: new Date(T0 + s * 1000).toISOString(), ...(path ? { nodePath: path.split('/') } : {}), ...body }) as unknown as RunEvent;
const started = (s: number, path: string, nodeId: string) => ev(s, path, { type: 'node.started', nodeId });
const finished = (s: number, path: string, nodeId: string, status = 'succeeded') => ev(s, path, { type: 'node.finished', nodeId, status });
const usage = (s: number, path: string, nodeId: string, n: number) => ev(s, path, { type: 'agent.usage', nodeId, inputTokens: n, outputTokens: n, costUsd: n / 1000, cachedTokens: n / 2 });

const EVENTS: RunEvent[] = [
  ev(0, '', { type: 'run.started', diagramId: 'main' }),
  started(1, '', 'd1'),
  started(1, '', 'd2'),
  started(1, 'd1', 'entry'),
  started(2, 'd1', 'agent-1'),
  usage(3, 'd1', 'agent-1', 100),
  finished(4, 'd1', 'agent-1'),
  started(4, 'd1', 'agent-2'),
  ev(5, 'd1', { type: 'tool.called', nodeId: 'agent-2', tool: 'Read', input: {} }),
  ev(6, 'd1', { type: 'tool.called', nodeId: 'agent-2', tool: 'Edit', input: {} }),
  started(6, 'd1', 'loop-1'),
  ev(6, 'd1', { type: 'loop.iteration', loopId: 'loop-1', n: 2, max: 3, verdict: 'continue' }),
  started(7, 'd1/loop-1', 's'),
  started(8, 'd1/loop-1/s', 'agent-1'),
  usage(9, 'd1/loop-1/s', 'agent-1', 10),
  ev(9, 'd1/loop-1/s', { type: 'agent.question', nodeId: 'agent-1', questionId: 'q1', text: '¿Sigo?' }),
  started(2, 'd2', 'agent-1'),
  finished(5, 'd2', 'agent-1', 'failed'),
  ev(6, 'd2', { type: 'supervisor.alert', nodeId: 'agent-1', rule: 'x', severity: 'warning', detail: 'ojo' }),
];
const inner = runInner(COPIES, () => EVENTS);

describe('SPEC-104 · niveles de una ejecución', () => {
  it('[R104.3] los nombres se resuelven por la ruta completa, en bucles y subdiagramas, con ids repetidos', () => {
    const label = diagramLabelOf(MAIN, COPIES);
    expect(label('agent-1', ['d1'])).toBe('Economía');
    expect(label('agent-1', ['d2'])).toBe('Bocetos');
    expect(label('agent-1', ['d1', 'loop-1', 's'])).toBe('Probar');
    // Sin la copia, el id: nunca el nombre de otro paso con el mismo.
    expect(diagramLabelOf(MAIN)('agent-1', ['d1'])).toBe('agent-1');
  });

  it('[R104.4] el avance cuenta los pasos de su nivel, dice la vuelta del bucle y suma lo de dentro', () => {
    const live = deriveLive(EVENTS);
    const p = subdiagramProgress(DISENO, live, ['d1']);
    expect([p.done, p.total]).toEqual([1, 3]);
    expect(p.active.map((a) => [a.label, a.loop?.n])).toEqual([['Niveles', undefined], ['Pulir', 2]]);
    expect(p.waiting).toEqual(['d1/loop-1/s/agent-1']);
    expect(p.usage).toEqual({ inputTokens: 110, outputTokens: 110, costUsd: 0.11, cachedTokens: 55 });
    expect(live.usage.inputTokens).toBe(110);
  });

  it('[R104.5][R104.6] hay avance de cada subdiagrama, y lo que pide atención sube a todos los que lo contienen', () => {
    const all = runProgress(MAIN, deriveLive(EVENTS), inner);
    expect(Object.keys(all).sort()).toEqual(['d1', 'd1/loop-1/s', 'd2']);
    expect(all['d1/loop-1/s']!.waiting).toEqual(['d1/loop-1/s/agent-1']);
    expect(all['d1']!.waiting).toEqual(['d1/loop-1/s/agent-1']);
    expect(all['d2']).toMatchObject({ failed: ['d2/agent-1'], alerts: ['d2/agent-1'], waiting: [] });
    // Si el departamento acabó bien por otro camino, su fallo de dentro ya no pide nada.
    expect(runProgress(MAIN, deriveLive([...EVENTS, finished(20, '', 'd2')]), inner)['d2']!.failed).toEqual([]);
  });

  it('[R104.7][R104.8] la sesión entra en subdiagramas y bucles, con sus migas, y editando solo en bucles', () => {
    const s = new EditorSession(MAIN, inner);
    s.enter('d1');
    s.enter('loop-1');
    s.enter('s');
    expect(s.getSnapshot().crumbs.map((c) => c.label)).toEqual(['Juego', 'Dept. Diseño', 'Pulir', 'Pruebas']);
    expect(s.getSnapshot().level.id).toBe('qa');
    s.up();
    expect(s.getSnapshot().path).toEqual(['d1', 'loop-1']);
    expect(() => new EditorSession(MAIN).enter('d1')).toThrow();
  });

  it('[R104.9] avisa de lo que pide atención fuera del nivel que se mira, y solo mientras corre', () => {
    const live = deriveLive(EVENTS);
    expect(attentionOutside(live, ['d2'])).toEqual({ key: 'd1/loop-1/s/agent-1', kind: 'waiting' });
    expect(attentionOutside(live, ['d1'])).toEqual({ key: 'd2/agent-1', kind: 'failed' });
    expect(attentionOutside(live, [])).toBeUndefined();
    expect(attentionOutside({ ...live, status: 'failed' }, ['d1'])).toBeUndefined();
  });

  it('[R104.11] «Ahora mismo» da el paso concreto, no su contenedor, con su última herramienta', () => {
    expect(activeSteps(EVENTS, deriveLive(EVENTS)).map((s) => [s.key, s.status, s.tool]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1))).toEqual([
      ['d1/agent-2', 'running', 'Edit'],
      ['d1/loop-1/s/agent-1', 'waiting_input', undefined],
      // Dentro ya no trabaja nadie: entonces sí sale el contenedor.
      ['d2', 'running', undefined],
    ]);
  });

  it('[R104.12] el cronograma pone los pasos de cada subdiagrama debajo del suyo, y plegado no salen', () => {
    const { steps } = runTimeline(EVENTS, T0 + 10_000);
    const groups = new Set(['d1', 'd1/loop-1/s', 'd2']);
    expect(groupTimeline(steps, groups).map((r) => `${r.depth} ${r.step.key}`)).toEqual(['0 d1', '1 d1/agent-1', '1 d1/agent-2', '1 d1/loop-1', '1 d1/loop-1/s', '2 d1/loop-1/s/agent-1', '0 d2', '1 d2/agent-1']);
    expect(groupTimeline(steps, groups, new Set(['d1'])).map((r) => r.step.key)).toEqual(['d1', 'd2', 'd2/agent-1']);
  });

  it('[R104.13] sin copia, el nivel sale de los eventos con el nombre de los agentes; lo reutilizado lo dice', () => {
    const events = [...EVENTS, ev(3, 'd2', { type: 'agent.request', nodeId: 'agent-1', agentId: 'ag', attempt: 1, input: { text: '' } })];
    const old = runInner([], () => events, (id) => (id === 'ag' ? 'Dibujante' : undefined));
    const level = old(MAIN.nodes[2]!, [])!;
    expect(isFromEvents(level)).toBe(true);
    expect(level.nodes.map((n) => [n.id, n.label])).toEqual([['agent-1', 'Dibujante']]);
    expect(isFromEvents(ARTE)).toBe(false);
    const reused = deriveLive([started(1, '', 'd1'), ev(1, '', { type: 'node.reused', nodeId: 'd1', fromRunId: 'r0' }), finished(1, '', 'd1')]);
    expect(subdiagramProgress(DISENO, reused, ['d1'])).toMatchObject({ reused: true, done: 3, total: 3 });
  });

  it('[R104.15] con 100 pasos en 12 subdiagramas y 5000 eventos, recalcular el avance tarda menos de 16 ms', () => {
    const copies = Array.from({ length: 12 }, (_, i) => flow(`t${i}`, `T${i}`, Array.from({ length: 9 }, (_, j) => agent(`agent-${j}`, `Paso ${j}`))));
    const main = flow('m', 'M', copies.map((c, i) => sub(`s${i}`, c.name, c.id)));
    const events: RunEvent[] = [];
    for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) events.push(started(1, `s${i}`, `agent-${j}`));
    while (events.length < 5000) events.push(usage(2, `s${events.length % 12}`, `agent-${events.length % 9}`, 10));
    const live = deriveLive(events);
    const look = runInner(copies, () => events);
    runProgress(main, live, look);
    const times = Array.from({ length: 5 }, () => {
      const t = performance.now();
      runProgress(main, live, look);
      return performance.now() - t;
    });
    expect(Math.min(...times)).toBeLessThan(16);
  });
});
