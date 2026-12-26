// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_UNANSWERED, validateDiagram, type Diagram, type DiagramNode } from '@orquestador/core';
import { createDiagram, EditorSession, ok } from '@orquestador/editor';
import { App } from '../src/App';
import { buildFlowNodes } from '../src/diagrams/Canvas';
import { createMemoryApi } from '../src/memoryApi';
import { launchProblems } from '../src/runs/launchProblems';
import { useLaunchRepair, type LaunchDraft } from '../src/runs/useLaunchRepair';

function chain(id: string, name: string, ...steps: DiagramNode[]): Diagram {
  const nodes: DiagramNode[] = [{ id: 'entry', kind: 'entry' }, ...steps, { id: 'output', kind: 'output' }];
  return { id, name, schemaVersion: 1, nodes, edges: nodes.slice(1).map((n, i) => ({ id: 'edge-' + i, from: nodes[i]!.id, to: n.id })) };
}
const issue = (id: string, label: string): DiagramNode => ({ id, label, kind: 'agent' });
const warning: DiagramNode = { id: 'warn', kind: 'agent', agentId: 'ana', label: 'Análisis', extra: { skillIds: ['una'] } };
const loop: DiagramNode = { id: 'loop', kind: 'loop', label: 'Verificación', loop: { mode: 'count', count: 2, maxIterations: 1, body: createDiagram('body', 'Interior') } };
const sub = (version: number | 'latest' = 'latest'): DiagramNode => ({ id: 'sub', kind: 'subdiagram', label: 'Compartido', subdiagram: { templateId: 'c', version } });
const open = async (steps: DiagramNode[], children: Diagram[] = [], setup?: (api: ReturnType<typeof createMemoryApi>) => void) => {
  const api = createMemoryApi([createDiagram('a', 'Alfa'), chain('b', 'Beta', ...steps), ...children], {
    attachPick: [{ name: 'uno.png', size: 12 }, { name: 'dos.png', size: 35 }],
  });
  const start = vi.spyOn(api, 'startRun');
  const confirm = vi.fn(() => true);
  render(<App initialProject="Juego" api={api} confirm={confirm} />);
  await userEvent.click(screen.getByRole('button', { name: /^Proyecto «/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Abrir proyecto' }));
  await userEvent.click(screen.getByRole('button', { name: 'Trabajos' }));
  const card = within(await screen.findByRole('listitem', { name: 'Beta' }));
  setup?.(api);
  await userEvent.click(card.getByRole('button', { name: /Lanzar «Beta»|Revisar lanzamiento/ }));
  const d = within(await screen.findByRole('dialog', { name: 'Ejecutar «Beta»' }));
  await userEvent.type(d.getByLabelText('Entrada'), 'Revisar el informe');
  return { api, start, d, confirm };
};
const back = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Volver al lanzamiento' }));
  return within(await screen.findByRole('dialog', { name: 'Ejecutar «Beta»' }));
};

describe('SPEC-222 · corregir desde el lanzamiento', () => {
  it('[R222.2] separa los pasos sin posición en el lienzo sin cambiar el documento ni mover los ya colocados', () => {
    const diagram = chain('b', 'Beta', issue('a','Uno'), issue('b','Dos'), issue('c','Tres'), issue('d','Cuatro'));
    diagram.nodes[0]!.position = { x: 40, y: 440 };
    const before = structuredClone(diagram);
    const nodes = buildFlowNodes(diagram, [], {});
    expect(nodes[0]?.position).toEqual({ x: 40, y: 440 });
    for (const [i, node] of nodes.entries()) for (const other of nodes.slice(0, i)) {
      expect(Math.abs(node.position.x - other.position.x) >= 240 || Math.abs(node.position.y - other.position.y) >= 135).toBe(true);
    }
    expect(diagram).toEqual(before);
  });

  it('[R222.1][R222.4] un rechazo al resolver el subdiagrama muestra un fallo seguro sin dejar el diálogo comprobando', async () => {
    const { d, start } = await open([sub()], [], api => {
      const read = api.loadDiagram;
      vi.spyOn(api, 'loadDiagram').mockImplementation(id => id === 'c' ? Promise.reject(new Error('interno')) : read(id));
    });
    expect(await d.findByText(/No se pudo comprobar el diagrama/)).toBeTruthy();
    expect(d.queryByText(/interno|Comprobando el lanzamiento/)).toBeNull();
    fireEvent.keyDown(d.getByLabelText('Entrada'), { key: 'Enter', ctrlKey: true });
    expect(start).not.toHaveBeenCalled();
  });

  it('[R222.1] varios caminos equivalentes a un mismo documento solo lo cargan y revisan una vez', async () => {
    const references = (templateId: string) => Array.from({ length: 10 }, (_, n): DiagramNode => ({ ...sub(), id: 'ref-' + n, subdiagram: { templateId, version: 'latest' } }));
    const api = createMemoryApi([chain('c', 'Compartido', ...references('d')), chain('d', 'Interior', issue('x', 'Error'))]);
    const load = vi.spyOn(api, 'loadDiagram');
    const result = await launchProblems(chain('b', 'Beta', ...references('c')), api, false);
    expect(load).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(1);
    expect(result[0]?.nodeId).toBe('x');
  });

  it('[R222.2][R222.3] cancelar la salida de A conserva sus cambios y reabrir otro proyecto homónimo descarta el borrador', async () => {
    const diagram = chain('b', 'Beta', issue('x', 'Error'));
    const api = createMemoryApi([diagram]);
    await api.openProject();
    const session = new EditorSession(createDiagram('a', 'Alfa'));
    session.rename('Cambios');
    const save = vi.fn(async () => session.markSaved());
    const confirm = vi.fn(() => false);
    const fail = vi.fn();
    const opened = { name: 'Proyecto de prueba' };
    const { result, rerender } = renderHook(project => useLaunchRepair({ api, opened: project, confirm, save, session, fail, sharedFans: false, openProblem: vi.fn() }), { initialProps: opened });
    const draft: LaunchDraft = { input: 'privado', limit: '', files: [{ kind: 'attachment', id: 'a', name: 'a', size: 2, image: false }], engine: 'simulated', stay: false, whenBusy: 'parallel', watched: true, unanswered: DEFAULT_UNANSWERED };
    const [problem] = await launchProblems(diagram, api, false);
    act(() => result.current.setDialog({ diagram }));
    await act(() => result.current.visit(problem!, draft));
    expect(confirm).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(session.getSnapshot().dirty).toBe(true);
    expect(session.diagram.name).toBe('Cambios');
    expect(result.current.dialog?.diagram.id).toBe('b');
    confirm.mockReturnValue(true);
    session.setReadOnly(true);
    await act(() => result.current.visit(problem!, draft));
    expect(session.diagram.id).toBe('a');
    session.setReadOnly(false);
    await act(() => result.current.visit(problem!, draft));
    expect(session.diagram.id).toBe('b');
    expect(result.current.pending?.draft.input).toBe('privado');
    const check = vi.spyOn(api, 'checkRunInputs');
    await api.closeProject();
    await act(() => result.current.resume());
    expect(fail).toHaveBeenCalledWith(expect.stringContaining('proyecto de destino'));
    rerender({ ...opened });
    expect(result.current.pending).toBeUndefined();
    expect(result.current.dialog).toBeUndefined();
    expect(check).not.toHaveBeenCalled();
  });

  it('[R222.1][R222.4] distingue avisos de dos errores y bloquea tanto botón como atajo', async () => {
    const steps = [warning, issue('uno', 'Primero'), issue('dos', 'Segundo')];
    const { start, d } = await open(steps);
    expect(validateDiagram(chain('b', 'Beta', ...steps)).map(i => i.nodeId)).toEqual(['uno', 'dos']);
    expect(d.getByText('2 bloqueos · 1 aviso')).toBeTruthy();
    expect(d.getByText('«Primero» no tiene agente asignado')).toBeTruthy();
    expect(d.getByText('«Segundo» no tiene agente asignado')).toBeTruthy();
    const launch = d.getByRole('button', { name: 'Lanzar y ver la ejecución' }) as HTMLButtonElement;
    expect(launch.disabled).toBe(true);
    fireEvent.click(launch);
    fireEvent.keyDown(d.getByLabelText('Entrada'), { key: 'Enter', ctrlKey: true });
    expect(start).not.toHaveBeenCalled();
    const first = d.getByRole('button', { name: /^Ir al primer bloqueo/ });
    first.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(d.getByRole('button', { name: /^Ir al problema · Beta › Segundo/ }));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect((document.activeElement as HTMLInputElement).value).toBe('Segundo'));
    const restored = await back();
    await waitFor(() => expect(document.activeElement).toBe(restored.getByRole('button', { name: /^Ir al primer bloqueo/ })));
    expect(start).not.toHaveBeenCalled();
  });

  it('[R222.1][R222.4] un aviso del editor no impide lanzar una vez mediante teclado', async () => {
    const { d, start } = await open([warning]);
    expect(d.getByText('0 bloqueos · 1 aviso')).toBeTruthy();
    fireEvent.keyDown(d.getByLabelText('Entrada'), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });

  it('[R222.2] abre el nivel general de un subdiagrama sin elegir un nodo y conserva la raíz', async () => {
    const broken = chain('c', 'Calidad');
    broken.edges = [];
    broken.nodes = [{ id: 'entry', kind: 'entry' }];
    const { d, start } = await open([sub()], [broken]);
    expect(d.getByText(/Beta › Compartido › Calidad/)).toBeTruthy();
    expect(d.getByText('Debe haber exactamente una salida')).toBeTruthy();
    await userEvent.click(d.getByRole('button', { name: /^Ir al primer bloqueo/ }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Volver al lanzamiento' })));
    expect(document.querySelector('.orq-inspector [data-field="label"]')).toBeNull();
    expect((await back()).getByText('Debe haber exactamente una salida')).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
  });

  it('[R222.2] conserva la ruta de bucle y corrige versiones fijadas o ausentes desde la referencia', async () => {
    const body = chain('body', 'Interior', issue('x', 'Validar'));
    const c = chain('c', 'Calidad', { ...loop, loop: { ...loop.loop!, count: 1, body } });
    const api = createMemoryApi([c]);
    const inspect = (version: number | 'latest') => launchProblems(chain('b', 'Beta', sub(version)), api, false);
    expect(await inspect('latest')).toMatchObject([{ diagramId: 'c', path: ['loop'], nodeId: 'x', location: 'Beta › Compartido › Calidad › Verificación › Validar' }]);
    expect(await inspect(3)).toMatchObject([{ diagramId: 'b', path: [], nodeId: 'sub', message: expect.stringContaining('Versión fijada') }]);
    api.saved.delete('c');
    expect(await inspect('latest')).toMatchObject([{ diagramId: 'b', nodeId: 'sub', message: expect.stringContaining('No se encuentra') }]);
  });

  it('[R222.2][R222.3] edita el subdiagrama correcto, conserva opciones y bloquea solo el adjunto retirado', async () => {
    const { api, d, start } = await open([sub()], [chain('c', 'Calidad', loop)]);
    await userEvent.type(d.getByLabelText('Presupuesto (tokens)'), '1400');
    await userEvent.click(d.getByRole('checkbox', { name: 'Quedarme donde estoy' }));
    await userEvent.click(d.getByRole('button', { name: 'Adjuntar' }));
    const check = vi.spyOn(api, 'checkRunInputs').mockResolvedValue(ok({ attachments: ['att-1'], files: [] }));
    await userEvent.click(d.getByRole('button', { name: /^Ir al primer bloqueo/ }));
    await waitFor(() => expect((document.activeElement as HTMLInputElement).value).toBe('Verificación'));
    const limit = screen.getByLabelText('Máximo de iteraciones');
    fireEvent.change(limit, { target: { value: '2' } });
    fireEvent.blur(limit);
    const restored = await back();
    expect(check).toHaveBeenCalledWith({ attachments: ['att-1', 'att-2'], files: [] });
    expect(restored.getByText('0 bloqueos · 0 avisos')).toBeTruthy();
    expect((restored.getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('Revisar el informe');
    expect((restored.getByLabelText('Presupuesto (tokens)') as HTMLInputElement).value).toBe('1400');
    const go = restored.getByRole('button', { name: 'Lanzar' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(restored.getByText(/Ya no está disponible/).closest('li')?.textContent).toContain('uno.png');
    fireEvent.keyDown(restored.getByLabelText('Entrada'), { key: 'Enter', metaKey: true });
    await userEvent.click(restored.getByRole('button', { name: 'Quitar «uno.png»' }));
    expect(start).not.toHaveBeenCalled();
    await userEvent.click(go);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ diagramId: 'b', order: 'Revisar el informe', maxTokens: 1400, attachments: ['att-2'] }));
  });
});
