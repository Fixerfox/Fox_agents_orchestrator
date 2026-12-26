// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReactFlowProvider } from '@xyflow/react';
import type { Diagram } from '@orquestador/core';
import { deriveLive, EditorSession, type LiveView } from '@orquestador/editor';
import { buildFlowEdges, Canvas } from '../src/diagrams/Canvas';
import { activeRoute, stepColor } from '../src/diagrams/CanvasOrientation';
import { RunCanvas } from '../src/runs/RunCanvas';
import { runTargets } from '../src/runs/RunNavigator';

const diagram: Diagram = {
  id: 'principal', name: 'Preparar pedido', schemaVersion: 1,
  nodes: Array.from({ length: 40 }, (_, i) => ({
    id: 'n' + i, label: 'Paso ' + i,
    kind: i === 0 ? 'entry' : i === 39 ? 'output' : 'agent',
    position: { x: (i % 8) * 270, y: Math.floor(i / 8) * 181 },
  })),
  edges: [
    { id: 'a', from: 'n0', to: 'n1' }, { id: 'b', from: 'n1', to: 'n2' }, { id: 'c', from: 'n1', to: 'n3' },
    { id: 'd', from: 'n1', to: 'n4' }, { id: 'e', from: 'n4', to: 'n3' }, { id: 'f', from: 'n2', to: 'n1' },
  ],
};
const live: LiveView = {
  ...deriveLive([]), status: 'running', nodeStatus: { n2: 'running', n3: 'waiting_input', n4: 'succeeded', n5: 'failed' },
  edges: new Set(['a', 'b', 'c', 'd', 'f']),
  pending: [{ questionId: 'q', nodeId: 'n3', nodePath: [], text: '¿Qué precio?' }],
};

describe('SPEC-229 · Navegación en el lienzo', () => {
  it('[R229.1] el minimapa es opcional, se abre con teclado y no modifica el diagrama', async () => {
    const user = userEvent.setup();
    const session = new EditorSession(diagram);
    const original = session.getSnapshot();
    render(<ReactFlowProvider><Canvas session={session} onReject={vi.fn()} onSelection={vi.fn()}/></ReactFlowProvider>);
    expect(screen.queryByTestId('rf__minimap')).toBeNull();
    const toggle = await screen.findByRole('button', { name: 'Mostrar minimapa' });
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('rf__minimap').querySelector('title')?.textContent).toBe('Minimapa del nivel actual');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar minimapa' }));
    expect(screen.queryByTestId('rf__minimap')).toBeNull();
    expect(session.getSnapshot()).toBe(original);
  });

  it('[R229.2] dos ramas, retorno y nivel aislado, sin resaltar rutas sin recorrer ni animar el tramo común', () => {
    expect(activeRoute(diagram, [], live)).toEqual(new Set(['a', 'b', 'c', 'f']));
    expect(activeRoute(diagram, ['sub'], live)).toEqual(new Set());
    expect(activeRoute(diagram, [], { ...live, status: 'failed' })).toEqual(new Set());
    const edges = buildFlowEdges(diagram, [], live);
    expect(edges[0]?.style?.strokeWidth).toBe(3);
    expect(edges[0]?.animated).toBeUndefined();
    expect(edges[3]?.style).toBeUndefined();
    const colors = ['running', 'waiting_input', 'failed'].map(runStatus =>
      stepColor({ id: 'n2', type: 'orq', position: { x: 0, y: 0 }, data: { runStatus } }));
    expect(new Set(colors).size).toBe(3);
  });

  it('[R229.3] identifica el nivel, mantiene el orden y descarta rutas ausentes y preguntas duplicadas', () => {
    const inner = (node: { id: string }) => node.id === 'n8' ? diagram : undefined;
    const questions = [{ questionId: 'child', nodeId: 'n3', nodePath: ['n8'], text: '¿Qué lote?' }, ...live.pending, ...live.pending];
    expect(runTargets({ ...live, pending: questions, nodeStatus: { ...live.nodeStatus, old: 'failed' } }, diagram, inner)
      .map(t => t.key)).toEqual(['n8/n3', 'n3', 'n5']);
  });

  it('[R229.3][R229.4] recorre los pasos al pedirlo y restaura la selección y la cámara al desaparecer los avisos', async () => {
    const select = vi.fn(), restore = vi.fn();
    const view = (state: LiveView) => <RunCanvas diagram={diagram} live={state} events={[]} agentNames={{}}
      label={id => id} onSelect={select} onRestorePick={restore} picked="n6"/>;
    const { rerender } = render(view(live));
    const button = (pattern: RegExp) => screen.getByRole('button', { name: pattern });
    const transform = () => document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform;
    const selected = (id: string) => document.querySelector('[data-id="' + id + '"]')?.classList.contains('selected');
    await waitFor(() => expect(document.querySelector('[data-id="n6"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-id="n6"]')!);
    await waitFor(() => expect(selected('n6')).toBe(true));
    await waitFor(() => expect(transform()).toContain('scale(0.75)'));
    const original = transform();
    fireEvent.click(button(/Ir a pregunta · n3/));
    await waitFor(() => expect(selected('n3')).toBe(true));
    fireEvent.click(button(/Ir a fallo · n5/));
    await waitFor(() => expect(selected('n5')).toBe(true));
    rerender(view(deriveLive([])));
    expect(screen.queryByRole('button', { name: /Ir a (fallo|pregunta)/ })).toBeNull();
    expect(selected('n5')).toBe(true);
    fireEvent.click(button(/Volver a mi vista/));
    await waitFor(() => expect(selected('n6')).toBe(true));
    await waitFor(() => expect(transform()).toEqual(original));
    expect(restore).toHaveBeenCalledWith('n6');
  });
});
