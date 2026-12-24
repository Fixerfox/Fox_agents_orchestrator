import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { GitCli, connectReviewHost, type CliRunner, type FetchFn } from '@orquestador/git';
import { createCodexEngine, codexQuery, codexServer, MEMORY_SERVER, claudePathPolicy, createClaudeEngine, type AppToolDef, type ClaudeEnvironment, type CreateAppServer, type QueryFn } from '@orquestador/claude';
import { agentsTotal, defaultSettings, searchMemory, type MemoryEntry } from '@orquestador/core';
import type { AppSettings, BranchGuardPort, LibraryReader, Orchestrator } from '@orquestador/core';
import { AppResources, createEngineOrchestrator, snapshotLibrary, withBuiltinAgents, type RunPorts, type RunSnapshots } from '@orquestador/runtime';
import { Studio, ProjectStore, observationsOf, libraryReaderOf, mediaStoreOf, runRepositoryOf } from '@orquestador/store';
import { BranchSpaceManager, cleanupBranchSpaces, workspaceFiles } from '@orquestador/workspace';
import { tmpdir } from 'node:os';
import { checkRunnerFor, evidenceFor } from './checks';

/** Único lugar que crea los adaptadores concretos y los conecta con los puertos [R56.5]. */

/** Lo que el orquestador necesita saber del proyecto abierto y de Ajustes, siempre al día [R27.1]. */
export interface OrchestratorContext {
  store: ProjectStore;
  projectRoot: string;
  settings(): AppSettings;
  apiKey(): Promise<string | undefined>;
  /** Secretos de un servidor MCP del proyecto; solo en el proceso principal [R30.4]. */
  mcpSecrets?(id: string, scope?: 'project' | 'app'): Promise<Record<string, string>>;
  /** Copias de las ejecuciones en marcha: sus pasos leen de ahí y no del disco [R52.1]. */
  snapshots?: RunSnapshots;
  /** Carpeta de los espacios de las ramas en paralelo, fuera de la de trabajo (datos de la app) [R73.6]. */
  spacesRoot?: string;
  /** Crea servidores MCP en proceso (el de la memoria del proyecto) [R76.15]. */
  createAppServer?: CreateAppServer;
  /** Carpeta de datos de la app: los agentes no la leen [R87.4]. */
  appDataDir?: string;
  /** ¿Se carga la configuración de Claude Code del proyecto para un paso en `dir`? [R88.4] */
  projectConfigTrusted?(dir: string): Promise<boolean>;
  /** Archivo de las aprobaciones de comandos de comprobación, en los datos de la app [R88.5]. */
  checksApprovalsFile?: string;
  /** Secretos que se han cargado para los agentes, para ocultarlos en los eventos [R90.6]. */
  secretValues?(): readonly string[];
}

/** Espacios abiertos de cada ejecución en marcha, para la vista previa [R73.19]. */
const liveSpaces = new Map<string, BranchSpaceManager>();

/** Carpeta en la que trabaja ahora un paso de una rama aislada [R73.19]. */
export const stepSpaceDir = (runId: string, key: string): string | undefined => liveSpaces.get(runId)?.dirForStep(key);

/** Espacios de las ramas en paralelo de una ejecución; se olvidan al cerrarlos todos [R73.2][R73.18]. */
export function branchSpacesFor(ctx: Pick<OrchestratorContext, 'store' | 'projectRoot' | 'spacesRoot'>) {
  return (runId: string): BranchSpaceManager => {
    const m = new BranchSpaceManager({ workRoot: () => ctx.store.getWorkFolder(), runDir: ctx.store.paths.runDir(runId), spacesRoot: ctx.spacesRoot ?? path.join(tmpdir(), 'orquestador-spaces') });
    liveSpaces.set(runId, m);
    const closeAll = m.closeAll.bind(m);
    m.closeAll = async () => {
      try {
        await closeAll();
      } finally {
        liveSpaces.delete(runId);
      }
    };
    return m;
  };
}

export const createProject = (root: string, init: { name: string }): Promise<ProjectStore> => ProjectStore.create(root, init);
export const openProject = (root: string): Promise<ProjectStore> => ProjectStore.open(root);

/** Biblioteca del proyecto, leída de la copia de la ejecución si la tiene [R52.1]. */
const libraryOf = (ctx: Pick<OrchestratorContext, 'store' | 'snapshots'>): LibraryReader => withBuiltinAgents(snapshotLibrary(libraryReaderOf(ctx.store), ctx.snapshots));

/** Entorno del adaptador de Claude: lee agentes, contextos y skills del proyecto [R27.10] o de la copia [R52.1]. */
export function claudeEnvironment(ctx: OrchestratorContext): ClaudeEnvironment {
  const library = libraryOf(ctx);
  return {
    projectRoot: ctx.projectRoot,
    contextRoot: id => ctx.store.contextRoot(id),
    skillRoot: id => ctx.store.skillRoot(id),
    settings: ctx.settings,
    apiKey: ctx.apiKey,
    workFolder: () => ctx.store.getWorkFolder(),
    ...(ctx.appDataDir ? { appDataDir: ctx.appDataDir } : {}),
    ...(ctx.projectConfigTrusted ? { projectConfigTrusted: ctx.projectConfigTrusted } : {}),
    backup: (runId, abs, rel) => ctx.store.backupFile(runId, abs, rel),
    async loadAgent(id, runId) {
      return (await library.agents(runId)).find((a) => a.id === id);
    },
    async loadContexts(ids, runId) {
      const all = await library.contexts(runId);
      return ids.flatMap((id) => all.filter((c) => c.id === id));
    },
    async loadSkills(ids, runId) {
      const all = await library.skills(runId);
      return ids.flatMap((id) => all.filter((s) => s.id === id));
    },
    // `memoria_proyecto`: buscar y leer, solo lectura, sobre la copia de la ejecución [R76.15].
    ...(ctx.createAppServer ? { memoryServer: (runId: string | undefined, scopes: readonly string[]) => ctx.createAppServer!(MEMORY_SERVER, memoryTools(() => library.projectMemory?.(runId) ?? Promise.resolve([]), scopes)) } : {}),
    async loadMcp(ids, runId) {
      const all = await library.mcp(runId);
      const picked = ids.flatMap((id) => all.filter((m) => m.id === id && m.enabled));
      return Promise.all(picked.map(async (def) => ({ def, secrets: (await ctx.mcpSecrets?.(def.id, def.scope)) ?? {} })));
    },
  };
}

/**
 * Devuelve al punto de partida lo que tocó un intento fallido [R71.10]: lo modificado desde la copia de la ejecución
 * (R31.6) y lo creado se borra. Nunca sale de la carpeta de trabajo.
 */
export function restoreAttemptFiles(store: Pick<ProjectStore, 'restoreBackup' | 'getWorkFolder'>) {
  return async (runId: string, files: { path: string; change?: 'created' | 'modified' }[], dir?: string) => {
    const restored: string[] = [];
    const removed: string[] = [];
    const failed: { path: string; reason: string }[] = [];
    // En una rama aislada se devuelve en su espacio [R73.8].
    const root = path.resolve(dir ?? (await store.getWorkFolder()));
    for (const f of files) {
      const abs = path.resolve(root, ...f.path.split('/'));
      if (abs !== root && !abs.startsWith(root + path.sep)) {
        failed.push({ path: f.path, reason: 'fuera de la carpeta de trabajo' });
        continue;
      }
      try {
        if (f.change === 'created') {
          await fsp.rm(abs, { force: true });
          removed.push(f.path);
        } else if (await store.restoreBackup(runId, f.path, dir)) restored.push(f.path);
        else failed.push({ path: f.path, reason: 'no hay copia' });
      } catch (e) {
        failed.push({ path: f.path, reason: e instanceof Error ? e.message : String(e) });
      }
    }
    return { restored, removed, failed };
  };
}

/** Ajustes del proyecto abierto, para los límites de toda la app. */
let appSettings: () => AppSettings = defaultSettings;
/** Uno por app: agentes y decisiones a la vez y enfriamiento del proveedor, para todas las ejecuciones [R77.1][R77.4]. */
export const appResources = new AppResources({ maxAgents: () => agentsTotal(appSettings()), provider: () => appSettings().engine });

/** Orquestador del proyecto con Codex, Claude y el motor de demostración [R27.1][R56.5]. */
export function composeOrchestrator(ctx: OrchestratorContext, query: QueryFn, queryCodex: QueryFn = codexQuery): Orchestrator {
  appSettings = ctx.settings;
  return createEngineOrchestrator(
    { ...(ctx.secretValues ? { secretValues: ctx.secretValues } : {}), library: libraryOf(ctx), settings: ctx.settings, media: mediaStoreOf(ctx.store), resources: appResources, restoreFiles: restoreAttemptFiles(ctx.store), spaces: branchSpacesFor(ctx), checkRunner: checkRunnerFor(ctx.store, ctx.checksApprovalsFile), evidence: evidenceFor(ctx.store) },
    [
      createClaudeEngine(claudeEnvironment(ctx), query),
      createCodexEngine(claudeEnvironment({ ...ctx, createAppServer: codexServer }), queryCodex),
    ],
  );
}

/** Puertos del servicio de ejecución para un proyecto [R56.5]. */
/** Git de la carpeta del proyecto; apagado (motor simulado) se comporta como una carpeta sin repositorio [R97.1]. */
export function projectGit(store: Pick<ProjectStore, 'getWorkFolder'>, enabled: () => boolean = () => true): BranchGuardPort {
  const cli = new GitCli(() => store.getWorkFolder());
  return {
    state: async () => (enabled() ? cli.state() : { repo: false, dirty: 0, branches: [] }),
    createBranch: (name, from) => cli.createBranch(name, from),
    stash: (label) => cli.stash(label),
  };
}

/** Clave del token de las PR o MR de un servidor en el almacén cifrado [R99.8]. */
export const reviewTokenKey = (host: string): string => `review:${host.toLowerCase()}`;

export interface ReviewDeps {
  /** Token guardado para ese servidor, si lo hay. */
  token?: (host: string) => Promise<string | undefined>;
  run?: CliRunner;
  fetch?: FetchFn;
}

export function composeRunPorts(store: ProjectStore, opts: { git?: () => boolean; reviews?: ReviewDeps } = {}): RunPorts {
  return { runs: runRepositoryOf(store), library: libraryReaderOf(store), policy: claudePathPolicy, files: workspaceFiles, stepDir: stepSpaceDir, observations: observationsOf(store.paths, () => store.getWorkFolder()), memory: { remember: add => store.recall({ add }), load: () => store.loadProjectMemory(), save: (entries) => store.saveProjectMemory(entries) }, git: projectGit(store, opts.git), repo: new GitCli(() => store.getWorkFolder()),
    // El token solo se lee para el servidor de `origin`, y solo viaja a él [R99.5].
    reviews: async (repo) => connectReviewHost(repo, { cwd: await store.getWorkFolder(), token: await opts.reviews?.token?.(repo.host), ...(opts.reviews?.run ? { run: opts.reviews.run } : {}), ...(opts.reviews?.fetch ? { fetch: opts.reviews.fetch } : {}) }),
  };
}

/** Biblioteca del proyecto sin copias, para listar trabajos [R52.4]. */
export const composeLibrary = (store: ProjectStore): LibraryReader => libraryReaderOf(store);

/** Al arrancar la app: borra los espacios de un cierre inesperado y lo que git recuerda de ellos [R73.18]. */
export const cleanupSpaces = (spacesRoot: string, roots: readonly string[]): Promise<number> => cleanupBranchSpaces(spacesRoot, roots).catch(() => 0);

/** Las dos herramientas de `memoria_proyecto`, sin forma de escribir [R76.15]. */
export function memoryTools(entries: () => Promise<MemoryEntry[]>, scopes: readonly string[]): AppToolDef[] {
  const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
  const show = (e: MemoryEntry) => `${e.id} · ${e.title}\n${e.text}`;
  return [
    {
      name: 'buscar',
      description: 'Busca en la memoria del proyecto (convenciones, preferencias y lecciones aprobadas) por palabras.',
      params: { texto: { type: 'string', description: 'Palabras que buscar' } },
      handler: async (args) => {
        const found = searchMemory(await entries(), scopes, String(args['texto'] ?? '')).filter((e) => e.kind !== 'false-alarm');
        return text(found.length > 0 ? found.map(show).join('\n\n') : 'No hay nada sobre eso en la memoria del proyecto.');
      },
    },
    {
      name: 'leer',
      description: 'Lee una entrada de la memoria del proyecto por su id.',
      params: { id: { type: 'string', description: 'Id de la entrada' } },
      handler: async (args) => {
        const e = (await entries()).find((x) => x.id === String(args['id']) && x.status === 'active' && scopes.includes(x.scope) && x.kind !== 'false-alarm');
        return e ? text(show(e)) : { ...text('No existe esa entrada.'), isError: true };
      },
    },
  ];
}

export const composeStudio = (dir: string) => new Studio(path.join(dir, 'studio'), path.join(dir, 'config', 'mcp'));
