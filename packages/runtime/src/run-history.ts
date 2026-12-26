import type { DeliverableSpec, Diagram, LibraryReader, Payload, RescuedSpace, RunAcceptance, RunEvent, RunMeta, RunRepository } from '@orquestador/core';
import { RunError } from './errors';
import { compareRunSamples, type RunSample } from '@orquestador/core';
import type { LiveRuns } from './run-types';

/** Largo máximo del motivo de «Dar por bueno» [R65.6]. */
export const MAX_ACCEPT_REASON = 2000;

/** Lo que queda de una ejecución que ya no está en marcha [R53.11]. */
export interface PastRun {
  meta: RunMeta;
  diagram: Diagram;
  events: RunEvent[];
  order: string | Payload;
  deliverable?: DeliverableSpec;
  /** Lo rescatado de sus ramas sin juntar, por id de espacio [R108.7]. */
  rescued?: Record<string, RescuedSpace>;
}

/** Ejecuciones guardadas y de esta sesión: listar, suscribirse, linaje y terminadas [R56.16]. */
export class RunHistory {
  constructor(
    private readonly live: LiveRuns,
    private readonly runs: RunRepository,
    private readonly library: LibraryReader,
  ) {}

  list(): Promise<RunMeta[]> {
    return this.runs.list({ live: this.live.runningIds() });
  }

  /** Diagrama tal como estaba al arrancar la ejecución; `null` si no se guardó (R35.16). */
  runDiagram(runId: string): Promise<Diagram | null> {
    return this.runs.readDiagram(runId);
  }

  /** Copias de los subdiagramas que usó [R104.2]. */
  runDiagrams(runId: string): Promise<Diagram[]> {
    return this.runs.readSubdiagrams(runId);
  }

  /** [R226.5] Lectura sin suscripción. Una copia antigua ausente no invalida el resto del registro. */
  async compareRuns(before: string, after: string) {
    if (before === after || !this.isFinished(before) || !this.isFinished(after)) {
      throw new RunError('bad-request', 'Selecciona dos ejecuciones distintas que ya hayan terminado.');
    }
    const sample = async (id: string): Promise<RunSample> => {
      const [events, diagram, copies] = await Promise.all([
        this.runs.readEvents(id).catch(() => null),
        this.runDiagram(id).catch(() => null),
        this.runDiagrams(id).catch(() => null),
      ]);
      return { events, diagram, copies };
    };
    const [a,b] = await Promise.all([sample(before),sample(after)]);
    return compareRunSamples(a,b);
  }

  isFinished(runId: string): boolean {
    return this.live.find(runId)?.finished ?? true;
  }

  /** Diagrama, eventos, entrada y entregable de una ejecución guardada [R41.1][R53.11]. */
  async past(runId: string): Promise<PastRun> {
    const meta = (await this.list()).find((m) => m.runId === runId);
    if (!meta) throw new RunError('not-found', 'No existe esa ejecución');
    const events = await this.runs.readEvents(runId);
    const diagram = (await this.runs.readDiagram(runId)) ?? (await this.library.diagram(meta.diagramId));
    // La entrada es la del nodo de tipo `entry`, tenga el id que tenga [R63.20].
    const entryId = diagram.nodes.find((n) => n.kind === 'entry')?.id ?? 'entry';
    const entry = events.find((e): e is Extract<RunEvent, { type: 'node.started' }> => e.type === 'node.started' && e.nodeId === entryId && !e.nodePath?.length);
    // El entregable con el que arrancó, aunque se hubiera cambiado solo para ella [R46.11].
    const started = events.find((e): e is Extract<RunEvent, { type: 'run.started' }> => e.type === 'run.started');
    const rescued = (await this.runs.readRescued?.(runId).catch(() => ({}))) ?? {};
    return { meta, diagram, events, order: entry?.input ?? meta.order ?? '', ...(started?.deliverable ? { deliverable: started.deliverable } : {}), ...(Object.keys(rescued).length > 0 ? { rescued } : {}) };
  }

  /** Da por buena una ejecución fallida; exige un motivo y que no esté en marcha [R65.6]. */
  async accept(runId: string, acceptance: RunAcceptance): Promise<boolean> {
    if (this.live.isRunning(runId)) throw new RunError('bad-request', 'Está en marcha: espera a que termine.');
    const reason = acceptance.reason.trim();
    if (reason === '' || reason.length > MAX_ACCEPT_REASON) throw new RunError('bad-request', `Escribe por qué la das por buena (hasta ${MAX_ACCEPT_REASON} caracteres).`);
    if (!(await this.list()).some((m) => m.runId === runId)) throw new RunError('not-found', 'No existe esa ejecución');
    return this.runs.acceptRun(runId, { by: acceptance.by, reason });
  }

  /** Cierra como cancelada una ejecución interrumpida [R41.3]. */
  async dismiss(runId: string): Promise<boolean> {
    if (this.live.isRunning(runId)) throw new RunError('bad-request', 'Está en marcha: cancélala desde su vista.');
    return this.runs.dismissInterrupted(runId);
  }

  /**
   * R20.3: devuelve el historial desde `fromSeq` y registra `onLive` para lo que llegue después.
   * Para ejecuciones vivas o de esta sesión usa el bus (sin huecos ni duplicados); si no, lee el disco.
   */
  async subscribe(runId: string, fromSeq: number, onLive: (event: RunEvent) => void): Promise<{ backlog: RunEvent[]; unsubscribe: () => void }> {
    if (!Number.isInteger(fromSeq) || fromSeq < 1) throw new RunError('bad-request', 'fromSeq debe ser un entero ≥ 1');
    const live = this.live.find(runId);
    if (live) {
      const backlog: RunEvent[] = [];
      let replaying = true;
      const unsubscribe = live.handle.bus.subscribe((e) => (replaying ? backlog.push(e) : onLive(e)), { fromSeq });
      replaying = false;
      return { backlog, unsubscribe };
    }
    try {
      const events = await this.runs.readEvents(runId);
      return { backlog: events.filter((e) => e.seq >= fromSeq), unsubscribe: () => {} };
    } catch {
      throw new RunError('not-found', 'No existe esa ejecución');
    }
  }

  /** Ejecución y las anteriores de las que viene (reanudada o corregida), hasta 5 [R54.4]. */
  async lineage(runId: string): Promise<string[]> {
    const metas = new Map((await this.list()).map((m) => [m.runId, m]));
    const out = [runId];
    let cur = metas.get(runId);
    while (cur && out.length < 6) {
      const prev = cur.correctedFrom ?? cur.resumedFrom;
      if (!prev || out.includes(prev)) break;
      out.push(prev);
      cur = metas.get(prev);
    }
    return out;
  }
}
