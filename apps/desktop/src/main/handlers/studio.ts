import { randomUUID } from 'node:crypto';
import { plannerThread } from '../team-thread';
import { extractJson } from '@orquestador/claude';
import { exactPreference, teamInstructions } from '../team-capabilities';
import { chatRecollections, recallFor, renderProjectMemory, containsSecrets, folderLabel, modelsFor, modelFor, effectivePermission, recentId, recordsOf, redactString, teamDiagram, type TeamAgent, type TeamLimits } from '@orquestador/core';
import { CHANNELS, chatStatusOf, type StudioRequest, type StudioView } from '@orquestador/editor';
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
  const store = requireStore(h);
  const [agents, servers] = await Promise.all([store.runtimeAgents(), store.listMcp()]);
  const enabled = servers.filter(m => m.enabled).map(({ id, name, description }) => ({
    id, name: redactString(name), description: scrubPaths(redactString(description), h.root),
  }));
  return agents.map(a => ({
    id: a.id, name: a.name, description: a.description.slice(0, 500), permission: effectivePermission(a, h.settings), skills: a.skillIds,
    engine, model: engine === 'simulated' ? 'simulated' : modelFor(engine, a.model, defaultModel),
    servers: enabled.filter(m => a.mcpIds?.includes(m.id)),
    mcp: enabled.filter(m => a.mcpIds?.includes(m.id)).map(m => m.id), icon: a.icon, tone: a.tone,
  }));
}

function simulate(input: string, parallel: number) {
  const { tasks, goal, agents } = JSON.parse(input) as { tasks: unknown[]; goal: string; agents: TeamAgent[] };
  if (tasks.length) return { action: 'finish', message: 'Simulación terminada. Puedes revisar las entregas y seguir escribiendo aquí.' };
  if (!agents.length || /^(?:¡?hola[!,. ]*|¿?qué agentes (?:hay|tienes|están disponibles)\??)$/iu.test(goal.trim())) {
    const team = agents.map(a => a.name).join(', ').slice(0, 4000) || 'sin agentes disponibles';
    return { action: 'answer', message: 'Simulación sin IA. Equipo del proyecto: ' + team + '.' };
  }
  const selected = agents.slice(0, parallel);
  return {
    action: 'work', important: false, message: 'Simulación sin IA. Asignación por orden de catálogo a ' + selected.map(a => a.name).join(', ') + '.',
    tasks: selected.map(a => ({ agentId: a.id, task: goal.slice(0, 4000) })),
  };
}

async function start(h: HandlerState, req: Extract<StudioRequest, { action: 'start' }>) {
  const studio = h.deps.studio!;
  const store = requireStore(h);
  const last = h.team;
  if (last?.active) throw new StoreError('invalid', 'Ya hay un equipo activo en este proyecto.');
  const previous = req.chatId ? (last ? (await last.view()).chat : await studio.lastChat(store)) : undefined;
  if (req.chatId && previous?.id !== req.chatId) throw new StoreError('invalid', 'La conversación ha cambiado.');
  const agents = () => profiles(h);
  const allowed = req.limits?.allowed ?? (await agents()).slice(0, 100).map(a => a.id);
  const limits: TeamLimits = {
    ...(req.limits ?? { mode: 'guided', parallel: 3, depth: 2, rounds: 5 }), allowed,
  };
  for (const model of [limits.simpleModel, limits.complexModel]) {
    if (model !== undefined && (h.settings.engine === 'simulated' || !modelsFor(h.settings.engine).some(m => m.id === model))) {
      throw new StoreError('invalid', 'El modelo elegido no corresponde al motor activo.');
    }
  }
  // Otro mensaje puede haber iniciado una sesión mientras leíamos el historial o el catálogo.
  if (h.team !== last) throw new StoreError('invalid', 'La conversación ha cambiado.');
  const runs = requireRuns(h);
  const settings = h.settings;
  const query = activeQuery(h);
  if (h.nextContexts?.some(([id]) => id !== '*' && !limits.allowed.includes(id))) {
    throw new StoreError('invalid', 'Hay contexto preparado para un agente no seleccionado. Inclúyelo o borra su contexto de encargo.');
  }
  const decideOnce = plannerThread();
  const session = new TeamSession({
    runs, agents,
    lookup: async (goal, resolved) => {
      if (store.baseContext || settings.globalPreferences || settings.projectMemoryTokens === 0 || containsSecrets(goal) || !/^(?:¿?qué|¿?cuál|prefiero) /i.test(goal)) return;
      const rules = await store.loadProjectMemory().catch(() => undefined);
      if (!rules || rules.length) return;
      const index = await store.recall().catch(() => undefined);
      if (index) return exactPreference(goal, index, resolved);
    },
    context: async (query, included) => {
      const index = await store.recall().catch(() => undefined);
      const approved = renderProjectMemory(await store.loadProjectMemory().catch(() => []), {}, settings.projectMemoryTokens);
      const budget = Math.floor((settings.projectMemoryTokens ?? 1500) * 3.5) - (approved?.text.length ?? 0);
      const history = index?.enabled ? recallFor(index.items, query, undefined, budget, item => included(item.id)) : '';
      return [settings.globalPreferences && 'Preferencias generales, subordinadas al proyecto y al encargo actual · ' + settings.globalPreferences, store.baseContext, approved?.text, history].filter(Boolean).join('\n\n');
    },
    save: async chat => {
      await studio.saveChat(store, chat);
      const add = chatRecollections(chat);
      if (add.length) await store.recall({ add }).catch(() => undefined);
    },
    async decide(input, signal) {
      if (settings.engine !== h.settings.engine) throw new Error('Cambió el motor. Revisa el equipo antes de continuar.');
      if (settings.engine === 'simulated') return { proposal: simulate(input, limits.parallel), tokens: 0 };
      if (!query) throw new Error('Motor no disponible.');
      try {
        const reply = await decideOnce({ query, settings, signal, cwd: store.paths.root, apiKey: await activeVault(h)?.read(), system: teamInstructions(settings.engine, input), prompt: input });
        return { requestSize: reply.requestSize, resumed: reply.resumed === true, proposal: extractJson(reply.text), tokens: (reply.usage?.inputTokens ?? 0) + (reply.usage?.outputTokens ?? 0), usage: reply.usage };
      } catch (e) { throw new Error(scrubPaths(e instanceof Error ? e.message : 'Error del planificador', h.root), { cause: e }); }
    },
  }, previous?.id ?? 'chat-' + randomUUID(), req.goal.trim(), limits, h.nextContexts, previous ?? undefined);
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
  private readonly changingChat = new WeakSet<HandlerState>();
  private readonly lastStatus = new WeakMap<HandlerState, ReturnType<typeof chatStatusOf>>();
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
      id: projectKey(s.root!), recentId: recentId(s.root!), global: !!s.global,
      ...(!s.global ? { folder: folderLabel(await s.store!.getWorkFolder()) } : {}),
      name: (await s.store!.info()).name, running: count(s), current: s === h,
    })));
    const data: StudioView = { global: !!h.global, projects, engine: h.settings.engine };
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
    if (req.action === 'chatStatus') {
      const view = { projects: [], global: !!h.global };
      if (h.global) return { ...view, chatStatus: null };
      // Solo la primera consulta de un proyecto sin sesión necesita leer el historial.
      if (!h.team && !this.lastStatus.has(h)) {
        const status = chatStatusOf(await studio.lastChat(store));
        if (!this.lastStatus.has(h)) this.lastStatus.set(h, status);
      }
      const session = h.team;
      if (!session) return { ...view, chatStatus: this.lastStatus.get(h) ?? null };
      const pending = session.run && ['running', 'paused'].includes(session.chat.status)
        ? requireRuns(h).pending(session.run).length : 0;
      return { ...view, chatStatus: chatStatusOf(session.chat, pending) };
    }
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
    if (req.action === 'recall') {
      const change = req.forget ? { forget: req.forget } : req.clear ? { clear: true as const }
        : req.enabled === undefined ? undefined : { enabled: req.enabled };
      const result = await store.recall(change);
      // Solo las lecturas contrastan las huellas de recursos, nunca se persiste un estado transitorio.
      const recheck = result.enabled && result.items.length && (req.enabled === true || req.forget);
      return { ...view, recall: recheck ? await store.recall() : result };
    }
    if (req.action === 'guide') {
      const session = h.team;
      if (!session) throw new StoreError('invalid', 'No hay una conversación activa.');
      try { await session.guide(req.chatId, req.runId, req.taskId, req.text); }
      catch (e) { throw new StoreError('invalid', e instanceof Error ? e.message : 'Indicación no disponible.'); }
      return { ...view, ...await session.view() };
    }
    if (req.action === 'context') return { ...view, contextText: await context(h, req) };
    if (req.action === 'records') {
      const { backlog, unsubscribe } = await requireRuns(h).subscribe(req.id, 1, () => undefined);
      unsubscribe();
      return { ...view, records: recordsOf(backlog) };
    }
    if (req.action === 'history') {
      if (h.team && !h.team.active) await h.team.view();
      const chats = await studio.listChats(store);
      const live = chats.find(c => c.id === h.team?.chat.id);
      if (live && h.team) live.status = h.team.chat.status;
      return { ...view, chats };
    }
    if (req.action === 'start' || req.action === 'selectChat') {
      if (this.changingChat.has(h)) throw new StoreError('invalid', 'Ya se está cambiando la conversación.');
      this.changingChat.add(h);
      try {
        if (req.action === 'selectChat') {
          if (h.team?.active) throw new StoreError('invalid', 'Espera a que termine el trabajo o detenlo antes de cambiar de conversación.');
          if (h.team) await h.team.view();
          const chat = await studio.selectChat(store, req.id);
          this.lastStatus.set(h, chatStatusOf(chat));
          delete h.team;
          delete h.nextContexts;
          return { ...view, chat };
        }
        await start(h, req);
      } finally { this.changingChat.delete(h); }
    } else if (req.action === 'save') {
      const chat = h.team?.chat ?? await studio.lastChat(store);
      if (!chat) throw new StoreError('invalid', 'No hay una conversación.');
      const rounds = chat.rounds.slice(chat.turnStart ?? 0);
      if (!rounds.some(r => r.runId)) throw new StoreError('invalid', 'No hay tareas ejecutadas en el último encargo.');
      if (rounds.some(r => r.tasks.some(t => t.temporary))) throw new StoreError('invalid', 'Crea un agente permanente antes de guardar un flujo con especialistas temporales.');
      const diagram = teamDiagram('flow-' + randomUUID(), req.name.trim(), rounds);
      await publishDiagram(req.global ? await studio.global() : store, diagram);
      return this.overview(true);
    } else if (req.action !== 'team') {
      if (!h.team) throw new StoreError('invalid', 'No hay una conversación activa.');
      if (req.action === 'reply' && req.chatId && req.chatId !== h.team.chat.id) throw new StoreError('invalid', 'La conversación ha cambiado.');
      try { h.team.control(req.action, req.action === 'reply' ? req.text : undefined, req.action === 'reply' ? req.questionId : undefined); }
      catch (e) { throw new StoreError('invalid', e instanceof Error ? e.message : 'Acción no disponible.'); }
    }
    return h.team ? { ...view, ...await h.team.view() } : { ...view, chat: await studio.lastChat(store) };
  }
}
