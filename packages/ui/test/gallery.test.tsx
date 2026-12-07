// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RunEvent } from '@orquestador/core';
import { deriveLive, galleryItems, type ProjectApi } from '@orquestador/editor';
import { Gallery } from '../src/runs/Gallery';
import { NodePanel } from '../src/runs/NodePanel';

let seq = 0;
const ev = (body: object): RunEvent => ({ runId: 'r1', seq: ++seq, ts: '2026-12-07T10:00:00.000Z', ...body }) as RunEvent;
const events = (): RunEvent[] => [
  ev({ type: 'node.started', nodeId: 'art' }),
  ev({ type: 'file.produced', nodeId: 'art', path: 'arte/cofre.png', change: 'created' }),
  ev({ type: 'tool.media', nodeId: 'art', tool: 'mcp__blender__look', mime: 'image/png', size: 8, mediaId: 'abcdef01' }),
  ev({ type: 'tool.media', nodeId: 'art', tool: 'mcp__blender__look', mime: 'image/png', size: 8, skipped: 'limit' }),
  ev({ type: 'file.produced', nodeId: 'art', path: 'modelos/cofre.glb', change: 'created' }),
  ev({ type: 'file.produced', nodeId: 'art', path: 'arte/cofre.png', change: 'modified' }),
  ev({ type: 'file.produced', nodeId: 'art', path: 'notas.md', change: 'created' }),
  ev({ type: 'file.produced', nodeId: 'sub', nodePath: ['grupo'], path: 'mapa.stl', change: 'created' }),
];
const DATA = 'data:image/png;base64,iVBORw0KGgo=';
const api = () =>
  ({
    previewMedia: vi.fn(async () => ({ ok: true, value: { path: 'x.png', kind: 'image', source: 'run', dataUrl: DATA } })),
    previewFile: vi.fn(async ({ path }: { path: string }) => ({ ok: true, value: path.endsWith('.png') ? { path, kind: 'image', source: 'run', dataUrl: DATA } : { path, kind: 'model', format: path.split('.').pop(), url: `orq-preview://run/r1/x/${path}`, source: 'run' } })),
  }) as unknown as ProjectApi;

describe('SPEC-100 · Galería', () => {
  it('[R100.9] reúne en orden de llegada imágenes y modelos de los archivos y de las herramientas, una vez cada uno', () => {
    expect(galleryItems(events())).toEqual([
      { kind: 'file', key: 'art', path: 'arte/cofre.png', type: 'image' },
      { kind: 'media', key: 'art', tool: 'mcp__blender__look', mediaId: 'abcdef01', mime: 'image/png', size: 8 },
      { kind: 'file', key: 'art', path: 'modelos/cofre.glb', type: 'model' },
      { kind: 'file', key: 'grupo/sub', path: 'mapa.stl', type: 'model' },
    ]);
    expect(galleryItems(events(), 'grupo/sub')).toHaveLength(1);
    expect(galleryItems(events(), 'nadie')).toEqual([]);
  });

  it('[R100.9] cada elemento dice su paso y su origen, y se abre en grande (el visor, si es un modelo)', async () => {
    render(<Gallery api={api()} runId="r1" events={events()} labelOf={(k) => (k === 'art' ? 'Artista' : 'Mapa')} />);
    const list = screen.getByRole('list', { name: 'Galería' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]!.textContent).toContain('Artista · archivo');
    expect(items[1]!.textContent).toContain('Artista · mcp__blender__look');
    expect(items[3]!.textContent).toContain('Mapa · archivo');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir cofre.glb en grande' }));
    const frames = await screen.findAllByTitle('Modelo 3D');
    // La miniatura del modelo y, en la ventana, el visor completo (sin thumb=1).
    expect(frames.some((f) => !f.getAttribute('src')!.includes('thumb=1'))).toBe(true);
  });

  it('[R100.9] sin imágenes ni modelos lo dice', () => {
    render(<Gallery api={api()} runId="r1" events={[ev({ type: 'file.produced', nodeId: 'a', path: 'a.md' })]} labelOf={() => 'A'} />);
    expect(screen.getByText('No hay imágenes ni modelos 3D en esta ejecución.')).toBeTruthy();
  });

  it('[R100.9] la ficha del paso tiene «Galería» solo si ese paso tiene algo que enseñar', async () => {
    const evs = events();
    const a = api();
    const { unmount } = render(<NodePanel events={evs} live={deriveLive(evs)} nodeId="art" nodePath={[]} label="Artista" onAnswer={vi.fn()} renderGallery={(key) => <Gallery api={a} runId="r1" events={evs} stepKey={key} labelOf={() => 'Artista'} />} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Galería (3)' }));
    expect(within(screen.getByRole('list', { name: 'Galería' })).getAllByRole('listitem')).toHaveLength(3);
    unmount();
    render(<NodePanel events={evs} live={deriveLive(evs)} nodeId="otro" nodePath={[]} label="Otro" onAnswer={vi.fn()} renderGallery={() => null} />);
    expect(screen.queryByRole('tab', { name: /Galería/ })).toBeNull();
  });
});
