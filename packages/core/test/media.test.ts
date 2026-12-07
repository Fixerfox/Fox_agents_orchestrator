import { describe, expect, it } from 'vitest';
import { MEDIA_LIMITS, MediaQuota, MockDecider, Orchestrator, type AgentAdapter, type MediaStore, type RunEvent } from '../src';
import { chain } from './helpers';

const png = (n: number) => new Uint8Array(n);

function memoryStore(): MediaStore & { saved: { runId: string; mime: string; size: number }[] } {
  const saved: { runId: string; mime: string; size: number }[] = [];
  return { saved, save: async (runId, bytes, mime) => (saved.push({ runId, mime, size: bytes.byteLength }), `m${saved.length}aaaaa`) };
}

describe('SPEC-100 · imágenes de las herramientas', () => {
  it('[R100.6] el paso guarda la imagen de una herramienta y emite tool.media con su id', async () => {
    const adapter: AgentAdapter = {
      async *run() {
        yield { type: 'tool_call', tool: 'mcp__blender__look', input: {} };
        yield { type: 'tool_result', tool: 'mcp__blender__look', ok: true, output: 'captura' };
        yield { type: 'tool_media', tool: 'mcp__blender__look', mime: 'image/png', bytes: png(1234) };
        yield { type: 'result', text: 'hecho' };
      },
    };
    const media = memoryStore();
    const orch = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider(), media });
    const h = orch.start(chain(['a']), 'pinta');
    const events: RunEvent[] = [];
    h.bus.subscribe((e) => events.push(e));
    await h.result;
    const ev = [...h.bus.history(), ...events].find((e) => e.type === 'tool.media');
    expect(ev).toMatchObject({ type: 'tool.media', nodeId: 'a', tool: 'mcp__blender__look', mime: 'image/png', size: 1234, mediaId: 'm1aaaaa' });
    expect(media.saved).toEqual([{ runId: h.runId, mime: 'image/png', size: 1234 }]);
  });

  it('[R100.6] sin dónde guardar, el evento dice que no se guardó y el paso sigue', async () => {
    const adapter: AgentAdapter = {
      async *run() {
        yield { type: 'tool_media', tool: 'gen', mime: 'image/png', bytes: png(10) };
        yield { type: 'result', text: 'ok' };
      },
    };
    const h = new Orchestrator({ getAdapter: () => adapter, decider: new MockDecider() }).start(chain(['a']), 'x');
    expect((await h.result).status).toBe('succeeded');
    expect(h.bus.history().find((e) => e.type === 'tool.media')).toMatchObject({ skipped: 'unavailable', size: 10 });
  });

  it('[R100.6] límites por imagen, por número y por tamaño total; tipos no admitidos', async () => {
    const store = memoryStore();
    const q = new MediaQuota('r1', store, { imageBytes: 100, count: 2, runBytes: 150 });
    expect(await q.record('image/svg+xml', png(1))).toEqual({ skipped: 'type' });
    expect(await q.record('image/png', png(101))).toEqual({ skipped: 'limit' });
    expect((await q.record('image/png', png(100))).mediaId).toBeDefined();
    expect(await q.record('image/jpeg', png(60))).toEqual({ skipped: 'limit' }); // 160 > 150
    expect((await q.record('image/webp', png(50))).mediaId).toBeDefined();
    expect(await q.record('image/gif', png(1))).toEqual({ skipped: 'limit' }); // ya hay 2
    expect(store.saved).toHaveLength(2);
    expect(MEDIA_LIMITS).toEqual({ imageBytes: 10 * 1024 * 1024, count: 300, runBytes: 200 * 1024 * 1024 });
  });

  it('[R100.6] si el almacén falla, no cuenta y lo dice', async () => {
    const q = new MediaQuota('r1', { save: async () => Promise.reject(new Error('disco lleno')) }, { imageBytes: 10, count: 1, runBytes: 10 });
    expect(await q.record('image/png', png(5))).toEqual({ skipped: 'error' });
    const ok = new MediaQuota('r1', memoryStore(), { imageBytes: 10, count: 1, runBytes: 10 });
    expect((await ok.record('image/png', png(5))).mediaId).toBeDefined();
  });
});
