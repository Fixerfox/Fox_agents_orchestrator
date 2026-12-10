import { DEFAULT_UNANSWERED, type Id, type UnansweredPolicy } from '../../shared';
import { AgentError, type AgentQuestion, type QuestionKind, type ReviewQuestion } from '../adapter';
import type { DelegateSignature, DelegateView } from '../delegation';
import type { ObserverAdvice } from '../observer/types';
import type { RunEmitter } from './run-emitter';
import { MINUTE_MS, realTimers, type Timers } from './timers';

export interface PendingQuestion {
  questionId: string;
  nodeId: Id;
  nodePath: Id[];
  text: string;
  options?: string[];
  confirm?: { round: number };
  /** Pregunta de una revisión humana [R53.3]. */
  review?: ReviewQuestion;
  /** Las del Supervisor se pueden delegar [R106.1]. */
  kind?: QuestionKind;
  /** Cómo va «Que decida un agente» [R106.2]. */
  delegate?: DelegateView;
  /** Opinión del Observador, si la hay [R105.11]. */
  advice?: ObserverAdvice;
}

/** Una respuesta de la ejecución que se reanuda, con quién la dio [R106.13]. */
export type ReplayAnswer = { question: string; answer: string } & Partial<DelegateSignature>;

/** La firma de una respuesta, si no es de la persona. */
export const signatureOf = (a: Partial<DelegateSignature>): Partial<DelegateSignature> =>
  a.by ? { by: a.by, reason: a.reason ?? '', evidence: [...(a.evidence ?? [])], ...(a.accepted ? { accepted: a.accepted } : {}) } : {};

interface PendingEntry extends PendingQuestion {
  resolve(answer: string): void;
}

/** Recordatorio de una pregunta sin responder [R70.16]. */
export const REMINDER_MINUTES = 15;

/** Cómo se fija la política: `unanswered` o, en ejecuciones antiguas, `questionTimeoutMs` [R70.18]. */
export function unansweredPolicy(options: { unanswered?: UnansweredPolicy; questionTimeoutMs?: number }): UnansweredPolicy {
  if (options.unanswered) return options.unanswered;
  if (options.questionTimeoutMs !== undefined) return { afterMinutes: options.questionTimeoutMs / MINUTE_MS, action: 'fail' };
  return DEFAULT_UNANSWERED;
}

const minutesText = (m: number) => (m >= 1 ? `${Math.round(m)} min` : `${Math.round(m * 60)} s`);

/** Preguntas al usuario, permisos y confirmaciones, con sus respuestas [R56.13]; y lo que pasa si nadie responde [R70.14]. */
export class QuestionBroker {
  private seq = 0;
  private readonly pending = new Map<string, PendingEntry>();

  constructor(
    private readonly emitter: RunEmitter,
    private readonly signal: AbortSignal,
    private readonly policy: UnansweredPolicy = DEFAULT_UNANSWERED,
    private readonly timers: Timers = realTimers,
  ) {}

  ask(nodeId: Id, path: Id[], question: AgentQuestion): Promise<string> {
    const questionId = `q-${++this.seq}`;
    return new Promise<string>((resolve, reject) => {
      const handles: unknown[] = [];
      const cleanup = () => {
        for (const h of handles) this.timers.clear(h);
        this.signal.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        this.pending.delete(questionId);
        cleanup();
        reject(new Error('aborted'));
      };
      this.pending.set(questionId, {
        questionId,
        nodeId,
        nodePath: [...path],
        text: question.text,
        ...(question.options ? { options: [...question.options] } : {}),
        ...(question.confirm ? { confirm: { ...question.confirm } } : {}),
        ...(question.review ? { review: { ...question.review } } : {}),
        ...(question.kind ? { kind: question.kind } : {}),
        resolve: (answer) => {
          cleanup();
          resolve(answer);
        },
      });
      this.signal.addEventListener('abort', onAbort, { once: true });
      // Un recordatorio por pregunta [R70.16].
      handles.push(
        this.timers.set(() => {
          if (this.pending.has(questionId)) this.emitter.emit({ type: 'question.reminder', nodeId, questionId, text: question.text, minutes: REMINDER_MINUTES }, path);
        }, REMINDER_MINUTES * MINUTE_MS),
      );
      const { action, afterMinutes } = this.policy;
      if (action !== 'wait') {
        handles.push(
          this.timers.set(() => {
            if (!this.pending.has(questionId)) return;
            // La respuesta segura solo si la pregunta la tiene; si no, el paso falla [R70.14].
            if (action === 'fallback' && question.fallback !== undefined) {
              this.answer(questionId, question.fallback, 'auto');
              return;
            }
            this.pending.delete(questionId);
            cleanup();
            reject(new AgentError(`Tiempo de espera de la respuesta del usuario agotado: nadie respondió en ${minutesText(afterMinutes)}`, false));
          }, afterMinutes * MINUTE_MS),
        );
      }
      this.emitter.emit(
        {
          type: 'agent.question',
          nodeId,
          questionId,
          text: question.text,
          ...(question.options ? { options: question.options } : {}),
          ...(question.confirm ? { confirm: question.confirm } : {}),
          ...(question.kind ? { kind: question.kind } : {}),
          ...(question.review ? { review: question.review } : {}),
          ...(question.conflict ? { conflict: question.conflict } : {}),
        },
        path,
      );
    });
  }

  /**
   * Como `ask`, pero si la persona ya respondió esa misma pregunta en esa pasada de la ejecución que se reanuda, se
   * responde sola con lo mismo, marcada como reutilizada [R74.6]. `pool` se consume.
   */
  askReplaying(nodeId: Id, path: Id[], question: AgentQuestion, pool: ReplayAnswer[]): Promise<string> {
    const i = pool.findIndex((p) => p.question === question.text);
    if (i < 0) return this.ask(nodeId, path, question);
    const [past] = pool.splice(i, 1) as [ReplayAnswer];
    const questionId = `q-${++this.seq}`;
    this.emitter.emit({ type: 'agent.question', nodeId, questionId, text: question.text, ...(question.options ? { options: question.options } : {}), ...(question.kind ? { kind: question.kind } : {}) }, path);
    this.emitter.emit({ type: 'agent.answer', nodeId, questionId, text: past.answer, reused: true, ...signatureOf(past) }, path);
    return Promise.resolve(past.answer);
  }

  /** `auto`: respondida sola porque nadie respondió [R70.15]; con firma, la respondió el Delegado [R106.11]. */
  answer(questionId: string, text: string, how?: 'auto' | DelegateSignature): boolean {
    const entry = this.pending.get(questionId);
    if (!entry) return false;
    this.pending.delete(questionId);
    this.emitter.emit({ type: 'agent.answer', nodeId: entry.nodeId, questionId, text, ...(how === 'auto' ? { auto: true as const } : how ? signatureOf(how) : {}) }, entry.nodePath);
    entry.resolve(text);
    return true;
  }

  list(): PendingQuestion[] {
    return [...this.pending.values()].map(({ resolve: _resolve, ...q }) => q);
  }
}
