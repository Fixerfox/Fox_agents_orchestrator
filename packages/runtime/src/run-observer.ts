import {
  MINUTE_MS,
  OBSERVATIONS_VERSION,
  OBSERVER_GAP_MS,
  OBSERVER_MS,
  checkEvidence,
  decideFinding,
  diagramLabelOf,
  mergeFindings,
  newObserverState,
  observe,
  observerRequest,
  outputReaders,
  realTimers,
  redactSecrets,
  silences,
  type Decider,
  type Diagram,
  type DiagramNode,
  type EventBody,
  type FindingState,
  type ObservationDoc,
  type ObservationRepository,
  type ObserveOptions,
  type ObserverReport,
  type ObserverSignal,
  type ObserverSkip,
  type ObserverState,
  type Orchestrator,
  type PathPolicy,
  type RunEvent,
  type RunRepository,
  type StoredObservations,
  type Timers,
} from '@orquestador/core';
import { RunError } from './errors';
import type { Live } from './run-types';
import type { LibrarySnapshot } from './snapshot';

/** Un aviso y su pregunta llegan seguidos: se espera un instante para mirarlos en la misma consulta. */
const SETTLE_MS = 50;

type Observe = NonNullable<Decider['observe']>;
type Question = Extract<RunEvent, { type: 'agent.question' }>;

export interface ObserverDeps {
  runs: RunRepository;
  observations: ObservationRepository;
  policy: PathPolicy;
  timers?: Timers;
  /** Se cumple cuando ya no queda nadie más añadiendo al registro de una ejecución terminada. */
  idle(runId: string): Promise<unknown>;
}

/** El modo desarrollador: un Observador por ejecución, y su documento [R105.2][R105.12]. */
export class RunObserver {
  private readonly jobs = new Map<string, Promise<void>>();
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly d: ObserverDeps) {}

  /** Empieza a observar una ejecución recién lanzada; un fallo aquí no la toca [R105.19]. */
  attach(orchestrator: Orchestrator, live: Live, options: ObserveOptions, snapshot?: LibrarySnapshot): void {
    const ask = orchestrator.observer();
    if (!ask) return;
    const { runId } = live.handle;
    const watch = new RunWatch(this.d, live, options, ask, snapshot, (change) => this.update(runId, change));
    this.jobs.set(
      runId,
      watch.done.catch(() => undefined).finally(() => this.jobs.delete(runId)),
    );
  }

  /** Espera a la última revisión (pruebas y cierre). */
  async settled(runId: string): Promise<void> {
    await this.jobs.get(runId);
  }

  /** El documento de una ejecución; `null` si no se observó [R105.16]. */
  async view(runId: string): Promise<StoredObservations | null> {
    return (await this.d.observations.load(runId)) ?? null;
  }

  /** La persona cambia el estado o la nota de un hallazgo [R105.14]. */
  decide(runId: string, id: string, change: { state?: FindingState; note?: string }): Promise<StoredObservations> {
    return this.update(runId, (doc) => {
      const next = doc && decideFinding(doc, id, change);
      if (!next) throw new RunError('not-found', 'Ese hallazgo ya no existe');
      return next;
    });
  }

  /** Cambia el documento de uno en uno: la persona y el Observador pueden escribir a la vez. */
  private update(runId: string, change: (doc: ObservationDoc | undefined) => ObservationDoc | Promise<ObservationDoc>): Promise<StoredObservations> {
    const before = this.locks.get(runId) ?? Promise.resolve();
    const job = before.catch(() => undefined).then(async () => this.d.observations.save(await change((await this.d.observations.load(runId))?.doc)));
    this.locks.set(runId, job);
    const clean = () => {
      if (this.locks.get(runId) === job) this.locks.delete(runId);
    };
    job.then(clean, clean);
    return job;
  }
}

/** La vigilancia de una ejecución: reglas sin coste y, cuando hay algo que mirar, una consulta [R105.3]–[R105.5]. */
class RunWatch {
  readonly done: Promise<void>;
  private finish!: () => void;
  private readonly timers: Timers;
  private readonly root: Diagram;
  private state: ObserverState;
  private pending: ObserverSignal[] = [];
  private readonly questions = new Map<string, Question>();
  private readonly advised = new Set<string>();
  private consults = 0;
  private lastAt = Number.NEGATIVE_INFINITY;
  private running: Promise<void> | undefined;
  private again = false;
  private gap: unknown;
  private clock: unknown;
  private nearLimit = false;
  private readonly told = new Set<ObserverSkip>();
  private ended: Extract<RunEvent, { type: 'run.finished' }> | undefined;

  constructor(
    private readonly d: ObserverDeps,
    private readonly live: Live,
    private readonly options: ObserveOptions,
    private readonly ask: Observe,
    private readonly snapshot: LibrarySnapshot | undefined,
    private readonly update: (change: (doc: ObservationDoc | undefined) => ObservationDoc | Promise<ObservationDoc>) => Promise<StoredObservations>,
  ) {
    this.done = new Promise((resolve) => (this.finish = resolve));
    this.timers = d.timers ?? realTimers;
    this.root = structuredClone(live.diagram);
    this.state = newObserverState(outputReaders(this.root, (n) => this.template(n)));
    // El documento existe desde el principio: se puede leer durante la ejecución [R105.12].
    void this.update((doc) => doc ?? this.newDoc()).catch(() => undefined);
    // Así la interfaz sabe que esta ejecución se observa, aunque aún no haya nada.
    live.handle.bus.emit({ type: 'observer.usage', consults: 0, max: options.maxConsults, inputTokens: 0, outputTokens: 0 });
    this.tick();
    live.handle.bus.subscribe((e) => this.onEvent(e), { fromSeq: 1 });
  }

  private newDoc(): ObservationDoc {
    return {
      schemaVersion: OBSERVATIONS_VERSION,
      runId: this.live.handle.runId,
      diagramId: this.root.id,
      diagramName: this.root.name,
      startedAt: this.live.handle.bus.history()[0]?.ts ?? new Date(this.timers.now()).toISOString(),
      consults: 0,
      maxConsults: this.options.maxConsults,
      skipped: [],
      usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
      next: 1,
      findings: [],
    };
  }

  private template(n: DiagramNode): Diagram | undefined {
    return n.subdiagram ? this.snapshot?.templates.get(n.subdiagram.templateId) : undefined;
  }

  /** Cada minuto, ¿alguien lleva demasiado sin decir nada? [R105.4] */
  private tick(): void {
    this.clock = this.timers.set(() => {
      const r = silences(this.state, this.timers.now());
      this.state = r.state;
      this.pending.push(...r.signals);
      if (!this.ended) this.tick();
    }, MINUTE_MS);
  }

  private onEvent(e: RunEvent): void {
    if (e.type.startsWith('observer.')) return;
    const r = observe(this.state, e);
    this.state = r.state;
    this.pending.push(...r.signals);
    if (e.type === 'agent.question') this.questions.set(e.questionId, e);
    if (e.type === 'agent.answer') this.questions.delete(e.questionId);
    // El proveedor ya está frenando: lo que queda es para los agentes [R105.20].
    if (e.type === 'provider.cooldown' && e.reason === 'rate_limit') this.nearLimit = true;
    if (e.type === 'run.finished') {
      this.ended = e;
      this.timers.clear(this.clock);
      this.timers.clear(this.gap);
      void this.last().finally(() => this.finish());
      return;
    }
    if (r.signals.some((s) => s.grave) || (e.type === 'subdiagram.finished' && this.pending.length > 0)) this.want();
  }

  /** La pregunta más reciente sobre la que aún no ha opinado [R105.11]. */
  private openQuestion(): Question | undefined {
    return [...this.questions.values()].reverse().find((q) => !this.advised.has(q.questionId));
  }

  /** Hay algo que mirar: ahora, en cuanto pasen los 2 minutos o al acabar la consulta en curso [R105.5]. */
  private want(): void {
    if (this.ended) return;
    if (this.running) {
      this.again = true;
      return;
    }
    // Siempre queda una consulta para el final [R105.5][R105.20].
    const stop: ObserverSkip | undefined = this.nearLimit ? 'near-limit' : this.consults >= this.options.maxConsults - 1 ? 'limit' : undefined;
    if (stop) {
      if (!this.told.has(stop)) void this.skip(stop);
      this.told.add(stop);
      return;
    }
    this.timers.clear(this.gap);
    const wait = this.openQuestion() ? 0 : this.lastAt + OBSERVER_GAP_MS - this.timers.now();
    if (wait > 0) {
      this.gap = this.timers.set(() => this.want(), wait);
      return;
    }
    this.running = new Promise((r) => setTimeout(r, SETTLE_MS)).then(() => (this.ended ? undefined : this.consult(false))).finally(() => {
      this.running = undefined;
      this.lastAt = this.timers.now();
      // Puede haber otra pregunta esperando su opinión.
      const more = this.again || this.openQuestion() !== undefined;
      this.again = false;
      if (more) this.want();
    });
  }

  /** La última, con la ejecución ya terminada: no la retrasa [R105.19]. */
  private async last(): Promise<void> {
    await this.running;
    await this.consult(true);
    const { ts, status } = this.ended!;
    await this.update((doc) => ({ ...(doc ?? this.newDoc()), finishedAt: ts, status })).catch(() => undefined);
  }

  private async consult(final: boolean): Promise<void> {
    const signals = this.pending;
    this.pending = [];
    this.consults++;
    const q = final ? undefined : this.openQuestion();
    if (q) this.advised.add(q.questionId);
    const own = new AbortController();
    let timer: unknown;
    const late = new Promise<'timeout'>((resolve) => {
      timer = this.timers.set(() => resolve('timeout'), OBSERVER_MS);
    });
    try {
      const report = await Promise.race([this.review(final, signals, q, own.signal), late]);
      if (report === 'timeout') {
        own.abort();
        this.pending = [...signals, ...this.pending];
        await this.skip('timeout');
      } else await this.keep(report, q);
    } catch (err) {
      // Lo que no se pudo mirar se vuelve a intentar en la siguiente.
      this.pending = [...signals, ...this.pending];
      await this.skip('failed', (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300));
    } finally {
      this.timers.clear(timer);
    }
  }

  private async review(final: boolean, signals: readonly ObserverSignal[], q: Question | undefined, signal: AbortSignal): Promise<ObserverReport> {
    const { runId } = this.live.handle;
    const all = await this.d.observations.list();
    const events = this.live.handle.bus.history();
    const agents = new Map((this.snapshot?.agents ?? []).map((a) => [a.id, { name: a.name, ...(a.description ? { purpose: a.description } : {}) }]));
    const request = await observerRequest({
      observe: this.options,
      final,
      events,
      signals,
      root: this.root,
      template: (n) => this.template(n),
      agent: async (id) => agents.get(id),
      labelOf: diagramLabelOf(this.root, [...(this.snapshot?.templates.values() ?? [])]),
      doc: all.find((o) => o.doc.runId === runId)?.doc ?? this.newDoc(),
      others: all.filter((o) => o.doc.runId !== runId),
      runDir: this.d.observations.runDir(runId).replace(/\\/g, '/'),
      ...(q ? { question: { text: q.text, options: q.options ?? [], nodeId: q.nodeId, path: q.nodePath ?? [] } } : {}),
    });
    const asked = this.ask(request, signal);
    // Una consulta cortada por tiempo puede fallar después: ya no le importa a nadie.
    asked.catch(() => undefined);
    return asked;
  }

  /** Comprueba las pruebas, escribe el documento y lo cuenta [R105.10][R105.12][R105.13]. */
  private async keep(report: ObserverReport, q: Question | undefined): Promise<void> {
    const { runId, bus } = this.live.handle;
    const events = bus.history();
    const read = async (file: string) => (this.d.policy.isSensitive(file) ? undefined : this.d.observations.readEvidence(file, this.options.codeFolder));
    const reported = await Promise.all(report.findings.map(async (f) => ({ ...f, evidence: await checkEvidence(f.evidence, events, read) })));
    const advice = report.advice ? { ...report.advice, evidence: await checkEvidence(report.advice.evidence, events, read) } : undefined;
    const others = (await this.d.observations.list()).filter((o) => o.doc.runId !== runId);
    let changes: ReturnType<typeof mergeFindings>['changes'] = [];
    const u = report.usage;
    await this.update((doc) => {
      const merged = mergeFindings({ doc: doc ?? this.newDoc(), reported, retire: report.retire, others, now: new Date(this.timers.now()).toISOString() });
      changes = merged.changes;
      const { usage } = merged.doc;
      return { ...merged.doc, consults: this.consults, usage: { inputTokens: usage.inputTokens + (u?.inputTokens ?? 0), outputTokens: usage.outputTokens + (u?.outputTokens ?? 0), cachedTokens: usage.cachedTokens + (u?.cachedTokens ?? 0) } };
    });
    for (const { action, finding: f } of changes) await this.emit({ type: 'observer.finding', action, id: f.id, title: f.title, kind: f.type, severity: f.severity, confirmed: f.confirmed });
    // Si la persona respondió mientras tanto, la opinión ya no sirve [R105.11].
    if (advice && q && !this.ended && this.questions.has(q.questionId)) await this.emit({ type: 'observer.advice', nodeId: q.nodeId, questionId: q.questionId, ...advice }, q.nodePath);
    await this.emit({ type: 'observer.usage', consults: this.consults, max: this.options.maxConsults, inputTokens: u?.inputTokens ?? 0, outputTokens: u?.outputTokens ?? 0, ...(u?.cachedTokens ? { cachedTokens: u.cachedTokens } : {}), ...(u?.costUsd ? { costUsd: u.costUsd } : {}) });
    if (report.nearLimit) this.nearLimit = true;
  }

  private async skip(reason: ObserverSkip, detail?: string): Promise<void> {
    const entry = { reason, ...(detail ? { detail } : {}), at: new Date(this.timers.now()).toISOString() };
    await this.update((doc) => ({ ...(doc ?? this.newDoc()), consults: this.consults, skipped: [...(doc?.skipped ?? []), redactSecrets(entry) as typeof entry] })).catch(() => undefined);
    await this.emit({ type: 'observer.skipped', reason, ...(detail ? { detail } : {}) });
  }

  /** En marcha, al bus; terminada, también al final de su registro, que ya está cerrado. */
  private async emit(body: EventBody, path: readonly string[] = []): Promise<void> {
    const { runId, bus } = this.live.handle;
    if (this.ended) {
      await this.d.idle(runId);
      await this.d.runs.appendEvent?.(runId, redactSecrets({ ...body, ...(path.length > 0 ? { nodePath: [...path] } : {}) }) as Record<string, unknown>).catch(() => undefined);
    }
    bus.emit(body, path);
  }
}
