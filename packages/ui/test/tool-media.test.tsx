// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RunEvent } from '@orquestador/core';
import { deriveLive, transcriptItems, type ProjectApi, type ToolMediaView } from '@orquestador/editor';
import { NodePanel } from '../src/runs/NodePanel';
import { MediaLightbox, MediaThumb } from '../src/runs/ToolMedia';

let seq = 0;
const ev = (body: object): RunEvent => ({ runId: 'r1', seq: ++seq, ts: '2026-12-07T10:00:00.000Z', ...body }) as RunEvent;
const DATA = 'data:image/png;base64,iVBORw0KGgo=';
const events = () => [
  ev({ type: 'node.started', nodeId: 'art' }),
  ev({ type: 'agent.request', nodeId: 'art', agentId: 'artista', attempt: 1, input: { text: 'Modela el cofre', files: [] } }),
  ev({ type: 'tool.called', nodeId: 'art', tool: 'mcp__blender__look', input: {} }),
  ev({ type: 'tool.result', nodeId: 'art', tool: 'mcp__blender__look', ok: true, output: 'captura' }),
  ev({ type: 'tool.media', nodeId: 'art', tool: 'mcp__blender__look', mime: 'image/png', size: 8, mediaId: 'abcdef01' }),
  ev({ type: 'tool.media', nodeId: 'art', tool: 'mcp__blender__look', mime: 'image/png', size: 8, skipped: 'limit' }),
];
const api = () => ({ previewMedia: vi.fn(async ({ mediaId }: { mediaId: string }) => ({ ok: true, value: { path: `${mediaId}.png`, kind: 'image', source: 'run', dataUrl: DATA } })) }) as unknown as ProjectApi & { previewMedia: ReturnType<typeof vi.fn> };

describe('SPEC-100 · imágenes de las herramientas en la transcripción', () => {
  it('[R100.8] la transcripción junta las imágenes con la llamada que las devolvió', () => {
    const tool = transcriptItems(events(), 'art', []).find((i) => i.kind === 'tool');
    expect(tool).toMatchObject({ kind: 'tool', tool: 'mcp__blender__look', ok: true, media: [{ mediaId: 'abcdef01', mime: 'image/png', size: 8 }, { skipped: 'limit', mime: 'image/png', size: 8 }] });
  });

  it('[R100.8] el panel del paso enseña la miniatura bajo las herramientas y la abre en grande; la saltada dice por qué', async () => {
    const a = api();
    function Host() {
      const [open, setOpen] = useState<string>();
      const evs = events();
      return (
        <>
          <NodePanel events={evs} live={deriveLive(evs)} nodeId="art" nodePath={[]} label="Artista" onAnswer={vi.fn()} renderMedia={(m: ToolMediaView) => <MediaThumb api={a} runId="r1" media={m} onOpen={setOpen} />} />
          {open && <MediaLightbox api={a} runId="r1" mediaId={open} onClose={() => setOpen(undefined)} />}
        </>
      );
    }
    render(<Host />);
    const strip = screen.getByRole('list', { name: 'Imágenes que devolvió la herramienta (2)' });
    expect(within(strip).getByText('Imagen no guardada: límite de la ejecución')).toBeTruthy();
    const thumb = within(strip).getByRole('button', { name: 'Ver la imagen en grande' });
    expect(((await within(thumb).findByRole('img')) as HTMLImageElement).src).toBe(DATA);
    expect(a.previewMedia).toHaveBeenCalledWith({ runId: 'r1', mediaId: 'abcdef01' });
    await userEvent.click(thumb);
    const dialog = screen.getByRole('dialog', { name: 'Imagen que devolvió una herramienta' });
    expect(((await within(dialog).findByRole('img')) as HTMLImageElement).src).toBe(DATA);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
