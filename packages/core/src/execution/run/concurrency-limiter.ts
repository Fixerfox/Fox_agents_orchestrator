/** Si un paso tiene ahora mismo su hueco de concurrencia. */
export interface Slot {
  held: boolean;
}

/** Huecos de concurrencia; un paso suelta el suyo mientras espera al usuario [R56.13]. */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly queue: (() => void)[] = [];
  /** Pasos a medias que vuelven a trabajar: van antes que los que no han empezado [R107.8]. */
  private readonly resuming: (() => void)[] = [];

  constructor(private readonly max: number) {}

  async acquire(resume = false): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => (resume ? this.resuming : this.queue).push(resolve));
  }

  release(): void {
    const next = this.resuming.shift() ?? this.queue.shift();
    if (next) next();
    else this.active--;
  }

  /** Ejecuta `wait` sin ocupar hueco y lo recupera al acabar, salvo que la ejecución se haya cancelado. */
  async whileWaiting<T>(slot: Slot, signal: AbortSignal, wait: () => Promise<T>): Promise<T> {
    this.free(slot);
    try {
      return await wait();
    } finally {
      await this.ensure(slot, signal);
    }
  }

  /** Suelta el hueco de un paso, si lo tiene. */
  free(slot: Slot): void {
    if (!slot.held) return;
    slot.held = false;
    this.release();
  }

  /** Ejecuta `wait` sin ocupar hueco y sin pedirlo después: solo vuelve a hacer falta para otro intento [R107.7]. */
  async released<T>(slot: Slot, wait: () => Promise<T>): Promise<T> {
    this.free(slot);
    return wait();
  }

  /** El paso va a trabajar: recupera su hueco si lo soltó, salvo que la ejecución se haya cancelado [R107.7][R107.8]. */
  async ensure(slot: Slot, signal: AbortSignal): Promise<void> {
    if (slot.held || signal.aborted) return;
    await this.acquire(true);
    slot.held = true;
  }
}
