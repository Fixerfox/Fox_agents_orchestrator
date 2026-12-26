// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventBody, RunEvent } from '@orquestador/core';
import { runFiles } from '@orquestador/editor';
import { createMemoryApi } from '../src/memoryApi';
import { FileViewer, ProjectChanges } from '../src/runs/RunFiles';
import { fileGroups } from '../src/runs/FileGroups';
import { compareFile, diffBlocks, FileDiff } from '../src/runs/FileDiff';

let seq = 0;
const ev = (body: EventBody, nodePath: string[] = []): RunEvent =>
  ({ ...body, runId: 'r1', seq: ++seq, ts: '2026-12-01T10:00:00Z', nodePath }) as RunEvent;
const request = (agentId: string, name: string, path: string[]) =>
  ev({ type: 'agent.request', nodeId: 'edit', agentId, attempt: 1, input: { text: '', files: [] }, snapshot: { name } }, path);
const file = (path: string, nodePath: string[] = [], uncertain = false) => ev({ type: 'file.produced', nodeId: 'edit', path, uncertain }, nodePath);
const events = [
  request('art', 'Arte', []), ...Array.from({ length: 17 }, (_, i) => file('assets/' + i + '.txt')),
  file('src/shared.ts'), request('tool', 'Herramientas', ['sub']), file('src/shared.ts', ['sub']),
  file('dudas.txt', ['sub'], true), file('src/shared.ts', ['sub']),
];
const original = Array.from({ length: 35 }, (_, i) => 'línea ' + (i + 1));
const modified = original.map((v, i) => i === 3 ? 'cambio A' : i === 28 ? 'cambio B' : v);
const api = () => createMemoryApi([], {
  backups: { r1: { 'src/shared.ts': original.join('\n'), 'antiguo.md': 'anterior' } },
  runFiles: { r1: { 'src/shared.ts': modified.join('\n'), 'antiguo.md': 'actual', 'dudas.txt': 'pendiente' } },
});
const label = (id: string) => id;

describe('SPEC-230 · Archivos de la ejecución', () => {
  it('[R230.1][R230.2] las agrupaciones no pierden archivos ni confunden el mismo paso de dos niveles', async () => {
    const files = runFiles(events, ['antiguo.md']);
    expect(files).toHaveLength(20);
    const group = fileGroups(files, 'agent');
    expect(group.map(g => [g.label, g.items.length])).toEqual([['Arte', 18], ['Autoría incierta', 1], ['Herramientas', 1], ['Sin agente registrado', 1]]);
    expect(group[2]!.items.map(f => f.path)).toEqual(['src/shared.ts']);
    const { container } = render(<ProjectChanges api={api()} runId="r1" finished events={events} labelOf={label}/>);
    await screen.findByText('antiguo.md');
    await userEvent.selectOptions(screen.getByLabelText('Agrupar por'), 'folder');
    expect(container.querySelectorAll('details')).toHaveLength(3);
    expect(screen.getByText('Raíz del proyecto')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Agrupar por'), 'agent');
    expect(screen.getAllByText('src/shared.ts')).toHaveLength(2);
    expect(screen.getAllByText('dudas.txt')).toHaveLength(1);
    expect(screen.getByText('Autoría incierta')).toBeTruthy();
  });

  it('[R230.1][R230.2] cambiar la agrupación conserva archivo y bloque, y el salto usa la ruta completa una sola vez', async () => {
    const service = api(), jump = vi.fn(), close = vi.fn();
    const restore = vi.spyOn(service, 'restoreBackup');
    render(<FileViewer api={service} runId="r1" events={events} path="src/shared.ts" labelOf={label} onClose={close} onStep={jump}/>);
    const nav = await screen.findByRole('navigation', { name: /· 20$/ });
    fireEvent.click(await screen.findByRole('button', { name: 'Cambio siguiente' }));
    await userEvent.selectOptions(within(nav).getByLabelText('Agrupar por'), 'agent');
    expect(nav.querySelectorAll('[aria-current=true]')).toHaveLength(2);
    expect(screen.getByText('Bloque 1 de 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ir al paso edit · sub/edit' }));
    expect(jump).toHaveBeenCalledExactlyOnceWith('sub/edit');
    expect(close).toHaveBeenCalledOnce();
    expect(restore).not.toHaveBeenCalled();
  });

  it('[R230.2] distingue autoría por paso sin arrastrar un agente anterior a otra vuelta', () => {
    const mixed = runFiles([
      request('art', 'Arte', []), file('uno.txt'), file('uno.txt', ['sub'], true),
      ev({ type: 'node.started', nodeId: 'edit' }), file('dos.txt'),
    ]);
    expect(mixed[0]!.steps.map(s => s.uncertain)).toEqual([false, true]);
    expect(mixed[1]!.steps[0]!.agents).toEqual([]);
    expect(fileGroups(mixed, 'agent').map(g => g.label)).toEqual(['Arte', 'Autoría incierta', 'Sin agente registrado']);
  });

  it('[R230.3] pliega solo tramos sin cambios y mantiene numeración, totales y vista completa', async () => {
    const { container } = render(<FileDiff before={original.join('\r\n')} after={modified.join('\n')}/>);
    expect(screen.getByText(/^\+2 −2/)).toBeTruthy();
    expect(screen.queryByText('línea 10')).toBeNull();
    expect(screen.getByText('cambio B').parentElement?.querySelector('.orq-diff__n')?.textContent).toBe('29');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar 18 líneas sin cambios' }));
    expect(screen.getByText('línea 10')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver diferencia completa' }));
    expect(container.querySelectorAll('.orq-diff li')).toHaveLength(37);
    fireEvent.click(screen.getByRole('button', { name: 'Plegar sin cambios' }));
    expect(screen.queryByText('línea 10')).toBeNull();
  });

  it('[R230.3] reconoce un cambio en textos grandes sin convertir el fichero entero en una sustitución', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => 'fila ' + i);
    const before = lines.join('\n');
    lines[1000] = '';
    const diff = diffBlocks(compareFile(before, lines.join('\n')));
    expect([diff.add, diff.del]).toEqual([1, 1]);
    expect(diff.gaps).toHaveLength(2);
    const same = diffBlocks(compareFile(before, before));
    expect(same.starts).toHaveLength(0);
    expect(same.gaps).toHaveLength(0);
  });

  it('[R230.4] siguiente y anterior recorren bloques, al cambiar de archivo se reinicia la selección', async () => {
    const { container } = render(<FileViewer api={api()} runId="r1" events={events} path="src/shared.ts" labelOf={label} onClose={vi.fn()}/>);
    const next = await screen.findByRole('button', { name: 'Cambio siguiente' });
    const prev = screen.getByRole('button', { name: 'Cambio anterior' });
    fireEvent.click(next);
    expect(screen.getByText('cambio A').parentElement?.dataset.current).toBe('true');
    fireEvent.click(prev);
    expect(screen.getByText('cambio B').parentElement?.dataset.current).toBe('true');
    fireEvent.click(next);
    expect(screen.getByText('Bloque 1 de 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /antiguo.md/ }));
    await screen.findByText('actual');
    expect(container.querySelectorAll('[data-current=true]')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /dudas.txt/ }));
    await screen.findByText('pendiente');
    expect(screen.queryByRole('button', { name: 'Cambio siguiente' })).toBeNull();
  });
});
