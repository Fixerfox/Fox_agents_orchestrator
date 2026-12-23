import { plannerInput, recordsOf, redactString, teamDiagram, teamPlan, type TeamAgent, type TeamChat, type TeamLimits, type RunEvent } from '@orquestador/core';
import type { RunService } from './run-service';

interface TeamPorts {
  runs: Pick<RunService, 'startTeam' | 'settled' | 'subscribe' | 'pause' | 'resume' | 'cancel' | 'pending' | 'answer'>;
  save(chat: TeamChat): Promise<void>;
  agents(): Promise<TeamAgent[]>;
  context(): Promise<string>;
  decide(input: string, signal: AbortSignal): Promise<{ proposal: unknown; tokens: number }>;
}

const cost = (events: RunEvent[]) => events.reduce((n, e) => n + (e.type === 'agent.usage' || e.type === 'observer.usage' ? e.inputTokens + e.outputTokens : 0), 0);

/** Una conversación por proyecto. El proceso principal sigue trabajando al cambiar de pantalla. */
export class TeamSession {
  readonly chat: TeamChat;
  private readonly abort = new AbortController();
  private saving = Promise.resolve();
  private catalog = '';
  private launching = false;

  constructor(private readonly ports: TeamPorts, id: string, goal: string, limits: TeamLimits) {
    this.chat = { schemaVersion: 1, id, goal: redactString(goal), limits, messages: [{ by: 'user', text: redactString(goal) }], rounds: [], status: 'planning', tokens: 0 };
  }

  get active() { return !['blocked','cancelled','completed'].includes(this.chat.status); }
  get run() { return this.chat.rounds.at(-1)?.runId; }

  private persist() {
    const copy = structuredClone(this.chat);
    this.saving = this.saving.catch(() => undefined).then(() => this.ports.save(copy));
    return this.saving;
  }

  private block(e: unknown) {
    if (this.abort.signal.aborted) return;
    this.chat.status = 'blocked';
    this.chat.messages.push({ by: 'planner', text: redactString(e instanceof Error ? e.message : 'Error del equipo.') });
    void this.persist().catch(() => undefined);
  }

  start() { void this.plan().catch(e => this.block(e)); }

  private async plan() {
    const chat = this.chat;
    chat.status = 'planning';
    await this.persist();
    if (chat.messages.length >= 50 || chat.tokens >= chat.limits.tokens) throw new Error('Límite de conversación o tokens alcanzado.');
    const agents = (await this.ports.agents()).filter(a => chat.limits.allowed.includes(a.id));
    if (!agents.length) throw new Error('Selecciona al menos un agente disponible.');
    const context = await this.ports.context();
    this.catalog = JSON.stringify(agents);
    this.abort.signal.throwIfAborted();
    const response = await this.ports.decide(plannerInput(chat, agents, context), this.abort.signal);
    this.abort.signal.throwIfAborted();
    chat.tokens += response.tokens;
    const plan = teamPlan(response.proposal, chat, agents);
    chat.messages.push({ by: 'planner', text: plan.message });
    if (plan.action === 'work') {
      chat.rounds.push({ status: 'approval', tasks: plan.tasks, records: [] });
      chat.status = 'approval';
      if (!plan.approval) return this.execute();
    } else chat.status = plan.action === 'ask' ? 'question' : 'completed';
    await this.persist();
  }

  private async execute() {
    const { chat, ports } = this;
    const round = chat.rounds.at(-1)!;
    this.launching = true;
    chat.status = 'running';
    round.status = 'running';
    try {
      await this.persist();
      const remaining = chat.limits.tokens - chat.tokens;
      if (remaining <= 0) throw new Error('Presupuesto agotado.');
      const current = (await ports.agents()).filter(a => chat.limits.allowed.includes(a.id));
      if (this.catalog !== JSON.stringify(current)) throw new Error('El equipo o sus permisos han cambiado. Revisa el plan.');
      const diagram = teamDiagram(chat.id + '-' + chat.rounds.length, 'Equipo · tanda ' + chat.rounds.length, chat.rounds, round);
      const order = [chat.goal, ...chat.messages.slice(1).filter(m => m.by === 'user').map(m => m.text)].join('\n').slice(0, 18000);
      const runId = await ports.runs.startTeam(diagram, order, remaining, this.abort.signal);
      round.runId = runId;
      this.launching = false;
      if (this.abort.signal.aborted) { ports.runs.cancel(runId); return; }
      await this.persist();
      await ports.runs.settled(runId);
      const events = await this.events(runId);
      round.records = recordsOf(events);
      chat.tokens += cost(events);
      const end = events.find(e => e.type === 'run.finished');
      round.status = end?.status ?? 'interrupted';
      if (this.abort.signal.aborted) return await this.persist();
      if (round.status !== 'succeeded') throw new Error('La tanda no terminó correctamente. Consulta la ejecución antes de continuar.');
      await this.plan();
    } finally { this.launching = false; }
  }

  private async events(runId: string) {
    const { backlog, unsubscribe } = await this.ports.runs.subscribe(runId, 1, () => undefined);
    unsubscribe();
    return backlog;
  }

  async view() {
    if (!this.active) await this.saving;
    const chat = structuredClone(this.chat);
    const round = chat.rounds.at(-1);
    if (!round?.runId || !['running','paused'].includes(chat.status)) return { chat, pending: [] };
    const events = await this.events(round.runId);
    round.records = recordsOf(events);
    chat.tokens += cost(events);
    return { chat, pending: events.some(e => e.type === 'run.finished') ? [] : this.ports.runs.pending(round.runId) };
  }

  control(action: string, text?: string, questionId?: string) {
    const { chat, ports } = this;
    if (!this.active) throw new Error('La conversación ha terminado.');
    if (action === 'cancel') {
      this.abort.abort();
      const running = chat.status === 'running' || chat.status === 'paused';
      chat.status = 'cancelled';
      if (running && this.run) ports.runs.cancel(this.run);
    } else if (action === 'approve' && chat.status === 'approval') {
      void this.execute().catch(e => this.block(e));
      return;
    } else if (action === 'reply' && text?.trim() && (chat.status === 'question' || chat.status === 'approval')) {
      if (chat.status === 'approval') chat.rounds.pop();
      chat.messages.push({ by: 'user', text: redactString(text) });
      this.start();
      return;
    } else if (this.run && !this.launching && ['running','paused'].includes(chat.status)) {
      if (action === 'reply' && questionId && text) {
        if (!ports.runs.answer(this.run, questionId, text)) throw new Error('La pregunta ha caducado.');
      } else if (action === 'pause' && chat.status === 'running') {
        ports.runs.pause(this.run);
        chat.status = 'paused';
      } else if (action === 'resume' && chat.status === 'paused') {
        ports.runs.resume(this.run);
        chat.status = 'running';
      } else throw new Error('Acción no disponible.');
    } else throw new Error('Acción no disponible.');
    void this.persist().catch(e => this.block(e));
  }
}
