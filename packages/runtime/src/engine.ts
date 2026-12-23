import { AgentError, DEFAULT_REVIEW_CRITERIA, Orchestrator, PROJECT_MEMORY_TOKENS, recallFor, memoryFor, renderProjectMemory, ruleProposals, BURN_RATE_USD_PER_MIN, TOKEN_GROUP_CHARS, TOKEN_GROUP_MS, scopesFor, effectivePermission, observerMax, observerModel, isolatesBranches, supervisorStopAt, supervisorUnverified, type BranchSpaces, type CheckRunner, type ConfirmRequest, type EvidenceSource, supervisorHumanChecks, supervisorModel, supervisorReviews, type AgentEngine, type AgentProfile, type AppSettings, type Decider, type Id, type KnowledgeExtra, type LibraryReader, type MediaStore, type RunOptions } from '@orquestador/core';
import { createDemoParts } from './demo';
import type { AppResources } from './resources';

/** Lo que el orquestador necesita saber del proyecto abierto y de Ajustes, siempre al día [R27.1]. */
export interface EngineContext {
  /** Biblioteca del proyecto, con las copias de las ejecuciones en marcha si las hay [R52.1]. */
  library: LibraryReader;
  settings(): AppSettings;
  /** Devuelve al punto de partida lo que tocó un intento fallido [R71.10]. */
  restoreFiles?(runId: Id, files: { path: string; change?: 'created' | 'modified' }[], dir?: string): Promise<{ restored: string[]; removed: string[]; failed: { path: string; reason: string }[] }>;
  /** Espacios de las ramas en paralelo de una ejecución [R73.2]. */
  spaces?(runId: Id): BranchSpaces;
  /** Comprobaciones deterministas y evidencia para la revisión [R75.4][R75.7]. */
  checkRunner?: CheckRunner;
  evidence?: EvidenceSource;
  /** Agentes y decisiones a la vez en toda la app, y enfriamiento del proveedor; uno por app [R77.1][R77.4]. */
  resources?: AppResources;
  /** Secretos que la app conoce, para ocultarlos tal cual en los eventos [R90.6]. */
  secretValues?(): readonly string[];
  /** Dónde guardar las imágenes de las herramientas [R100.6]. */
  media?: MediaStore;
}

/** Ficha de un agente con lo enchufado a su paso, para quien reparte [R59.18]. */
async function profileOf(library: LibraryReader, id: Id, extra: KnowledgeExtra | undefined, runId: Id): Promise<AgentProfile | undefined> {
  const [agents, skills, mcp] = await Promise.all([library.agents(runId), library.skills(runId), library.mcp(runId)]);
  const agent = agents.find((a) => a.id === id);
  if (!agent) return undefined;
  const names = (list: readonly { id: Id; name: string }[], ids: readonly Id[]) => [...new Set(ids)].map((i) => list.find((x) => x.id === i)?.name ?? i);
  return {
    name: agent.name,
    ...(agent.description ? { purpose: agent.description } : {}),
    skills: names(skills, [...agent.skillIds, ...(extra?.skillIds ?? [])]),
    mcp: names(mcp, [...(agent.mcpIds ?? []), ...(extra?.mcpIds ?? [])]),
  };
}

/**
 * Orquestador que elige el motor en cada paso según Ajustes: el de `engines` cuyo id coincide con `settings().engine`
 * y, si no hay ninguno, los agentes de demostración [R27.1][R56.4]. Cambiar el motor en Ajustes se nota en la
 * siguiente ejecución.
 */
export function createEngineOrchestrator(ctx: EngineContext, engines: readonly AgentEngine[]): Orchestrator {
  const demo = createDemoParts();
  const pick = (): Pick<AgentEngine, 'adapter' | 'decider' | 'sharedCache'> => engines.find((e) => e.id === ctx.settings().engine) ?? demo;
  /** Decisiones de un motor, con las opcionales que falten resueltas como siempre. */
  const deciderOf = (current: () => Pick<AgentEngine, 'adapter' | 'decider'>): Decider => {
    const conditions: Decider['conditions'] = (r, s) => {
      const chosen = current().decider;
      if (!chosen.conditions) throw new AgentError('El motor activo no sabe evaluar varias condiciones a la vez');
      return chosen.conditions(r, s);
    };
    // Cada decisión espera al proveedor y a su hueco en toda la app [R77.1][R77.4].
    const lim = <T>(s: AbortSignal, f: () => Promise<T>): Promise<T> => (ctx.resources ? ctx.resources.decision(s, f) : f());
    const d: Decider = {
      route: (r, s) => current().decider.route(r, s),
      judge: (r, s) => current().decider.judge(r, s),
      condition: (r, s) => current().decider.condition(r, s),
      // Solo se ofrece si el motor la tiene: si no, el router pregunta una por una [R63.16].
      ...(current().decider.conditions ? { conditions } : {}),
      judgeReview: async (r, s) => {
        const chosen = current().decider;
        if (chosen.judgeReview) return chosen.judgeReview(r, s);
        const res = await chosen.judge({ prompt: r.criteria ?? DEFAULT_REVIEW_CRITERIA, output: r.output, iteration: r.round }, s);
        return { approved: res.done, reason: res.reason, ...(res.usage ? { usage: res.usage } : {}) };
      },
      // Sin `blame` falla a propósito: `blameStep` lo trata como no saber y propone el último paso [R53.5].
      blame: (r, s) => {
        const chosen = current().decider;
        if (!chosen.blame) throw new AgentError('El motor activo no sabe proponer a qué paso volver');
        return chosen.blame(r, s);
      },
      supervise: (r, s) => {
        const chosen = current().decider;
        if (!chosen.supervise) throw new AgentError('El motor activo no sabe revisar');
        return chosen.supervise(r, s);
      },
      verifyRun: (r, s) => {
        const chosen = current().decider;
        if (!chosen.verifyRun) throw new AgentError('El motor activo no sabe comprobar el resultado');
        return chosen.verifyRun(r, s);
      },
      // Solo si el motor sabe confirmar leyendo: si no, la revisión se queda como estaba [R110.6].
      ...(current().decider.confirm ? { confirm: (r: ConfirmRequest, s: AbortSignal) => current().decider.confirm!(r, s) } : {}),
      resolve: (r, s) => {
        const chosen = current().decider;
        if (!chosen.resolve) throw new AgentError('el motor activo no sabe decidir por ti.');
        return chosen.resolve(r, s);
      },
      // Sin consulta al modelo, la regla fija [R76.9].
      proposeMemory: async (r, s) => {
        const chosen = current().decider;
        return chosen.proposeMemory ? chosen.proposeMemory(r, s) : { proposals: ruleProposals(r.signals) };
      },
      transform: (r, s) => {
        const chosen = current().decider;
        if (!chosen.transform) throw new AgentError('El motor activo no sabe transformar con Claude');
        return chosen.transform(r, s);
      },
    };
    // El Observador no ocupa plaza: si el proveedor está ocupado, su consulta falla y se apunta [R105.19].
    const watching = current().decider.observe;
    const observe: Pick<Decider, 'observe'> = watching ? { observe: (r, s) => watching.call(current().decider, r, s) } : {};
    const out: Record<string, unknown> = {};
    for (const [k, f] of Object.entries(d)) out[k] = (r: unknown, s: AbortSignal) => lim(s, async () => (f as (r: unknown, s: AbortSignal) => Promise<unknown>)(r, s));
    return { ...out, ...observe } as unknown as Decider;
  };
  // Un subdiagrama es otro diagrama del proyecto en su última versión guardada [R33.7], o la de la copia de la
  // ejecución [R52.1].
  // El Supervisor va siempre; revisa con IA si está activa y el motor sabe hacerlo [R60.12][R60.14].
  const supervisor = { burnRate: () => ctx.settings().burnRateUsdPerMin ?? BURN_RATE_USD_PER_MIN, review: () => supervisorReviews(ctx.settings()), model: () => supervisorModel(ctx.settings()), humanChecks: () => supervisorHumanChecks(ctx.settings()), stopAt: () => supervisorStopAt(ctx.settings()), unverified: () => supervisorUnverified(ctx.settings()) };
  return new Orchestrator({
    getAdapter: () => pick().adapter,
    // Fuera de una ejecución (proponer una corrección) vale el motor de Ajustes en cada momento.
    decider: deciderOf(pick),
    // Cada ejecución fija el suyo al arrancar: cambiar Ajustes vale para las siguientes [R63.13].
    forRun: () => {
      const chosen = pick();
      return { getAdapter: () => chosen.adapter, decider: deciderOf(() => chosen), review: () => chosen.decider.supervise !== undefined, ...(chosen.sharedCache ? { sharedCache: true } : {}) };
    },
    supervisor,
    ...(ctx.media ? { media: ctx.media } : {}),
    ...(ctx.resources ? { resources: ctx.resources } : {}),
    // Los tokens seguidos de un paso van juntos al registro [R77.15].
    coalesceTokens: { ms: TOKEN_GROUP_MS, chars: TOKEN_GROUP_CHARS },
    // El tope de la memoria de la ejecución, de Ajustes [R72.15].
    memory: { tokens: () => ctx.settings().memoryTokens },
    loopContext: true,
    ...(ctx.secretValues ? { secretValues: ctx.secretValues } : {}),
    // Cada paso sabe quién recibe su salida, qué revisión le espera y en qué vuelta va [R80.10].
    flow: true,
    agentProfile: (id, extra, runId) => profileOf(ctx.library, id, extra, runId),
    ...(ctx.restoreFiles ? { restoreFiles: (runId: Id, files: { path: string; change?: 'created' | 'modified' }[], dir?: string) => ctx.restoreFiles!(runId, files, dir) } : {}),
    // Las ramas en paralelo, aisladas si Ajustes lo dice (activo por defecto) [R73.2].
    ...(ctx.spaces ? { spaces: (runId: Id) => (isolatesBranches(ctx.settings()) ? ctx.spaces!(runId) : undefined) } : {}),
    // La memoria del proyecto, la de la copia de la ejecución [R76.13][R76.14]; sus avisos falsos, al Supervisor [R76.17].
    projectMemory: async (runId, o) => {
      const entries = (await ctx.library.projectMemory?.(runId)) ?? [];
      const r = renderProjectMemory(entries, o, ctx.settings().projectMemoryTokens ?? PROJECT_MEMORY_TOKENS);
      const remaining = Math.floor((ctx.settings().projectMemoryTokens ?? PROJECT_MEMORY_TOKENS) * 3.5) - (r?.text.length ?? 0);
      const history = recallFor(await ctx.library.recollections?.(runId).catch(() => []) ?? [], o.query, o.agentId, remaining);
      return r || history ? { text: r?.text ?? '', ids: r?.ids ?? [], scopes: scopesFor(o), history } : undefined;
    },
    falseAlarms: async (runId, o) => memoryFor((await ctx.library.projectMemory?.(runId)) ?? [], o, ['false-alarm']).map((e) => `${e.title}: ${e.text}`),
    // Comprobaciones: las de la ficha del agente se suman a las del paso [R75.2].
    checks: {
      ...(ctx.checkRunner ? { runner: ctx.checkRunner } : {}),
      ...(ctx.evidence ? { evidence: ctx.evidence } : {}),
      agentChecks: async (id, runId) => (await ctx.library.agents(runId)).find((a) => a.id === id)?.checks,
    },
    // Un agente de solo lectura no necesita espacio [R73.2].
    canWrite: async (id, runId) => {
      const agent = (await ctx.library.agents(runId)).find((a) => a.id === id);
      return !agent || effectivePermission(agent, ctx.settings()) !== 'readonly';
    },
    // Los límites de la ficha del agente [R70.7].
    agentLimits: async (id, runId) => (await ctx.library.agents(runId)).find((a) => a.id === id)?.limits,
    resolveTemplate: (id, _version, runId) => ctx.library.diagram(id, runId),
  });
}

/** Opciones de cada ejecución que salen de Ajustes: paralelo, jitter, límites de tiempo y preguntas [R23.6][R70.7][R70.21][R71.3]. */
export function runDefaultsFrom(settings: AppSettings): RunOptions {
  return {
    maxConcurrency: settings.maxParallel,
    ...(settings.onBudget ? { onBudget: settings.onBudget } : {}),
    retry: { maxAttempts: 3, baseDelayMs: 1000, jitter: true },
    ...(settings.limits ? { limits: { ...settings.limits } } : {}),
    ...(settings.unanswered ? { unanswered: { ...settings.unanswered } } : {}),
    // El modo desarrollador queda fijo al lanzar [R105.2].
    ...(settings.developerMode ? { observe: { model: observerModel(settings), maxConsults: observerMax(settings), ...(settings.orchestratorCode ? { codeFolder: settings.orchestratorCode } : {}) } } : {}),
  };
}
