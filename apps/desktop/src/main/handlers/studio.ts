import { randomUUID } from 'node:crypto';
import { askOnce, extractJson } from '@orquestador/claude';
import { containsSecrets, modelFor, effectivePermission, recordsOf, teamDiagram, TEAM_PLANNER, type TeamAgent } from '@orquestador/core';
import { CHANNELS, type StudioRequest, type StudioView } from '@orquestador/editor';
import { TeamSession } from '@orquestador/runtime';
import { projectKey, publishDiagram, StoreError } from '@orquestador/store';
import { handleProject, setProject } from './project';
import { activeQuery, activeVault, createHandlerState, disposeHandlers, requireRuns, requireStore, scrubPaths, type HandlerState } from './state';

function count(h: HandlerState) {
  const running = h.runs?.runningCount() ?? 0;
  return running + (h.runs?.queued().length ?? 0) + (h.team?.active && !running ? 1 : 0);
}

async function profiles(h: HandlerState): Promise<TeamAgent[]> {
  const { engine, defaultModel } = h.settings;
  return (await requireStore(h).runtimeAgents()).map(a => ({
    id: a.id, name: a.name, description: a.description.slice(0, 500), permission: effectivePermission(a, h.settings), skills: a.skillIds,
    engine, model: engine === 'simulated' ? 'simulated' : modelFor(engine, a.model, defaultModel),
    mcp: a.mcpIds ?? [], icon: a.icon, tone: a.tone,
  }));
}

function start(h: HandlerState, req: Extract<StudioRequest, { action: 'start' }>) {
  const studio = h.deps.studio!;
  const store = requireStore(h);
  const runs = requireRuns(h);
  const settings = h.settings;
  const query = activeQuery(h);
  const agents = () => profiles(h);
  if (h.nextContexts?.some(([id]) => id !== '*' && !req.limits.allowed.includes(id))) {
    throw new StoreError('invalid', 'Hay contexto preparado para un agente no seleccionado. Inclúyelo o borra su contexto de encargo.');
  }
  const session = new TeamSession({
    runs, agents, context: async () => store.baseContext,
    save: chat => studio.saveChat(store, chat),
    async decide(input, signal) {
      if (settings.engine !== h.settings.engine) throw new Error('Cambió el motor. Revisa el equipo antes de continuar.');
      if (settings.engine === 'simulated') {
        const { tasks, goal, agents: available } = JSON.parse(input) as { tasks: unknown[]; goal: string; agents: TeamAgent[] };
        const proposal = tasks.length ? { action: 'finish', message: 'Simulación terminada. Revisa los resultados de la tanda.' } : {
          action: 'work', important: false, message: 'Simulación sin IA. Se usará el equipo seleccionado en orden de catálogo.',
          tasks: available.slice(0, req.limits.parallel).map(a => ({ agentId: a.id, task: goal.slice(0, 4000) })),
        };
        return { proposal, tokens: 0 };
      }
      if (!query) throw new Error('Motor no disponible.');
      try {
        const reply = await askOnce({ query, settings, signal, cwd: store.paths.root, apiKey: await activeVault(h)?.read(), system: TEAM_PLANNER, prompt: input });
        return { proposal: extractJson(reply.text), tokens: (reply.usage?.inputTokens ?? 0) + (reply.usage?.outputTokens ?? 0) };
      } catch (e) { throw new Error(scrubPaths(e instanceof Error ? e.message : 'Error del planificador', h.root), { cause: e }); }
    },
  }, 'chat-' + randomUUID(), req.goal, req.limits, h.nextContexts);
  delete h.nextContexts;
  h.team = session;
  session.start();
}

async function context(h: HandlerState, req: Extract<StudioRequest, { action: 'context' }>) {
  const store = requireStore(h);
  const target = req.agentId ?? '*';
  if (req.agentId && !await store.agents.exists(req.agentId)) throw new StoreError('invalid', 'Agente no disponible.');
  if (req.chatId && (!h.team?.active || h.team.chat.id !== req.chatId)) throw new StoreError('invalid', 'La conversación ha cambiado.');
  const session = req.chatId ? h.team : undefined;
  if (session && req.agentId && !session.chat.limits.allowed.includes(req.agentId)) throw new StoreError('invalid', 'Agente ajeno al equipo.');
  const notes = new Map(session ? session.chat.contexts : h.nextContexts);
  const previous = req.scope === 'project' ? (req.agentId ? store.agentContexts.get(target) : store.baseContext) : notes.get(target);
  if (req.text === undefined) return previous ?? '';
  const text = [req.replace ? '' : previous, req.text.trim()].filter(Boolean).join('\n\n');
  if (text.length > 12000 || containsSecrets(text)) throw new StoreError('invalid', 'El contexto contiene posibles secretos o supera 12.000 caracteres.');
  if (req.scope === 'project') {
    await h.deps.studio!.setProjectContext(store, req.agentId, text);
  } else {
    if (text) notes.set(target, text);
    else notes.delete(target);
    if (session) await session.changeContexts([...notes]);
    else h.nextContexts = [...notes];
  }
  return text;
}

/** Cada servicio conserva su propio estado incluso si se abre otra carpeta [R114.2]. */
export class Workspaces {
  private readonly background = new Map<string, HandlerState>();
  private switching = false;
  constructor(public current: HandlerState) {}

  private all() { return [this.current, ...this.background.values()]; }
  active() { return this.all().reduce((n, h) => n + count(h), 0); }
  dispose() {
    for (const state of this.all()) {
      if (state.team?.active) state.team.control('cancel');
      disposeHandlers(state);
    }
  }

  async open(channel: string, arg: unknown) {
    if (this.switching) throw new StoreError('unavailable', 'Ya se está cambiando de proyecto.');
    this.switching = true;
    try {
      const current = this.current;
      const next = createHandlerState(current.deps);
      if (channel === CHANNELS.studio) {
        const request = arg as StudioRequest;
        if (request.action === 'switch') {
          const selected = this.background.get(request.id);
          if (!selected) throw new StoreError('not-found', 'Proyecto no disponible.');
          await this.activate(selected);
        } else {
          const library = await current.deps.studio!.global();
          next.global = true;
          await setProject(next, library.paths.root, library);
          await this.activate(next);
        }
        return this.overview(false);
      }
      const result = await handleProject(next, channel, arg);
      if (next.store) await this.activate(next);
      return result;
    } finally { this.switching = false; }
  }

  private async activate(next: HandlerState) {
    const id = projectKey(next.root!);
    if (this.current.root && id === projectKey(this.current.root)) return;
    const target = this.background.get(id) ?? next;
    if (target.deps.settings) target.settings = await target.deps.settings.load();
    if (this.current.root) {
      disposeHandlers(this.current);
      this.current.pending = undefined;
      this.background.set(projectKey(this.current.root), this.current);
    }
    this.background.delete(id);
    this.current = target;
  }

  private async overview(details: boolean): Promise<StudioView> {
    const h = this.current;
    const studio = h.deps.studio!;
    const projects = await Promise.all(this.all().filter(s => s.store).map(async s => ({
      id: projectKey(s.root!), name: (await s.store!.info()).name, running: count(s), current: s === h,
    })));
    const data: StudioView = { global: !!h.global, projects };
    if (details && h.store) {
      if (!h.global) data.config = await studio.configure(h.store);
      data.versions = await studio.versions();
      data.resources = await studio.resources(h.store);
      if (!h.global) data.profiles = await profiles(h);
    }
    return data;
  }

  async command(req: StudioRequest): Promise<StudioView> {
    const h = this.current;
    const studio = h.deps.studio;
    if (!studio) throw new StoreError('unavailable', 'Espacio de trabajo no disponible.');
    if (req.action === 'switch' || req.action === 'global') return this.open(CHANNELS.studio, req) as Promise<StudioView>;
    if (req.action === 'overview') return this.overview(true);
    const store = requireStore(h);
    if (req.action === 'publish' && h.global) {
      await studio.release();
      return this.overview(true);
    }
    if (h.global) throw new StoreError('invalid', 'Elige un proyecto de ejecución.');
    if (req.action === 'configure') {
      if (count(h)) throw new StoreError('invalid', 'Espera a que termine el trabajo antes de cambiar el contexto.');
      await studio.configure(store, req.config);
      return this.overview(true);
    }
    if (req.action === 'copy') {
      await studio.copy(store, req.kind, req.id, req.global);
      return this.overview(true);
    }
    const view: StudioView = { projects: [], global: false };
    if (req.action === 'context') return { ...view, contextText: await context(h, req) };
    if (req.action === 'records') {
      const { backlog, unsubscribe } = await requireRuns(h).subscribe(req.id, 1, () => undefined);
      unsubscribe();
      return { ...view, records: recordsOf(backlog) };
    }
    if (req.action === 'start') {
      if (h.team?.active) throw new StoreError('invalid', 'Ya hay un equipo activo en este proyecto.');
      start(h, req);
    } else if (req.action === 'save') {
      const chat = h.team?.chat ?? await studio.lastChat(store);
      if (!chat) throw new StoreError('invalid', 'No hay una conversación.');
      const diagram = teamDiagram('flow-' + randomUUID(), req.name.trim(), chat.rounds);
      await publishDiagram(req.global ? await studio.global() : store, diagram);
      return this.overview(true);
    } else if (req.action !== 'team') {
      if (!h.team) throw new StoreError('invalid', 'No hay una conversación activa.');
      try { h.team.control(req.action, req.action === 'reply' ? req.text : undefined, req.action === 'reply' ? req.questionId : undefined); }
      catch (e) { throw new StoreError('invalid', e instanceof Error ? e.message : 'Acción no disponible.'); }
    }
    return h.team ? { ...view, ...await h.team.view() } : { ...view, chat: await studio.lastChat(store) };
  }
}
