import { deliverableProblems, validateDiagram, type Diagram, type LibraryReader, type Payload, type RunGit, type RunOptions, type RunRepository, type BranchGuardPort } from '@orquestador/core';
import { currentRunGit, gitGuardInfo, prepareRunGit, type GitGuardInfo } from './run-git';
import { RunError } from './errors';
import { takeSnapshot, type LibrarySnapshot, type RunSnapshots } from './snapshot';
import type { PreparedRun, StartRunInput } from './run-types';

/** Prepara lo que necesita una ejecución antes de arrancar: diagrama, opciones, entrada y copia [R56.16]. */
export class RunLauncher {
  constructor(
    private readonly runs: RunRepository,
    private readonly library: LibraryReader,
    /** Opciones por defecto de cada ejecución (p. ej. agentes en paralelo de los ajustes) [R23.6]. */
    readonly defaults: () => RunOptions,
    private readonly snapshots: RunSnapshots | undefined,
    /** Git de la carpeta y cuántas ejecuciones hay en marcha en ella [R97.1]. */
    private readonly git?: BranchGuardPort,
    private readonly otherRuns: () => number = () => 0,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Lo que enseña el diálogo «Ejecutar» sobre la rama [R97.2]. */
  async gitGuard(diagramId: string): Promise<GitGuardInfo | null> {
    if (!this.git) return null;
    const diagram = await this.library.diagram(diagramId);
    return gitGuardInfo(this.git, { diagramName: diagram.name, otherRuns: this.otherRuns(), now: this.now() });
  }

  /** La rama actual, para reanudar y corregir [R97.9]. */
  currentGit(): Promise<RunGit | undefined> {
    return this.git ? currentRunGit(this.git) : Promise.resolve(undefined);
  }

  async prepare(input: StartRunInput, transient?: Diagram): Promise<PreparedRun> {
    const diagram = transient ?? await this.library.diagram(input.diagramId);
    const issues = validateDiagram(diagram);
    if (issues.length > 0) {
      throw new RunError('invalid-diagram', `El diagrama tiene ${issues.length} problema(s): ${issues[0]!.message}`);
    }
    const options: RunOptions = { ...this.defaults() };
    if (input.observe === false) delete options.observe;
    if (input.unanswered) options.unanswered = { ...input.unanswered };
    if (input.deliverable === null) options.deliverable = null;
    else if (input.deliverable !== undefined) {
      const problems = deliverableProblems(input.deliverable);
      if (problems.length > 0) throw new RunError('bad-request', `Entregable no válido: ${problems[0]!.message}`);
      options.deliverable = input.deliverable;
    }
    if (input.maxTokens !== undefined || input.maxCostUsd !== undefined) {
      options.budget = {
        ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
        ...(input.maxCostUsd !== undefined ? { maxCostUsd: input.maxCostUsd } : {}),
      };
    }
    const order = await this.inputPayload(input);
    // Lo último, con todo lo demás ya validado: la guarda puede crear una rama [R97.6].
    if (this.git) {
      const git = await prepareRunGit(this.git, input.git, { diagramName: diagram.name, otherRuns: this.otherRuns(), now: this.now() });
      if (git) options.git = git;
    }
    const snapshot = await this.snapshotOf(diagram);
    return { diagram, order, options, ...(snapshot ? { snapshot } : {}) };
  }

  /** Copia de la biblioteca para una ejecución, si el servicio las usa [R52.1]. */
  snapshotOf(diagram: Diagram): Promise<LibrarySnapshot | undefined> {
    return this.snapshots ? takeSnapshot(this.library, diagram) : Promise.resolve(undefined);
  }

  /** Entrada del primer paso: el texto y los archivos del proyecto y adjuntos, como rutas relativas [R48.5]. */
  async inputPayload(input: Pick<StartRunInput, 'order' | 'files' | 'attachments'>): Promise<string | Payload> {
    const files = input.files ?? [];
    const attachments = input.attachments ?? [];
    if (files.length + attachments.length === 0) {
      if (!input.order.trim()) throw new RunError('bad-request', 'Escribe la entrada o adjunta algún archivo');
      return input.order;
    }
    if (files.length + attachments.length > this.runs.maxInputFiles) throw new RunError('bad-request', `Como mucho ${this.runs.maxInputFiles} archivos en la entrada`);
    try {
      const own = (await this.runs.inputFiles(files)).map((f) => f.path);
      const att: string[] = [];
      for (const id of attachments) att.push(await this.runs.attachmentInputPath(id));
      return { text: input.order, files: [...new Set([...own, ...att])] };
    } catch (e) {
      throw new RunError('bad-request', e instanceof Error ? e.message : String(e));
    }
  }
}
