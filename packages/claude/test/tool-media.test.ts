import { describe, expect, it } from 'vitest';
import { newAgent } from '@orquestador/core';
import { MEDIA_RULE, MessageMapper, buildSystemPrompt, type SdkMessage } from '../src';

const B64 = Buffer.from([137, 80, 78, 71]).toString('base64');

describe('SPEC-100 · imágenes en los resultados de herramientas', () => {
  it('[R100.5] el mapper conserva las imágenes del resultado aparte del texto', () => {
    const m = new MessageMapper();
    m.map({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__blender__look', input: {} }] } } as SdkMessage);
    const out = m.map({
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 't1',
            content: [
              { type: 'text', text: 'Vista de la cámara' },
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: B64 } },
              { type: 'image', source: { type: 'url', url: 'https://x' } },
              { type: 'image', source: { type: 'base64', media_type: 'text/plain', data: B64 } },
            ],
          },
        ],
      },
    } as SdkMessage);
    expect(out[0]).toMatchObject({ type: 'tool_result', tool: 'mcp__blender__look', ok: true, output: 'Vista de la cámara', id: 't1' });
    const media = out.filter((e) => e.type === 'tool_media');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ type: 'tool_media', tool: 'mcp__blender__look', mime: 'image/png', id: 't1' });
    expect(Array.from((media[0] as { bytes: Uint8Array }).bytes)).toEqual([137, 80, 78, 71]);
  });

  it('[R100.5] un resultado de solo texto no trae imágenes', () => {
    const out = new MessageMapper().map({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'hola' }] } } as SdkMessage);
    expect(out.map((e) => e.type)).toEqual(['tool_result']);
  });
});

describe('SPEC-100 · pista a los agentes con MCP', () => {
  it('[R100.10] el prompt de un agente con MCP pide guardar lo generado en la carpeta y exportar a .glb, una vez; sin MCP, no', () => {
    const withMcp = buildSystemPrompt({ ...newAgent('art', 'Artista'), mcpIds: ['blender'] }, [], [], { text: '(vacía)' });
    expect(withMcp.split(MEDIA_RULE)).toHaveLength(2);
    expect(MEDIA_RULE).toContain('.glb');
    expect(buildSystemPrompt(newAgent('dev', 'Dev'), [], [], { text: '(vacía)' })).not.toContain(MEDIA_RULE);
  });
});
