import type { Diagram, DiagramNode } from '../../diagrams';
import type { Id, Payload } from '../../shared';
import { usageFields, type AgentProfile, type Decider } from '../adapter';
import { DELEGATE_MAX, DELEGATE_MS, type DelegateOutcome, type DelegateRequest, type DelegateVerdict } from '../delegation';
import type { RunEvent } from '../events';
import { renderMemory } from '../memory/memory-render';
import { memoryFromEvents } from '../memory/run-memory';
import { pathKey } from '../replay';
import { diagramText } from '../text/delegate-diagram';
import { UNFINISHED_CONTINUE, UNFINISHED_OPTIONS } from '../text/unfinished';
import type { BudgetTracker } from './budget-tracker';
import { templateKey } from './prevalidate';
import type { QuestionBroker } from './question-broker';
import type { RunEmitter } from './run-emitter';
import type { Timers } from './timers';

/** Memoria de la ejecución que lee: la de todos los pasos, con más sitio que la de un agente [R106.4]. */
const MEMORY_TOKENS = 8000;

/** Lo que el paso deja preparado al preguntar, por si la persona delega la respuesta. */
export interface DelegateContext {
  missing: string;
  input: Payload;
  output: Payload;
  task?: string;
  purpose?: string;
  projectMemory?: string;
  dir?: string;
}

export interface DelegateDeps {
  emitter: RunEmitter;
  questions: QuestionBroker;
  decider: Decider;
  budget: BudgetTracker;
  signal: AbortSignal;
  timers: Timers;
  root: Diagram;
  order: string;
  correction?: string;
  templates: ReadonlyMap<string, Diagram>;
  labelOf(nodeId: Id, path: readonly Id[]): string;
  agentProfile?(node: DiagramNode): Promise<AgentProfile | undefined>;
}

/**
 * «Que decida un agente» [R106.1]: la persona pulsa y un agente de solo lectura responde a esa pregunta del Supervisor,
 * o la devuelve con su opinión. Nunca responde nada por defecto [R106.14].
 */
export class Delegate {
  private readonly contexts = new Map<string, DelegateContext>();
  private readonly running = new Map<string, { stop(outcome?: DelegateOutcome): void }>();

  constructor(private readonly d: DelegateDeps) {}

  /** Si la persona responde antes, el agente para: gana la primera respuesta [R106.2]. */
  observe(e: RunEvent): void {
    if (e.type === 'agent.answer') this.running.get(e.questionId)?.stop();
  }

  prepare(nodeId: Id, path: readonly Id[], context: DelegateContext): void {
    this.contexts.set(pathKey(path, nodeId), context);
  }

  /** `false`: ya está en ello, la pregunta no es del Supervisor, se agotaron sus dos veces o el motor no sabe. */
  start(questionId: string): boolean {
    const q = this.d.questions.list().find((p) => p.questionId === questionId);
    if (!q || q.kind !== 'unfinished' || this.running.has(questionId) || !this.d.decider.resolve || this.d.signal.aborted) return false;
    const key = pathKey(q.nodePath, q.nodeId);
    const context = this.contexts.get(key);
    if (!context || this.resolved(key) >= DELEGATE_MAX) return false;
    void this.run(q, context);
    return true;
  }

  cancel(questionId: string): boolean {
    const r = this.running.get(questionId);
    r?.stop('cancelled');
    return r !== undefined;
  }

  private resolved(key: string): number {
    return this.d.emitter.history().filter((e) => e.type === 'agent.answer' && e.by === 'delegate' && pathKey(e.nodePath, e.nodeId) === key).length;
  }

  private async run(q: { questionId: string; nodeId: Id; nodePath: Id[]; text: string }, context: DelegateContext): Promise<void> {
    const { emitter, questions, decider, signal, timers } = this.d;
    const own = new AbortController();
    let stopped: DelegateOutcome | undefined;
    let wake: () => void = () => undefined;
    const gone = new Promise<undefined>((resolve) => (wake = () => resolve(undefined)));
    const stop = (outcome?: DelegateOutcome) => {
      stopped ??= outcome;
      own.abort();
      wake();
    };
    const onAbort = () => stop();
    signal.addEventListener('abort', onAbort, { once: true });
    this.running.set(q.questionId, { stop });
    const timer = timers.set(() => stop('timeout'), DELEGATE_MS);
    emitter.emit({ type: 'delegate.started', nodeId: q.nodeId, questionId: q.questionId }, q.nodePath);
    let verdict: DelegateVerdict | undefined;
    let failure = '';
    try {
      const ask = this.request(q, context).then((r) => (own.signal.aborted ? undefined : decider.resolve!(r, own.signal)));
      // Una consulta cancelada puede fallar después: ya no le importa a nadie.
      ask.catch(() => undefined);
      verdict = await Promise.race([ask, gone]);
    } catch (err) {
      failure = (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300);
    } finally {
      timers.clear(timer);
      signal.removeEventListener('abort', onAbort);
      this.running.delete(q.questionId);
    }
    if (verdict?.usage) {
      // Cuenta en el uso sin cortar la ejecución, como el Supervisor [R106.15].
      this.d.budget.track(verdict.usage.inputTokens, verdict.usage.outputTokens, verdict.usage.costUsd);
      emitter.emit({ type: 'agent.usage', nodeId: q.nodeId, ...usageFields(verdict.usage), source: 'supervisor' }, q.nodePath);
    }
    if (signal.aborted || !questions.list().some((p) => p.questionId === q.questionId)) return;
    const back = (outcome: DelegateOutcome, reason: string, evidence: string[] = []) =>
      void emitter.emit({ type: 'delegate.returned', nodeId: q.nodeId, questionId: q.questionId, outcome, reason, ...(evidence.length > 0 ? { evidence } : {}) }, q.nodePath);
    if (stopped) return back(stopped, '');
    if (!verdict) return back('failed', failure);
    const evidence = verdict.evidence.map((x) => x.trim()).filter(Boolean).slice(0, 8);
    if (verdict.decision === 'person') return back('person', verdict.reason, evidence);
    // Sin pruebas no decide: la opinión vuelve a la persona [R106.8].
    if (evidence.length === 0) return back('person', `No encontró pruebas suficientes para decidir. ${verdict.reason}`.trim());
    const text = verdict.decision === 'continue' ? UNFINISHED_CONTINUE : (verdict.instructions ?? '').trim();
    // Unas instrucciones vacías, o iguales a una opción («Parar la ejecución»), no son instrucciones [R106.7].
    if (verdict.decision === 'retry' && (text === '' || UNFINISHED_OPTIONS.some((o) => o.toLowerCase() === text.toLowerCase()))) return back('failed', 'quería repetir el paso, pero no dijo qué corregir.');
    questions.answer(q.questionId, text, { by: 'delegate', reason: verdict.reason, evidence, ...(verdict.decision === 'continue' && verdict.accepted?.trim() ? { accepted: verdict.accepted.trim() } : {}) });
  }

  private async request(q: { questionId: string; nodeId: Id; nodePath: Id[]; text: string }, c: DelegateContext): Promise<DelegateRequest> {
    const { emitter, root, templates, labelOf } = this.d;
    const history = emitter.history();
    const key = pathKey(q.nodePath, q.nodeId);
    const alert = [...history].reverse().find((e) => e.type === 'supervisor.alert' && e.rule === 'ai-review' && e.nodeId !== undefined && pathKey(e.nodePath, e.nodeId) === key);
    const advice = [...history].reverse().find((e): e is Extract<RunEvent, { type: 'observer.advice' }> => e.type === 'observer.advice' && e.questionId === q.questionId);
    const status = new Map<string, string>();
    for (const e of history) {
      if (e.type === 'node.started') status.set(pathKey(e.nodePath, e.nodeId), 'en marcha');
      if (e.type === 'node.reused') status.set(pathKey(e.nodePath, e.nodeId), 'terminado');
      if (e.type === 'node.finished') status.set(pathKey(e.nodePath, e.nodeId), e.status === 'succeeded' ? 'terminado' : e.status === 'skipped' ? 'saltado' : e.status === 'failed' ? 'falló' : 'cancelado');
    }
    const memory = renderMemory(memoryFromEvents(history), { labelOf, tokens: MEMORY_TOKENS }).text;
    const diagram = await diagramText({
      root,
      path: q.nodePath,
      nodeId: q.nodeId,
      status,
      template: (n) => (n.subdiagram ? templates.get(templateKey(n.subdiagram.templateId, n.subdiagram.version)) : undefined),
      agent: async (n) => this.d.agentProfile?.(n).catch(() => undefined),
    });
    return {
      question: q.text,
      missing: c.missing,
      evidence: alert?.type === 'supervisor.alert' ? [...(alert.evidence ?? [])] : [],
      order: this.d.order,
      ...(this.d.correction ? { correction: this.d.correction } : {}),
      diagram,
      step: labelOf(q.nodeId, q.nodePath),
      ...(c.purpose ? { purpose: c.purpose } : {}),
      ...(c.task ? { task: c.task } : {}),
      input: c.input,
      output: c.output,
      ...(memory ? { memory } : {}),
      ...(c.projectMemory ? { projectMemory: c.projectMemory } : {}),
      ...(advice ? { opinion: `«${advice.option}»: ${advice.reason}` } : {}),
      ...(c.dir ? { dir: c.dir } : {}),
    };
  }
}
