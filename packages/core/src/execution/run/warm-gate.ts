/** Lo que espera como mucho una rama a que la primera llene la caché [R109.18]. */
export const STAGGER_MS = 10_000;

/**
 * Escalona las ramas que empiezan a la vez para que compartan la caché del proveedor [R109.18]. El primer paso que
 * arranca es el que la llena; los que arrancan mientras aún no ha respondido esperan a su primera respuesta, con un
 * máximo. Se espera antes de coger hueco de concurrencia y antes de contar el tiempo del paso.
 */
export class WarmGate {
  private pending: Promise<void> | undefined;

  constructor(private readonly maxMs = STAGGER_MS) {}

  /**
   * Entra un paso. Si nadie está llenando la caché, este es el que la llena: devuelve con qué avisar de su primera
   * respuesta (también vale al terminar). Si alguien la está llenando, espera y devuelve undefined.
   */
  async enter(signal: AbortSignal): Promise<(() => void) | undefined> {
    if (!this.pending) {
      let done!: () => void;
      const p = new Promise<void>((r) => (done = r));
      this.pending = p;
      return () => {
        if (this.pending === p) this.pending = undefined;
        done();
      };
    }
    const leader = this.pending;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    await Promise.race([
      leader,
      new Promise<void>((r) => {
        timer = setTimeout(r, this.maxMs);
        (timer as { unref?: () => void }).unref?.();
      }),
      new Promise<void>((r) => {
        onAbort = () => r();
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
    if (timer) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
    return undefined;
  }
}
