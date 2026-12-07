import { describe, expect, it } from 'vitest';
import { CHANNELS, ContractError, parseRequest } from '../src';

describe('SPEC-100 · contrato de las imágenes de herramientas', () => {
  it('[R100.7] previewMedia valida la ejecución y el id de la imagen, sin campos de más', () => {
    expect(parseRequest(CHANNELS.previewMedia, { runId: 'r1', mediaId: 'lq3k2a9f00ab' })).toEqual({ runId: 'r1', mediaId: 'lq3k2a9f00ab' });
    for (const bad of [{ runId: '../x', mediaId: 'abcdef12' }, { runId: 'r1', mediaId: '../../etc' }, { runId: 'r1', mediaId: 'ABC' }, { runId: 'r1', mediaId: 'abcdef12', extra: 1 }, { runId: 'r1' }]) {
      expect(() => parseRequest(CHANNELS.previewMedia, bad)).toThrow(ContractError);
    }
  });
});
