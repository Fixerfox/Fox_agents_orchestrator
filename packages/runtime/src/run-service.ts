import type { Diagram, FindingState, StoredObservations, MemoryEntry, Orchestrator, PendingQuestion, RunAcceptance, RunEvent, RunMeta, RunOptions, TeamTask } from '@orquestador/core';
import { privateComparison } from './private-comparison';
import { RunControl } from './run-control';
import { RunCorrections } from './run-corrections';
import { RunFeedback } from './run-feedback';
import { RunMemory } from './run-memory';
import { RunObserver } from './run-observer';
import { RunError } from './errors';
import { RunFiles, type FilePreview, type OutputFile } from './run-files';
import { RunHistory } from './run-history';
import { RunLauncher } from './run-launcher';
import { GitService } from './git-service';
import { RunQueue, type QueuedRun, type RunWatcher } from './run-queue';
import { LiveRuns, type RunPorts, type StartRunInput } from './run-types';
import type { RunSnapshots } from './snapshot';

export type { StartRunInput, RunPorts } from './run-types';
export type { QueuedRun, RunWatcher } from './run-queue';
export { MAX_READ_BYTES, PREVIEW_SCHEME, type FilePreview, type OutputFile } from './run-files';

/** Arranca, controla y observa ejecuciones del proyecto abierto. Fachada de las piezas de R56.16. */
export class RunService {
  private readonly control: RunControl;
  private readonly corrections: RunCorrections;
  private readonly files: RunFiles;
  private readonly history: RunHistory;
  private readonly source: RunPorts['library']['privateSource'];
  private readonly launcher: RunLauncher;
  private readonly queue: RunQueue;

  constructor(
    ports: RunPorts,
    orchestrator: Orchestrator,
    /** Opciones por defecto de cada ejecución (p. ej. agentes en paralelo de los ajustes) [R23.6]. */
    defaults: () => RunOptions = () => ({}),
    /** Copias de lo que usa cada ejecución; las comparte con el motor [R52.1]. */
    snapshots?: RunSnapshots,
  ) {
    this.source = ports.library.privateSource;
    const live = new LiveRuns();
    this.history = new RunHistory(live, ports.runs, ports.library);
    this.files = new RunFiles(live, ports.runs, ports.policy, ports.files, this.history, ports.stepDir ? (runId, key) => ports.stepDir!(runId, key) : undefined);
    this.launcher = new RunLauncher(ports.runs, ports.library, defaults, snapshots, ports.git, () => this.queue.runningCount());
    this.memory = ports.memory ? new RunMemory(ports.runs, orchestrator, ports.memory) : undefined;
    this.queue = new RunQueue(live, ports.runs, orchestrator, snapshots, (runId, key, files) => this.files.snapshotStep(runId, key, files), (runId, diagram, options) => void this.afterRun(runId, diagram, options.git !== undefined), (l, options, snapshot) => {
      if (options.observe) this.observer?.attach(orchestrator, l, options.observe, snapshot);
    });
    this.observer = ports.observations ? new RunObserver({ runs: ports.runs, observations: ports.observations, policy: ports.policy, ...(ports.timers ? { timers: ports.timers } : {}), idle: (runId) => this.memoryProposed(runId) }) : undefined;
    this.git = ports.repo ? new GitService(ports.repo, ports.runs, () => this.queue.runningCount(), () => live.runningIds(), ports.reviews) : undefined;
    this.control = new RunControl(live);
    this.corrections = new RunCorrections(live, ports.runs, orchestrator, this.history, this.launcher, this.queue);
    this.feedback = new RunFeedback(live, ports.runs);
  }

  /** Git de la carpeta para el visor; sin él, el proyecto no tiene control de versiones [R98.1]. */
  readonly git: GitService | undefined;
  private readonly feedback: RunFeedback;
  private readonly memory: RunMemory | undefined;
  private readonly observer: RunObserver | undefined;
  /** Propuestas pendientes, para esperar a ellas (pruebas y cierre). */
  private readonly proposing = new Map<string, Promise<unknown>>();
  // Solo el cierre del encargo completo puede consolidar los recuerdos de las tandas.
  private readonly teamRounds = new WeakSet<Diagram>();
  private readonly memoryWatchers = new Set<(n: { runId: string; diagramName: string; count: number }) => void>();

  /** Al terminar, qué recordar; un fallo aquí no afecta a la ejecución [R76.5]. */
  private afterRun(runId: string, diagram: Diagram, tracksGit: boolean): void {
    // Primero dónde quedó git y después la memoria: los dos añaden al mismo registro [R98.4].
    const ended = tracksGit && this.git ? this.git.noteRunEnd(runId).catch(() => undefined) : Promise.resolve();
    if (!this.memory && !(tracksGit && this.git)) return;
    const memory = this.memory;
    const job = ended
      .then(() => (memory ? memory.afterRun(runId, undefined, !this.teamRounds.has(diagram)) : []))
      .then((ps) => {
        if (ps.length > 0) for (const w of this.memoryWatchers) w({ runId, diagramName: diagram.name, count: ps.length });
      })
      .catch(() => undefined)
      .finally(() => this.proposing.delete(runId));
    this.proposing.set(runId, job);
  }

  /** Avisa cuando una ejecución deja cosas para recordar (para la bandeja) [R76.10]. */
  onMemoryProposals(watcher: (n: { runId: string; diagramName: string; count: number }) => void): () => void {
    this.memoryWatchers.add(watcher);
    return () => void this.memoryWatchers.delete(watcher);
  }

  /** Espera a que estén las propuestas de una ejecución [R76.8]. */
  async memoryProposed(runId: string): Promise<void> {
    await this.settled(runId);
    await this.proposing.get(runId);
  }

  private requireMemory(): RunMemory {
    if (!this.memory) throw new RunError('bad-request', 'Este proyecto no tiene memoria');
    return this.memory;
  }

  /** «Guardar», «Editar y guardar» o «Descartar» una propuesta [R76.10]. */
  decideMemory(runId: string, req: Parameters<RunMemory['decide']>[1]): Promise<MemoryEntry[]> {
    return this.requireMemory().decide(runId, req);
  }

  /** La pantalla de memoria: listar y editar, archivar o restaurar [R76.21]. */
  projectMemory(): Promise<MemoryEntry[]> {
    return this.requireMemory().list();
  }

  saveMemoryEntry(entry: Parameters<RunMemory['upsert']>[0], by: 'user' | 'assistant' = 'user'): Promise<MemoryEntry[]> {
    return this.requireMemory().upsert(entry, by);
  }

  /** Lo que apuntó el Observador de una ejecución; `null` si no se observó [R105.16]. */
  async observations(runId: string): Promise<StoredObservations | null> {
    return (await this.observer?.view(runId)) ?? null;
  }

  /** La persona cambia el estado o la nota de un hallazgo [R105.14]. */
  decideFinding(runId: string, id: string, change: { state?: FindingState; note?: string }): Promise<StoredObservations> {
    if (!this.observer) throw new RunError('bad-request', 'Este proyecto no guarda observaciones');
    return this.observer.decide(runId, id, change);
  }

  /** Espera a la última revisión del Observador [R105.19]. */
  async observed(runId: string): Promise<void> {
    await this.settled(runId);
    await this.observer?.settled(runId);
  }

  /** «No era un problema» / «Sí lo era» en un aviso del Supervisor [R75.21]. */
  supervisorFeedback(runId: string, req: { alertSeq: number; verdict: 'false-alarm' | 'confirmed'; note?: string }): Promise<boolean> {
    return this.feedback.give(runId, req);
  }

  /** Cuánto acierta el Supervisor, por regla [R75.22]. */
  supervisorStats(runId: string): ReturnType<RunFeedback['stats']> {
    return this.feedback.stats(runId);
  }

  /** Escucha todas las ejecuciones, no solo la que muestra la interfaz [R61.9]. */
  watch(watcher: RunWatcher): () => void {
    return this.queue.watch(watcher);
  }

  /** Cuántas ejecuciones siguen en marcha [R61.9]. */
  runningCount(): number {
    return this.queue.runningCount();
  }

  /** Lanzamientos en cola, en orden [R52.3]. */
  queued(): QueuedRun[] {
    return this.queue.queued();
  }

  /** Quita un lanzamiento de la cola; `false` si ya no estaba [R52.3]. */
  unqueue(queuedId: string): boolean {
    return this.queue.unqueue(queuedId);
  }

  /** Una tanda usa la misma validación, guarda de Git e instantánea que un flujo guardado [R118.3]. */
  async startTeam(diagram: Diagram, order: string, maxTokens: number | undefined, signal: AbortSignal, contexts: [string, string][] = [], temporary: TeamTask[] = [], takeGuidance?: RunOptions['takeGuidance'], partialReview?: RunOptions['partialReview'], chatTasks?: TeamTask[], parallel?: number, chatKeys?: Map<string,object>): Promise<string> {
    const run = await this.launcher.prepare({ diagramId: diagram.id, order, ...(maxTokens !== undefined ? { maxTokens } : {}) }, diagram);
    signal.throwIfAborted();
    if (contexts.length) {
      if (!run.snapshot) throw new Error('El contexto del equipo requiere una instantánea.');
      const notes = new Map(contexts);
      for (const agent of run.snapshot.agents) {
        agent.instructions = [notes.get('*'), notes.get(agent.id), agent.instructions].filter(Boolean).join('\n\n');
      }
    }
    // La especialización solo existe en la instantánea de esta ejecución. Conserva los permisos y recursos de su base.
    for (const task of temporary) {
      if (!task.temporary) continue;
      const node = run.diagram.nodes.find(n => n.id === task.id && n.agentId === task.agentId);
      const base = run.snapshot?.agents.find(a => a.id === task.agentId);
      if (!run.snapshot || !base || !node) throw new Error('No se encuentra el agente base del especialista temporal.');
      const id = 'temp-' + diagram.id + '-' + task.id;
      if (run.snapshot.agents.some(a => a.id === id)) throw new Error('Identificador temporal ocupado.');
      run.snapshot.agents.push({ ...structuredClone(base), id, name: task.temporary.name,
        instructions: base.instructions + '\n\nEspecialización aprobada para esta tarea:\n' + task.temporary.instructions });
      node.agentId = id;
    }
    run.options.coordinatedChat = true;
    if (chatKeys) run.options.chatKeys = chatKeys;
    if (chatTasks) run.options.chatTasks = chatTasks;
    if (parallel) run.options.maxConcurrency = Math.min(parallel,run.options.maxConcurrency ?? 4);
    if (takeGuidance) run.options.takeGuidance = takeGuidance;
    if (partialReview) {
      run.options.partialReview = partialReview;
      if (this.source && run.snapshot && !temporary.length && !contexts.length) {
        const compare = privateComparison(partialReview.parallelTasks ?? [partialReview.task], run.snapshot.agents, this.source);
        run.options.partialReview = { ...partialReview, matchesPrivate: compare };
      }
    }
    this.teamRounds.add(run.diagram);
    return this.queue.launchPrepared(run).handle.runId;
  }

  /** R20.1: arranca ya, aunque haya otras del mismo diagrama [R52.2]. */
  async start(input: StartRunInput): Promise<{ runId: string }> {
    const run = await this.launcher.prepare(input);
    return { runId: this.queue.launchPrepared(run).handle.runId };
  }

  /** Lanza según `whenBusy`: a la vez, o en la cola del diagrama si ya hay alguna en marcha o en cola [R52.3]. */
  async submit(input: StartRunInput): Promise<{ runId: string } | { queuedId: string }> {
    const run = await this.launcher.prepare(input);
    if (input.whenBusy === 'queue' && this.queue.isBusy(run.diagram.id)) return this.queue.enqueue(run, input.order);
    return { runId: this.queue.launchPrepared(run).handle.runId };
  }

  /** Estado de git para el diálogo «Ejecutar»; `null` si el proyecto no lo tiene [R97.2]. */
  gitGuard(diagramId: string): ReturnType<RunLauncher['gitGuard']> {
    return this.launcher.gitGuard(diagramId);
  }

  resumeRun(runId: string): Promise<{ runId: string }> {
    return this.corrections.resumeRun(runId);
  }
  proposeCorrection(runId: string, text: string, prefer?: string): Promise<{ candidates: { nodeId: string; label: string }[]; proposal: { nodeId: string; reason: string } }> {
    return this.corrections.proposeCorrection(runId, text, prefer);
  }
  correctRun(runId: string, req: { text: string; nodeId: string; files?: string[]; attachments?: string[] }): Promise<{ runId: string }> {
    return this.corrections.correctRun(runId, req);
  }
  dismiss(runId: string): Promise<boolean> {
    return this.history.dismiss(runId);
  }
  /** «Dar por bueno» una ejecución fallida [R65.6]. */
  accept(runId: string, acceptance: RunAcceptance): Promise<boolean> {
    return this.history.accept(runId, acceptance);
  }

  pause(runId: string): void {
    this.control.pause(runId);
  }
  resume(runId: string): void {
    this.control.resume(runId);
  }
  cancel(runId: string): void {
    this.control.cancel(runId);
  }
  /** Cancela todas las ejecuciones en curso y vacía la cola, p. ej. al cerrar el proyecto [R28.7][R52.3]. */
  cancelAll(): void {
    this.queue.clear();
    this.control.cancelAll();
  }
  answer(runId: string, questionId: string, text: string): boolean {
    return this.control.answer(runId, questionId, text);
  }
  delegate(runId: string, questionId: string, cancel = false): boolean {
    return this.control.delegate(runId, questionId, cancel);
  }
  pending(runId: string): PendingQuestion[] {
    return this.control.pending(runId);
  }
  settled(runId: string): Promise<void> {
    return this.control.settled(runId);
  }

  /**
   * Ejecuciones interrumpidas de las últimas `hours` horas, para ofrecer reanudarlas al abrir [R74.12]: el diagrama y
   * el último paso que terminó, sin leer el registro entero (R74.11).
   */
  async interruptedRecent(now = Date.now(), hours = 72): Promise<{ runId: string; diagramName: string; lastStep?: string }[]> {
    const recent = (await this.list()).filter((m) => m.status === 'interrupted' && !m.resumedBy && now - Date.parse(m.startedAt) <= hours * 3_600_000);
    return Promise.all(
      recent.map(async (m) => {
        const diagram = await this.runDiagram(m.runId).catch(() => null);
        const id = m.lastStepKey?.slice(0, m.lastStepKey.lastIndexOf('#')).split('/').pop();
        const label = id === undefined ? undefined : (findLabel(diagram, id) ?? id);
        return { runId: m.runId, diagramName: m.diagramName ?? diagram?.name ?? m.diagramId, ...(label ? { lastStep: label } : {}) };
      }),
    );
  }

  runDiagram(runId: string): Promise<Diagram | null> {
    return this.history.runDiagram(runId);
  }
  compareRuns(before: string, after: string) {
    return this.history.compareRuns(before, after);
  }
  /** Copias de los subdiagramas que usó [R104.2]. */
  runDiagrams(runId: string): Promise<Diagram[]> {
    return this.history.runDiagrams(runId);
  }
  list(): Promise<RunMeta[]> {
    return this.history.list();
  }
  subscribe(runId: string, fromSeq: number, onLive: (event: RunEvent) => void): Promise<{ backlog: RunEvent[]; unsubscribe: () => void }> {
    return this.history.subscribe(runId, fromSeq, onLive);
  }
  isFinished(runId: string): boolean {
    return this.history.isFinished(runId);
  }

  previewFile(runId: string, key: string, rel: string): Promise<FilePreview> {
    return this.files.previewFile(runId, key, rel);
  }

  /** Imagen que devolvió una herramienta [R100.7]. */
  previewMedia(runId: string, mediaId: string): Promise<FilePreview> {
    return this.files.previewMedia(runId, mediaId);
  }
  locatePreview(runId: string, key: string, rel: string): Promise<{ abs: string; source: 'run' | 'previous' | 'live'; from: string } | undefined> {
    return this.files.locatePreview(runId, key, rel);
  }
  previewAsset(url: string): Promise<string | undefined> {
    return this.files.previewAsset(url);
  }
  listOutput(runId: string): Promise<OutputFile[]> {
    return this.files.listOutput(runId);
  }
  readOutput(runId: string, rel: string): Promise<{ text: string; truncated: boolean }> {
    return this.files.readOutput(runId, rel);
  }
}

/** Etiqueta de un nodo en cualquier nivel del diagrama (bucles incluidos). */
function findLabel(d: Pick<Diagram, 'nodes'> | null, id: string): string | undefined {
  for (const n of d?.nodes ?? []) {
    if (n.id === id) return n.label ?? n.id;
    const inner = n.loop ? findLabel(n.loop.body, id) : undefined;
    if (inner) return inner;
  }
  return undefined;
}
