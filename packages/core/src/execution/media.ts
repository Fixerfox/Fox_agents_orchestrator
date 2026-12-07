import type { Id } from '../shared';

/** Por qué no se guardó una imagen de una herramienta [R100.6]. */
export type MediaSkip = 'limit' | 'type' | 'unavailable' | 'error';

/** Dónde se guardan las imágenes de las herramientas; lo implementa `store` [R100.6]. */
export interface MediaStore {
  /** Guarda la imagen de una ejecución y devuelve su id. */
  save(runId: Id, bytes: Uint8Array, mime: string): Promise<string>;
}

/** Límites por imagen y por ejecución [R100.6]. */
export const MEDIA_LIMITS = { imageBytes: 10 * 1024 * 1024, count: 300, runBytes: 200 * 1024 * 1024 } as const;
/** Tipos que se guardan [R100.6]. */
export const MEDIA_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export type MediaRecord = { mediaId: string; skipped?: undefined } | { mediaId?: undefined; skipped: MediaSkip };

/** Cuenta lo guardado en una ejecución y decide si cabe la siguiente imagen [R100.6]. */
export class MediaQuota {
  private count = 0;
  private bytes = 0;

  constructor(
    private readonly runId: Id,
    private readonly store: MediaStore | undefined,
    private readonly limits: { imageBytes: number; count: number; runBytes: number } = MEDIA_LIMITS,
  ) {}

  async record(mime: string, bytes: Uint8Array): Promise<MediaRecord> {
    if (!MEDIA_TYPES.includes(mime)) return { skipped: 'type' };
    if (!this.store) return { skipped: 'unavailable' };
    const size = bytes.byteLength;
    if (size > this.limits.imageBytes || this.count >= this.limits.count || this.bytes + size > this.limits.runBytes) return { skipped: 'limit' };
    // Se reserva antes de escribir: dos imágenes a la vez no pasan juntas del límite.
    this.count += 1;
    this.bytes += size;
    try {
      return { mediaId: await this.store.save(this.runId, bytes, mime) };
    } catch {
      this.count -= 1;
      this.bytes -= size;
      return { skipped: 'error' };
    }
  }
}
