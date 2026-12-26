import { ChatKeys, followUpKind, inspectOutputs } from './chat-continuity';
import { anticipate, future } from './anticipated';
import { taskEvidence, exactAggregate, containsSecrets, recoveryFor, mcpKey, plannerInput, recordsOf, redactString, teamDiagram, teamPlan, type TeamRound, type TeamAgent, type TeamChat, type TeamLimits, type RunEvent, type TransformUsage } from '@orquestador/core';
import type { RunService } from './run-service';

function arithmeticChain(text: string) {
  if (text.length > 300) return;
  const expression = text.trim().replace(/^(?:calcula|¿?cuánto es)\s+/iu, '').replace(/\?$/, '');
  if (!/^-?\d{1,15}(?:\s*[+×x*/÷-]\s*\d{1,15}){2,11}$/iu.test(expression)) return;
  const parts = expression.match(/^-?\d+|[+×x*/÷-]|\d+/giu)!;
  let total = 0n;
  let term = BigInt(parts.shift()!);
  while (parts.length) {
    const op = parts.shift()!;
    const n = BigInt(parts.shift()!);
    if (op === '+' || op === '-') {
      total += term;
      term = op === '-' ? -n : n;
    } else if (op === '/' || op === '÷') {
      if (!n || term % n) return;
      term /= n;
    } else term *= n;
    if (![total,term].every(v => Number.isSafeInteger(Number(v)))) return;
  }
  if (Number.isSafeInteger(Number(total + term))) return expression + ' = ' + (total + term);
}

/** Gramática cerrada. La aritmética ambigua se deja al coordinador. */
export function exactArithmetic(text: string): string | undefined {
  const match = /^(?:(?:calcula|cuánto es|¿cuánto es)\s+)?(-?\d{1,15})\s*([+\-×*x/÷])\s*(-?\d{1,15})[?]?$/iu.exec(text.trim());
  if (!match) return exactAggregate(text)?.detail ?? arithmeticChain(text);
  const a = BigInt(match[1]!);
  const b = BigInt(match[3]!);
  const op = match[2]!.toLowerCase();
  if (['/', '÷'].includes(op) && (b === 0n || a % b !== 0n)) return;
  const result = op === '+' ? a + b : op === '-' ? a - b : ['/', '÷'].includes(op) ? a / b : a * b;
  if (Number.isSafeInteger(Number(result))) return a + ' ' + op + ' ' + b + ' = ' + result;
}

interface TeamPorts {
  runs: Pick<RunService, 'startTeam' | 'settled' | 'subscribe' | 'pause' | 'resume' | 'cancel' | 'pending' | 'answer'>;
  save(chat: TeamChat): Promise<void>;
  agents(): Promise<TeamAgent[]>;
  lookup?(goal: string): Promise<string | undefined>;
  context(query: string): Promise<string>;
  decide(input: string, signal: AbortSignal): Promise<{ proposal: unknown; requestSize?: { systemChars: number; promptChars: number; ms: number }; resumed?: boolean; tokens: number; usage?: TransformUsage }>;
}

function account(chat: TeamChat, role: keyof NonNullable<TeamChat['usage']>, usage: TransformUsage) {
  const { inputTokens, cachedTokens = 0, outputTokens } = usage;
  if (!inputTokens && !outputTokens) return;
  const totals = chat.usage ??= {};
  const row = totals[role] ??= { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  row.inputTokens += inputTokens;
  row.cachedTokens += cachedTokens;
  row.outputTokens += outputTokens;
  chat.tokens += inputTokens + outputTokens;
}

/** Al leer se proyecta sobre una copia. En el encargo solo se aplica una vez, al terminar la tanda. */
function summarize(round: TeamRound): NonNullable<TeamRound['state']> {
  const state: NonNullable<TeamRound['state']> = {
    tasks: round.tasks.map(t => t.id), decisions: [], blockers: [], evidence: [],
  };
  for (const r of round.records) {
    if (r.kind === 'artifact' || r.kind === 'validation') state.evidence.push(r.id);
    if (r.kind === 'issue' || r.status === 'failed') state.blockers.push([r.id, r.summary.slice(0, 120)]);
    if (r.kind === 'decision') state.decisions.push([r.id, r.summary.slice(0, 120)]);
    if (r.kind !== 'result') continue;
    for (const key of ['decisions', 'issues', 'questions']) {
      const values = r.declared?.[key];
      if (Array.isArray(values)) for (const value of values) {
        if (typeof value === 'string') (key === 'decisions' ? state.decisions : state.blockers).push([r.id, value.slice(0, 120)]);
      }
    }
  }
  state.evidence = state.evidence.slice(-8);
  state.decisions = state.decisions.slice(-4);
  state.blockers = state.blockers.slice(-4);
  return state;
}

function projectRound(chat: TeamChat, round: TeamRound, events: RunEvent[]) {
  round.records = recordsOf(events,round.tasks);
  for (const t of round.tasks) {
    t.evidence = taskEvidence(round.records.filter(r => r.taskId === t.id),t.reviewOf);
    if (events.some(e => e.type === 'agent.session' && e.nodeId === t.id && e.resumed)) t.resumed = true;
    const kind = followUpKind(chat,t);
    if (kind) t.followUpKind = kind;
  }
  const alerts = events.filter(e => e.type === 'supervisor.alert');
  if (alerts.length) {
    round.hadAlerts = true;
    if (alerts.every(e => !e.nodeId && e.rule === 'needs-person')) round.onlyHumanChecks = true;
    else delete round.onlyHumanChecks;
  }
  round.media = events.filter((e): e is Extract<RunEvent, { type: 'file.produced' | 'tool.media' }> => e.type === 'file.produced' || e.type === 'tool.media');
  const activity: NonNullable<TeamRound['activity']> = {};
  const helpers = new Set<string>();
  for (const e of events) {
    if (e.type === 'agent.request') {
      for (const note of round.guidance ?? []) {
        if (note.taskId === e.nodeId && e.guidanceIds?.includes(note.id) && !note.seq) {
          note.status = 'sent';
          note.seq = e.seq;
        }
      }
      if (e.kind) helpers.add(e.nodeId);
      else helpers.delete(e.nodeId);
    } else if (e.type === 'verify.result') helpers.delete(e.nodeId);
    if (e.type === 'observer.usage') account(chat, 'other', e);
    if (e.type === 'agent.usage') {
      const internal = e.source || helpers.has(e.nodeId) || !round.tasks.some(t => t.id === e.nodeId);
      account(chat, e.source === 'supervisor' ? 'supervisor' : internal ? 'other' : 'agents', e);
      if (internal) continue;
    }
    if (!('nodeId' in e) || !e.nodeId || !round.tasks.some(t => t.id === e.nodeId)) continue;
    const state = activity[e.nodeId] ??= { stage: 'waiting', tokens: 0, attempt: 0, recent: [] as string[] };
    const note = (text: string) => {
      state.recent.push(redactString(text.slice(0, 180)));
      if (state.recent.length > 4) state.recent.shift();
    };
    switch (e.type) {
      case 'agent.request': state.stage = e.kind === 'verify' ? 'checking' : 'working'; state.attempt = e.attempt; break;
      case 'agent.usage': state.tokens += e.inputTokens + e.outputTokens; break;
      case 'agent.question': state.stage = 'question'; break;
      case 'agent.answer': state.stage = 'working'; break;
      case 'file.produced': note('Archivo · ' + e.path); break;
      case 'tool.called': state.stage = 'tool'; note('Herramienta · ' + e.tool); break;
      case 'tool.result': state.stage = 'working'; note((e.ok ? 'Correcto · ' : 'Error · ') + e.tool); break;
      case 'check.result': note((e.ok ? 'Prueba superada · ' : 'Prueba fallida · ') + e.label); break;
      case 'supervisor.reviewing': state.stage = 'reviewing'; break;
      case 'node.finished': state.stage = e.status; break;
    }
  }
  for (const note of round.guidance ?? []) {
    if (note.status === 'pending' && (chat.status === 'cancelled' || events.some(e =>
      e.type === 'run.finished' || (e.type === 'node.finished' && e.nodeId === note.taskId)))) note.status = 'unsent';
  }
  round.activity = activity;
  const verified = events.find(e => e.type === 'supervisor.verified');
  if (verified) {
    round.verification = {
      seq: verified.seq, status: verified.met ? 'met' : 'unmet', detail: redactString(verified.detail),
      ...(verified.forPerson ? { forPerson: redactString(verified.forPerson) } : {}),
    };
  } else if (events.some(e => e.type === 'run.finished')) {
    const skipped = events.find(e => e.type === 'supervisor.alert' && !e.nodeId && e.rule === 'unchecked');
    round.verification = { ...(events.some(e => e.type === 'node.finished' && e.coordinated) ? { by: 'planner' as const } : {}),
      status: 'unverified', detail: skipped?.type === 'supervisor.alert' ? redactString(skipped.detail) : '' };
  }
}

/** Una conversación por proyecto. El proceso principal sigue trabajando al cambiar de pantalla. */
export class TeamSession {
  readonly chat: TeamChat;
  private readonly abort = new AbortController();
  private saving = Promise.resolve();
  private catalog = '';
  private queue: unknown[] = [];
  private readonly inspected = new Set<string>();
  private readonly keys = new ChatKeys();
  private contextSignature = '';
  private signature = '';
  private launching = false;
  private readonly messageStart: number;

  constructor(private readonly ports: TeamPorts, id: string, goal: string, limits: TeamLimits, contexts: [string, string][] = [], previous?: TeamChat) {
    if (previous && (previous.id !== id || !['completed','cancelled','blocked'].includes(previous.status))) throw new Error('La conversación ha cambiado o sigue activa.');
    const messages = structuredClone(previous?.messages ?? []);
    const rounds = structuredClone(previous?.rounds ?? []);
    // Un cierre inesperado conserva el historial sin arrastrar trabajo pendiente al nuevo encargo.
    for (const r of rounds) if (['approval','running','paused'].includes(r.status)) r.status = 'interrupted';
    this.messageStart = messages.length;
    const text = redactString(goal);
    messages.push({ by: 'user', text });
    this.chat = { schemaVersion: 1, id, contexts, goal: text, limits, messages, rounds, turnStart: rounds.length, status: 'planning', tokens: 0 };
    if (previous && previous.status !== 'completed') {
      const start = previous.turnStart ?? 0;
      let verified = -1;
      for (let i = start; i < rounds.length; i++) {
        const round = rounds[i]!;
        if (round.status === 'succeeded' && round.verification?.status === 'met' &&
            !round.verification.forPerson && round.tasks.length > 0 &&
            round.tasks.every(t => round.records.some(e => e.taskId === t.id && e.kind === 'result' && e.status === 'succeeded'))) {
          verified = i;
        } else round.excludedFromReuse = true;
      }
      const pending = rounds.slice(Math.max(start, verified + 1));
      this.chat.checkpoint = {
        goal: previous.goal, verifiedRound: verified < 0 ? null : verified,
        tasks: rounds[verified]?.tasks.map(t => t.id) ?? [],
        pending: pending.flatMap(r => r.tasks.map(t => t.id)),
        inspectBeforeRetry: pending.flatMap(r => r.records.filter(e => e.kind === 'artifact' || e.kind === 'action')
          .map((e): [string, string, string] => [e.taskId, e.id, e.summary.slice(0, 120)])).slice(-8),
      };
    }
    const history = structuredClone(previous?.usageHistory ?? []);
    if (previous?.usage) history.push({ through: this.messageStart - 1, tokens: previous.tokens, usage: structuredClone(previous.usage) });
    if (history.length) this.chat.usageHistory = history;
  }

  get active() { return !['blocked','cancelled','completed'].includes(this.chat.status); }
  get run() { return this.chat.rounds.length > (this.chat.turnStart ?? 0) ? this.chat.rounds.at(-1)?.runId : undefined; }

  async changeContexts(contexts: [string, string][]) {
    if (!['approval','question'].includes(this.chat.status)) throw new Error('Espera a una pregunta o aprobación.');
    this.chat.contexts = contexts;
    await this.persist();
  }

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

  private async plan(repair?: string, lookup?: { signature: string; data: unknown; earlier?: unknown }): Promise<void> {
    const chat = this.chat;
    chat.status = 'planning';
    await this.persist();
    if (chat.messages.length - this.messageStart >= 50 || (chat.limits.tokens !== undefined && chat.tokens >= chat.limits.tokens)) throw new Error('Límite de mensajes o tokens del encargo alcanzado.');
    const fresh = !this.messageStart && chat.messages.length === 1;
    const local = fresh ? exactArithmetic(chat.goal) ??
      (!chat.contexts?.length && !chat.rounds.length ? await this.ports.lookup?.(chat.goal) : undefined) : undefined;
    this.abort.signal.throwIfAborted();
    if (local && chat.messages.length === 1) {
      chat.messages.push({ by: 'planner', text: local });
      chat.status = 'completed';
      return this.persist();
    }
    const agents = (await this.ports.agents()).filter(a => chat.limits.allowed.includes(a.id));
    const updates = chat.messages.slice(this.messageStart + 1).filter(m => m.by === 'user').map(m => m.text);
    const query = updates.length ? updates.join('\n').slice(-2500) + '\n' + chat.goal : chat.goal;
    const context = [await this.ports.context(query), new Map(chat.contexts).get('*')].filter(Boolean).join('\n\n');
    this.catalog = JSON.stringify(agents);
    this.abort.signal.throwIfAborted();
    const revision = chat.messages.length;
    const signature = JSON.stringify([this.catalog, context, chat.contexts, updates, chat.limits]);
    this.contextSignature = signature;
    const planned = !lookup && !repair && signature === this.signature && this.queue.length
      ? anticipate(this.queue.shift(), chat, agents) : undefined;
    if (planned) return this.applyPlan(planned, true);
    this.queue = [];
    const input = plannerInput(chat, agents, context);
    const inspection = lookup?.signature === signature ? lookup.data : undefined;
    const response = await this.ports.decide(repair || inspection ? JSON.stringify({ ...JSON.parse(input), repair, inspection, ...(inspection && lookup?.earlier ? { earlierInspection: lookup.earlier } : {}) }) : input, this.abort.signal);
    this.abort.signal.throwIfAborted();
    const stats = chat.coordination ??= { decisions: 0, resumed: 0 };
    stats.decisions++;
    if (response.resumed) stats.resumed++;
    if (response.usage) {
      account(chat, 'planner', response.usage);
      if (response.requestSize) {
        const { inputTokens, cachedTokens = 0, outputTokens } = response.usage;
        const { systemChars, promptChars, ms } = response.requestSize;
        (stats.turns ??= []).push({ inputTokens, cachedTokens, outputTokens, systemChars, promptChars, ms, resumed: !!response.resumed });
      }
    } else chat.tokens += response.tokens;
    // Se contabiliza la consulta, pero una indicación posterior invalida incluso una respuesta final.
    if (revision !== chat.messages.length) return this.plan();
    const proposal = response.proposal as Record<string,unknown> | undefined;
    if (proposal?.['action'] === 'inspect') {
      const data = inspectOutputs(chat,input,proposal,this.inspected);
      return this.plan(repair,{ signature,data, earlier: inspection });
    }
    let plan: ReturnType<typeof teamPlan>;
    try {
      plan = teamPlan(response.proposal, chat, agents);
    } catch (error) {
      // Un cierre prematuro no acredita una ejecución. Devolver el control al planificador una sola vez.
      if (proposal?.['action'] === 'finish' && chat.rounds.length === (chat.turnStart ?? 0) &&
          error instanceof Error && error.message === 'Falta una tanda completada.') {
        if (!repair) return this.plan('No hay tareas ejecutadas. Responde con action answer y el resultado completo si basta con los datos aportados, work para ejecutar o ask si faltan datos. Nunca finish.');
        return this.applyPlan({ action:'ask', message:'El plan no llegó a ejecutar tareas. ¿Quieres una respuesta con los datos disponibles o encargar trabajo al equipo?', tasks:[], approval:false }, false);
      }
      if (!repair && error instanceof Error && /^(La entrega de t\d+ excede el presupuesto|La recuperación amplía una entrega restringida|Tarea duplicada en la misma tanda|Ya se (?:verificó|entregó) t\d+\.)/.test(error.message)) {
        return this.plan(error.message + ' Corrige la propuesta sin repetir tareas ni ampliar campos. Para retryOf hereda inputs.');
      }
      throw error;
    }
    if (!repair && plan.action === 'work') {
      this.queue = future(response.proposal, chat.limits.rounds - (chat.rounds.length - (chat.turnStart ?? 0)) - 1);
      this.signature = signature;
    }
    return this.applyPlan(plan, false);
  }

  private async applyPlan(plan: ReturnType<typeof teamPlan>, anticipated: boolean) {
    const chat = this.chat;
    if (plan.action === 'finish' && 'reviewNote' in plan && plan.reviewNote)
      chat.messages.push({ by:'planner', text:'Contraste de resultados · ' + plan.reviewNote });
    chat.messages.push({ by: 'planner', text: plan.message, ...(plan.action === 'work' ? { round: chat.rounds.length } : {}) });
    if (plan.action === 'work') {
      chat.rounds.push({ ...(anticipated ? { anticipated: true } : {}), status: 'approval', tasks: plan.tasks, records: [] });
      chat.status = 'approval';
      if (!plan.approval) return this.execute();
    } else {
      if (plan.action === 'finish') {
        for (const round of chat.rounds.slice(chat.turnStart ?? 0)) {
          if (round.verification?.by === 'planner' && round.verification.status === 'unverified' &&
              round.status === 'succeeded' && !round.excludedFromReuse) {
            round.verification = { by: 'planner', status: 'met', detail: 'Aceptada por el coordinador al cerrar el encargo.' };
          }
        }
      }
      chat.status = plan.action === 'ask' ? 'question' : 'completed';
    }
    await this.persist();
  }

  private withdraw() {
    this.chat.rounds.pop();
    const proposal = this.chat.messages.find(m => m.round === this.chat.rounds.length);
    if (proposal) delete proposal.round;
  }

  private async execute() {
    const { chat, ports } = this;
    const round = chat.rounds.at(-1)!;
    const revision = chat.messages.length;
    this.launching = true;
    chat.status = 'running';
    round.status = 'running';
    try {
      await this.persist();
      const remaining = chat.limits.tokens === undefined ? undefined : chat.limits.tokens - chat.tokens;
      if (remaining !== undefined && remaining <= 0) throw new Error('Presupuesto agotado.');
      const current = (await ports.agents()).filter(a => chat.limits.allowed.includes(a.id));
      this.abort.signal.throwIfAborted();
      if (revision !== chat.messages.length) {
        this.withdraw();
        return this.plan();
      }
      if (this.catalog !== JSON.stringify(current)) throw new Error('El equipo o sus permisos han cambiado. Revisa el plan.');
      const diagram = teamDiagram(chat.id + '-' + chat.rounds.length, 'Equipo · tanda ' + chat.rounds.length, chat.rounds, round);
      const updates = chat.messages.slice(this.messageStart + 1).filter(m => m.by === 'user').map(m => m.text).join('\n');
      const context = [chat.goal, updates.slice(-(18000 - chat.goal.length))].filter(Boolean).join('\n');
      const order = [
        'Entrega parcial. Evalúa solo las tareas de esta tanda. El coordinador comprobará el objetivo global.',
        'Evalúa cada entrega según la instrucción particular de su paso, sin exigir el trabajo de otras tandas.',
        'Contexto general del usuario para orientar el trabajo:', context,
      ].join('\n');
      const pair = round.tasks.length === 2 && round.tasks.every(t => t.profile?.permission === 'readonly' &&
        !t.temporary && !t.reviewOf && !t.retryOf && !t.requiredMcp && !t.parent && !t.dependsOn.length &&
        !t.profile.mcp?.length && !t.profile.servers?.length && t.difficulty !== 'complex');
      const runId = await ports.runs.startTeam(diagram, order, remaining, this.abort.signal, chat.contexts, round.tasks.filter(t => t.temporary), taskId => {
        (round.closedTasks ??= []).push(taskId);
        return (round.guidance ?? []).filter(n => n.taskId === taskId && n.status === 'pending');
      }, (round.tasks.length === 1 || pair) && !updates ? { task: round.tasks[0]!, goal: chat.goal,
        ...(pair ? { parallelTasks: round.tasks } : {}), ...(round.anticipated ? { contracted: true } : {}) } : undefined, round.tasks, chat.limits.parallel,
        this.keys.allocate(chat,round.tasks,JSON.stringify([this.contextSignature,chat.contexts,updates])));
      round.runId = runId;
      this.launching = false;
      if (this.abort.signal.aborted) { ports.runs.cancel(runId); return; }
      await this.persist();
      await ports.runs.settled(runId);
      const events = await this.events(runId);
      // El mismo hilo puede haber recibido otro encargo desde la cancelación.
      if (this.abort.signal.aborted) return;
      projectRound(chat, round, events);
      const end = events.find(e => e.type === 'run.finished');
      round.status = end?.status ?? 'interrupted';
      if (end?.reason) round.reason = redactString(end.reason);
      if (round.status === 'failed') {
        const errors = events.filter((e): e is Extract<RunEvent, { type: 'error' }> => e.type === 'error');
        const diagnostic = errors.at(-1)?.message;
        if (diagnostic) round.reason = redactString(diagnostic).slice(0, 500);
        const rejected = round.tasks.flatMap(t => t.profile?.model && errors.some(e => e.nodeId === t.id &&
          /model.{0,100}(not supported|unsupported|not available|not found|does not exist|not allowed)|do not have access to (?:the )?model|model_not_found/i.test(e.message))
          ? [t.profile.model] : []);
        if (rejected.length) round.unavailableModels = [...new Set(rejected)];
      }
      for (const task of round.tasks) {
        if (!task.requiredMcp || round.status !== 'succeeded') continue;
        const prefix = 'mcp__' + mcpKey({ id: task.requiredMcp }) + '__';
        const invoked = events.some(e => e.type === 'tool.result' && e.nodeId === task.id && e.tool.startsWith(prefix) && e.ok);
        if (!invoked) {
          round.status = 'failed';
          round.reason = 'No se confirmó una llamada correcta al MCP ' + task.requiredMcp + '. Comprueba la conexión y los permisos del agente.';
          round.verification = { status: 'unmet', detail: round.reason };
        }
      }
      // plan() y block() guardan el estado antes de continuar.
      round.state = summarize(round);
      if (round.status !== 'succeeded' || round.verification?.status === 'unmet') {
        if (recoveryFor(chat)) return this.plan();
        const reason = round.verification?.detail || round.reason || 'Consulta la ejecución antes de continuar.';
        throw new Error('La tanda no terminó correctamente. ' + reason);
      }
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
    projectRound(chat, round, events);
    return { chat, pending: events.some(e => e.type === 'run.finished') ? [] : this.ports.runs.pending(round.runId) };
  }

  async guide(chatId: string, runId: string, taskId: string, text: string) {
    const { chat } = this;
    const round = chat.rounds.at(-1);
    const value = text.trim();
    if (!value || value.length > 1500 || containsSecrets(value)) throw new Error('Indicación vacía, demasiado larga o con posibles secretos.');
    const current = await this.view();
    const stage = current.chat.rounds.at(-1)?.activity?.[taskId]?.stage;
    if (chat.id !== chatId || !round || round.runId !== runId || round !== chat.rounds.at(-1) ||
        !['running','paused'].includes(chat.status) || !round.tasks.some(t => t.id === taskId) ||
        !stage || !['working','tool'].includes(stage) || round.closedTasks?.includes(taskId)) {
      throw new Error('La tarea ya no acepta indicaciones. Revisa su estado.');
    }
    const notes = round.guidance ??= [];
    if (notes.filter(n => n.taskId === taskId).length >= 3) throw new Error('Ya hay tres indicaciones para este paso.');
    notes.push({ taskId, text: value, id: 'g' + (notes.length + 1), status: 'pending' });
    await this.persist();
  }

  control(action: string, text?: string, questionId?: string) {
    const { chat, ports } = this;
    if (!this.active) throw new Error('La conversación ha terminado.');
    if (action === 'cancel') {
      this.abort.abort();
      const running = chat.status === 'running' || chat.status === 'paused';
      if (running || chat.status === 'approval') chat.rounds.at(-1)!.status = 'cancelled';
      chat.status = 'cancelled';
      if (running && this.run) {
        const runId = this.run;
        ports.runs.cancel(runId);
        // No esperar al proveedor. Conservar los eventos publicados hasta la cancelación antes de retomar el hilo.
        this.saving = this.saving.catch(() => undefined).then(async () => {
          const events = await this.events(runId).catch(() => []);
          const round = chat.rounds.at(-1)!;
          if (events.length) projectRound(chat, round, events);
          else for (const note of round.guidance ?? []) if (note.status === 'pending') note.status = 'unsent';
          await ports.save(structuredClone(chat));
        });
        void this.saving.catch(() => undefined);
        return;
      }
    } else if (action === 'approve' && chat.status === 'approval') {
      void this.execute().catch(e => this.block(e));
      return;
    } else if (action === 'reply' && !questionId && text?.trim()) {
      if (chat.messages.length - this.messageStart >= 49) throw new Error('Límite de mensajes del encargo alcanzado.');
      if (chat.status === 'approval') this.withdraw();
      chat.messages.push({ by: 'user', text: redactString(text) });
      if (chat.status === 'approval' || chat.status === 'question') {
        this.start();
        return;
      }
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
