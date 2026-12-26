// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RunDialog } from '../src/runs/RunDialog';
import { createMemoryApi } from '../src/memoryApi';
import { DEFAULT_UNANSWERED, FROM_HERE } from '@orquestador/core';
import type { LaunchDraft } from '../src/runs/useLaunchRepair';

const file = (name: string, bytes = 3, type = 'image/png') => {
  const f = new File([new Uint8Array(bytes)], name, { type });
  // jsdom no implementa arrayBuffer en File.
  Object.defineProperty(f, 'arrayBuffer', { value: async () => new Uint8Array(bytes).buffer });
  return f;
};

function open(o: Partial<Parameters<typeof RunDialog>[0]> = {}, api = createMemoryApi([], { attachPick: [{ name: 'briefing.pdf', size: 1_258_291 }], projectPick: [{ path: 'docs/estilo.md', size: 3000 }] })) {
  const onStart = vi.fn();
  const onClose = vi.fn();
  render(<RunDialog diagramName="Generador" engine="claude" runnable onEngine={vi.fn()} onStart={onStart} onClose={onClose} deliverable={{ items: [{ kind: 'links' }, { kind: 'summary' }] }} finals={['QA']} onSaveDeliverable={vi.fn()} api={api} {...o} />);
  return { onStart, onClose, api, d: within(screen.getByRole('dialog', { name: 'Ejecutar «Generador»' })) };
}

describe('SPEC-048 · diálogo «Ejecutar» como modal', () => {
  const draft: LaunchDraft = { input: 'Volver', limit: '', files: [], stay: true, whenBusy: 'queue', watched: false, unanswered: DEFAULT_UNANSWERED, engine: 'claude' };
  const review = { draft, missing: [], issues: [], checking: false, error: undefined, visit: vi.fn() };

  it('[R222.3][R222.4] al volver, revisa la rama, conserva las opciones y enfoca la acción sin ejecutarla', async () => {
    const api = createMemoryApi([], { git: { state: { repo: true, branch: 'main', commit: 'abc1234', dirty: 0, branches: ['main'] } } });
    await api.saveDiagram({ id: 'g', name: 'Generador', schemaVersion: 1, nodes: [], edges: [] });
    const git = { pick: { mode: 'new' as const, name: 'prueba/opciones', from: FROM_HERE }, branch: 'main' };
    const onLaunch = vi.fn();
    const { d } = open({ diagramId: 'g', onLaunch, developerMode: true, busyRuns: { running: 1, queued: 0 }, review: { ...review, draft: { ...draft, git } } }, api);
    const go = d.getByRole('button', { name: 'Lanzar' });
    await waitFor(() => expect(document.activeElement).toBe(go));
    expect(onLaunch).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledWith('Volver', undefined, undefined, undefined, { stay: true, git: git.pick, whenBusy: 'queue', observe: false, unanswered: DEFAULT_UNANSWERED });
  });

  it('[R222.3] si desaparece la rama exige revisar el nuevo destino', async () => {
    const api = createMemoryApi();
    const git = { pick: { mode: 'stay' as const, name: '', from: FROM_HERE }, branch: 'prueba' };
    const { d, onStart } = open({ diagramId: 'principal', review: { ...review, draft: { ...draft, git } } }, api);
    await d.findByText(/Ha cambiado la rama/);
    const go = d.getByRole('button', { name: 'Ejecutar' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await userEvent.click(d.getByRole('button', { name: 'He revisado los cambios' }));
    expect(go.disabled).toBe(false);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('[R222.4] si falla el IPC de git, sale de la comprobación sin revelar el error interno ni arrancar', async () => {
    const api = createMemoryApi();
    vi.spyOn(api, 'gitGuard').mockRejectedValue(new Error('dato privado'));
    const { d, onStart } = open({ diagramId: 'principal', review }, api);
    await d.findByText('No se pudo comprobar la rama de destino.');
    expect(d.queryByText(/dato privado|Comprobando el lanzamiento/)).toBeNull();
    fireEvent.keyDown(d.getByLabelText('Entrada'), { key: 'Enter', ctrlKey: true });
    expect(onStart).not.toHaveBeenCalled();
  });

  it('[R48.1] es un modal centrado con cabecera, pestañas, cuerpo con scroll y pie fijos; Esc, «Cerrar» y pulsar fuera lo cierran', async () => {
    const { d, onClose } = open();
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('orq-rundlg--modal');
    expect(dialog.parentElement!.className).not.toContain('orq-modal--top');
    expect(dialog.querySelector('header.orq-rundlg__head')).toBeTruthy();
    expect(dialog.querySelector('.orq-rundlg__body[role="tabpanel"]')).toBeTruthy();
    expect(dialog.querySelector('footer.orq-rundlg__foot button.orq-btn--primary')!.textContent).toMatch(/Ejecutar/);
    expect(d.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Ejecución', 'Entregable enlaces + resumen .md']);
    await userEvent.click(d.getByRole('button', { name: 'Cerrar' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.pointerDown(dialog.parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('[R48.2] «Ejecución» tiene la Entrada, el motor y el presupuesto; «Entregable», su panel y «Guardar en el diagrama»', async () => {
    const { d } = open();
    expect(d.getByLabelText('Entrada')).toBeTruthy();
    expect(d.getByLabelText('Presupuesto (tokens)')).toBeTruthy();
    expect(d.queryByRole('group', { name: 'Qué quieres al final' })).toBeNull();
    await userEvent.click(d.getByRole('tab', { name: /Entregable/ }));
    expect(d.getByRole('tab', { name: /Entregable/ }).getAttribute('aria-selected')).toBe('true');
    expect(d.getByRole('group', { name: 'Qué quieres al final' })).toBeTruthy();
    expect(d.getByRole('button', { name: 'Guardar en el diagrama' })).toBeTruthy();
    expect(d.queryByLabelText('Entrada')).toBeNull();
    // Lo cambiado en el entregable se ve en la pestaña.
    await userEvent.click(d.getByRole('checkbox', { name: /Resumen en Markdown/ }));
    expect(d.getByRole('tab', { name: /Entregable/ }).textContent).toBe('Entregable enlaces');
    // Lo escrito en la Entrada se conserva al volver.
    await userEvent.click(d.getByRole('tab', { name: 'Ejecución' }));
    await userEvent.type(d.getByLabelText('Entrada'), 'hola');
    await userEvent.click(d.getByRole('tab', { name: /Entregable/ }));
    await userEvent.click(d.getByRole('tab', { name: 'Ejecución' }));
    expect((d.getByLabelText('Entrada') as HTMLTextAreaElement).value).toBe('hola');
  });

  it('[R48.3] «Adjuntar», «Del proyecto…», arrastrar y pegar añaden fichas que se pueden quitar; se ejecuta solo con archivos', async () => {
    const { d, onStart } = open();
    const run = () => d.getByRole('button', { name: 'Ejecutar' }) as HTMLButtonElement;
    expect(run().disabled).toBe(true);
    await userEvent.click(d.getByRole('button', { name: 'Adjuntar' }));
    await userEvent.click(d.getByRole('button', { name: 'Del proyecto…' }));
    const zone = d.getByLabelText('Entrada').closest('.orq-rundlg__input')!;
    fireEvent.drop(zone, { dataTransfer: { files: [file('boceto.png')], types: ['Files'] } });
    fireEvent.paste(d.getByLabelText('Entrada'), { clipboardData: { files: [file('captura.png')] } });
    const list = within(await d.findByRole('list', { name: 'Archivos de la entrada' }));
    await waitFor(() => expect(list.getAllByRole('listitem')).toHaveLength(4));
    expect(list.getByText('briefing.pdf')).toBeTruthy();
    expect(list.getByText('1,2 MB')).toBeTruthy();
    expect(list.getByText('del proyecto · 3 KB')).toBeTruthy();
    expect(list.getByText('boceto.png')).toBeTruthy();
    await userEvent.click(list.getByRole('button', { name: 'Quitar «captura.png»' }));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    expect(d.getByText('3 archivo(s) en la entrada')).toBeTruthy();
    expect(run().disabled).toBe(false);
    await userEvent.click(run());
    expect(onStart).toHaveBeenCalledWith('', undefined, undefined, { attachments: ['att-1', 'att-2'], files: ['docs/estilo.md'] });
  });

  it('[R48.3] un archivo de más de 20 MB se rechaza con un aviso', async () => {
    const { d } = open();
    fireEvent.drop(d.getByLabelText('Entrada').closest('.orq-rundlg__input')!, { dataTransfer: { files: [file('video.mp4', 20 * 1024 * 1024 + 1)], types: ['Files'] } });
    expect((await d.findByRole('alert')).textContent).toBe('«video.mp4» supera los 20 MB.');
    expect(d.queryByRole('list', { name: 'Archivos de la entrada' })).toBeNull();
  });

  it('[R48.3] sin api no se ofrecen adjuntos y se ejecuta como antes', async () => {
    const onStart = vi.fn();
    render(<RunDialog diagramName="Generador" engine="simulated" runnable onEngine={vi.fn()} onStart={onStart} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Adjuntar' })).toBeNull();
    await userEvent.type(screen.getByLabelText('Entrada'), 'hola');
    await userEvent.click(screen.getByRole('button', { name: 'Ejecutar' }));
    expect(onStart).toHaveBeenCalledWith('hola', undefined);
  });
});
