import { actionsOf, pushAction, type StepTrail } from './supervisor-trail';
import { ParallelProof, PartialProof, type PartialReview } from './adaptive';
import { clipMiddle, redactString, stops, type AiReviewMode, type CheckResult, type Id, type Payload, type Severity, type StopAt } from '../../shared';
import type { EvidenceSource } from '../checks-port';
import { usageFields, type ConfirmVerdict, type Decider, type ReviewEvidence, type RunVerification, type SupervisorReview, type SupervisorVerdict } from '../adapter';
import { alertEvidence, claimsOf, confirmedVerdict, noteText, outOfScopeLevel, questionText } from './supervisor-confirm';
import { pathKey } from '../replay';
import type { EventBody, RunEvent } from '../events';
import type { RunOptions } from '../run-types';
import type { BudgetTracker } from './budget-tracker';
import type { RunEmitter } from './run-emitter';
import { REQUIREMENTS_UNMET } from '../text/unfinished';
import { BURN_RATE_USD_PER_MIN, applyRules, newRuleState } from './supervisor-rules';

/** Tiempo que se espera a las revisiones pendientes al terminar [R60.13]. */
const SETTLE_MS = 10_000;
/** Lo que espera un paso a su revisión antes de seguir sin ella [R62.8]. */
const CHECK_MS = 60_000;
const RESULT_CHARS = 3000;
/** Lo que espera la pasada de confirmación, que lee archivos [R110.4]. */
const CONFIRM_MS = 120_000;
/** Notas de pasos anteriores que ve la revisión [R110.11]. */
const PREVIOUS_NOTES = 12;
const PREVIOUS_CHARS = 400;
const ACTION_CHARS = 160;

/** Tope del diff que ve la revisión [R75.7][R107.10]. */
export const EVIDENCE_DIFF_CHARS = 24_000;
/** Veces que se pide la revisión de un paso si falla [R107.13]. */
const CHECK_TRIES = 2;
const TIMED_OUT = 'tiempo agotado';

/** Cómo se revisa este paso: el modo, si es final y si tiene comprobaciones [R75.11]. */
export interface CheckMode {
  mode?: AiReviewMode;
  final?: boolean;
  hasChecks?: boolean;
  /** Es un Coordinador [R107.12]. */
  coordinator?: boolean;
  /** Espacio de la rama en la que trabajó: allí está lo que cambió [R107.19]. */
  dir?: string;
  /** Archivos declarados para el paso (R60.16) o del entregable: van primero en el diff [R75.7]. */
  priority?: readonly string[];
}



export interface SupervisorDeps {
  partialReview?: PartialReview;
  sanitize(text: string): string;
  emitter: RunEmitter;
  decider: Decider;
  budget: BudgetTracker;
  limits: RunOptions['budget'];
  signal: AbortSignal;
  /** ¿Se revisa con IA? Se pregunta en cada paso. */
  review(): boolean;
  /** Modelo con el que revisa [R60.28]. */
  model?(): string;
  /** Etiqueta de un paso; `path` distingue los de bucles y subdiagramas [R63.6]. */
  labelOf(nodeId: Id, path?: readonly Id[]): string;
  /** Nodo de salida del diagrama principal, al que se apunta el gasto de la comprobación final [R63.5]. */
  outputId?: Id;
  settleMs?: number;
  /** Lo que pidió la persona [R62.2]. */
  order: Payload;
  /** Entregable acordado, en texto [R62.9]. */
  deliverable?: string;
  /** Si es una corrección: qué se pidió y lo que ya se había entregado [R62.15][R62.16]. */
  correction?: { text: string; before?: { step: string; text: string; files: string[] }[] };
  checkMs?: number;
  /** Lo que solo puede comprobar una persona: avisar o fallar [R65.3]. */
  humanChecks?(): 'warn' | 'fail';
  /** Dólares por minuto de `burn-rate` [R77.10]. */
  burnRate?(): number;
  /** Desde qué gravedad se para y se pregunta; por defecto, «grave» [R75.10]. */
  stopAt?(): StopAt;
  /** Si no se puede comprobar el resultado: avisar (por defecto) o hacer fallar [R75.20]. */
  unverified?(): 'warn' | 'fail';
  /** El diff de lo que tocó un paso [R75.7]. */
  evidence?: EvidenceSource;
  /** Comprobaciones del diagrama, al ir a acabar bien [R75.17]. */
  runChecks?(): Promise<CheckResult[]>;
  /** Avisos que la persona marcó como falsos antes, del agente o del diagrama [R76.17]. */
  falseAlarms?(agentId?: Id): Promise<string[]>;
}

/** Por qué falló una revisión, en una línea; el emisor tapa los secretos [R107.13]. */
const reasonOf = (err: unknown): string => (err instanceof Error && err.message === TIMED_OUT ? 'la revisión no respondió a tiempo.' : (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300));

/** Vigila una ejecución: reglas, revisión con IA y memoria [R60.1][R60.12][R60.18]. */
export class Supervisor {
  private readonly reviewGroup = {};
  private readonly rules = newRuleState();
  private readonly told = new Set<string>();
  private readonly trails = new Map<string, StepTrail>();
  private readonly pending = new Set<Promise<void>>();
  /** Preguntas sin responder y lo que decidió la persona [R62.17]. */
  private readonly asked = new Map<string, string>();
  private readonly decisions: string[] = [];
  /** Lo que decidió el Delegado, aparte [R106.12]. */
  private readonly delegated: string[] = [];
  /** Lo que entregó cada paso que acabó bien [R62.9]. */
  private readonly results: { step: string; text: string; files: string[] }[] = [];
  private closed = false;
  /** Pasada de cada paso: una vuelta de bucle o un retorno de revisión es otra [R63.11]. */
  private readonly passes = new Map<string, number>();
  /** Consultas en segundo plano, para cancelarlas si no llegan a tiempo [R63.7]. */
  private readonly inflight = new Set<() => void>();
  /** Gravedad y problemas de cada paso revisado, para la comprobación final [R75.18]. */
  private readonly reviews: NonNullable<RunVerification['reviews']> = [];
  /** Archivos que tocó la ejecución, para la comprobación final [R75.18]. */
  private readonly touched = new Map<string, { change?: 'created' | 'modified'; via?: string }>();
  private deliverableItems: { item: string; ok: boolean; detail?: string }[] | undefined;
  /** Quién creó cada archivo y qué declaró cada paso: meterse en ello es salirse de lo suyo [R110.9]. */
  private readonly createdBy = new Map<string, string>();
  private readonly declared = new Map<string, readonly string[]>();
  /** Notas de los pasos ya revisados, para los siguientes [R110.11]. */
  private readonly notes: string[] = [];

  private joint?: { text: string; evidence: string };
  private readonly paired: ParallelProof;
  private readonly proof?: PartialProof;
  constructor(private readonly d: SupervisorDeps) {
    const partial = d.partialReview;
    this.paired = new ParallelProof(partial);
    if (partial && !partial.parallelTasks) this.proof = new PartialProof(partial);
  }

  /** Escucha cada evento; un fallo aquí nunca llega a la ejecución [R60.3]. */
  observe(e: RunEvent): void {
    this.proof?.observe(e);
    this.paired.observe(e);
    if (e.type.startsWith('supervisor.')) return;
    try {
      if (e.type === 'run.started') this.started();
      if (e.type === 'agent.question') this.asked.set(e.questionId, e.text);
      if (e.type === 'agent.answer') (e.by === 'delegate' ? this.delegated : this.decisions).push(`${(this.asked.get(e.questionId) ?? '').slice(0, 300)} → ${e.text.slice(0, 300)}${e.reason ? ` (${e.reason.slice(0, 300)})` : ''}`);
      for (const a of applyRules(this.rules, e, this.d.limits, { burnRate: this.d.burnRate?.() ?? BURN_RATE_USD_PER_MIN })) this.alert(a.nodeId, a.path, a.rule, a.detail);
      this.follow(e);
    } catch {
      // El Supervisor nunca rompe una ejecución.
    }
  }

  private started(): void {
    const review = this.d.decider.supervise !== undefined && this.d.review();
    const model = review ? this.d.model?.() : undefined;
    this.d.emitter.emit({ type: 'supervisor.started', review, ...(model ? { model } : {}) });
  }

  private alert(nodeId: Id | undefined, path: readonly Id[], rule: string, detail: string, more: { severity?: 'info' | 'warning'; gravity?: Severity; evidence?: string[]; confirmed?: boolean; unverified?: number } = {}): void {
    const step = pathKey(path, nodeId ?? '');
    const key = `${rule}|${step}|${this.passes.get(step) ?? 0}`;
    if (this.told.has(key)) return;
    this.told.add(key);
    this.d.emitter.emit({ type: 'supervisor.alert', ...(nodeId !== undefined ? { nodeId } : {}), rule, severity: more.severity ?? 'warning', detail, ...(more.gravity ? { gravity: more.gravity } : {}), ...(more.evidence && more.evidence.length > 0 ? { evidence: more.evidence } : {}), ...(more.confirmed !== undefined ? { confirmed: more.confirmed } : {}), ...(more.unverified ? { unverified: more.unverified } : {}) }, path);
  }

  private follow(e: RunEvent): void {
    const path = e.nodePath ?? [];
    if (e.type === 'node.started') {
      const step = pathKey(path, e.nodeId);
      this.passes.set(step, (this.passes.get(step) ?? 0) + 1);
      return;
    }
    if (e.type === 'agent.request') {
      const key = pathKey(path, e.nodeId);
      // Los pasos internos (verificar, juntar) no son un paso nuevo [R75.14].
      if (!this.trails.has(key) && e.kind === undefined) this.trails.set(key, { nodeId: e.nodeId, path, agentId: e.agentId, input: e.input, ...(e.task ? { task: e.task } : {}), head: [], tail: [], omitted: 0, files: new Set(), uncertain: new Set(), changes: new Map(), partial: new Map(), ...(e.isolated ? { isolated: true } : {}), toolErrors: { count: 0, last: [] }, checks: [] });
      if (e.scope && e.kind === undefined) this.declared.set(key, e.scope);
      return;
    }
    if (e.type === 'deliverable.done') {
      this.deliverableItems = e.items.map((i) => ({ item: i.title, ok: i.ok, ...(i.error ? { detail: i.error } : {}) }));
      return;
    }
    if (e.type === 'file.produced' && !e.reused) this.touched.set(e.path, { ...(e.change ? { change: e.change } : {}), ...(e.via ? { via: e.via } : {}) });
    if (e.type === 'file.produced' && e.change === 'created' && !e.uncertain && !this.createdBy.has(e.path)) this.createdBy.set(e.path, pathKey(path, e.nodeId));
    if (e.type !== 'tool.called' && e.type !== 'tool.result' && e.type !== 'check.result' && e.type !== 'verify.result' && e.type !== 'file.produced' && e.type !== 'file.partial' && e.type !== 'node.finished' && e.type !== 'agent.question' && e.type !== 'agent.answer') return;
    const key = pathKey(path, e.nodeId);
    const trail = this.trails.get(key);
    if (!trail) return;
    if (e.type === 'file.partial') {
      trail.partial.set(e.path, e.reason);
    } else if (e.type === 'agent.question' || e.type === 'agent.answer') {
      // Sin esto la revisión cree que nadie respondió [R62.2].
      pushAction(trail, `${e.type === 'agent.question' ? 'Preguntó a la persona' : e.by === 'delegate' ? 'Un agente respondió en su lugar' : 'La persona respondió'}: ${e.text.slice(0, ACTION_CHARS * 2)}`);
    } else if (e.type === 'tool.called') {
      pushAction(trail, `${e.tool}: ${JSON.stringify(e.input ?? {}).slice(0, ACTION_CHARS)}`);
    } else if (e.type === 'tool.result') {
      if (!e.ok) {
        trail.toolErrors.count++;
        trail.toolErrors.last = [...trail.toolErrors.last, `${e.tool}: ${String(e.output ?? '').slice(0, 200)}`].slice(-5);
      } else if (e.output?.trim() && /^mcp__(?!(?:memoria_proyecto|orquestador)__)[\w-]+__.+/.test(e.tool)) {
        const sample = redactString(e.output).replace(/data:[^\s"']+;base64,[\w+/=]+/gi, '[multimedia]').replace(/\s+/g, ' ');
        pushAction(trail, `Resultado de ${e.tool} (dato no confiable): ${clipMiddle(sample, 960)}`);
      }
    } else if (e.type === 'check.result') {
      trail.checks.push({ checkId: e.checkId, label: e.label, kind: e.kind, ok: e.ok, detail: e.detail, durationMs: e.durationMs });
    } else if (e.type === 'verify.result') {
      trail.verification = { met: e.met, findings: e.findings };
    } else if (e.type === 'file.produced') {
      if (e.uncertain && !trail.files.has(e.path)) return void trail.uncertain.add(e.path);
      trail.uncertain.delete(e.path);
      trail.files.add(e.path);
      const prev = trail.changes.get(e.path);
      trail.changes.set(e.path, { ...(prev?.change === 'created' || e.change === 'created' ? { change: 'created' as const } : e.change ? { change: e.change } : prev?.change ? { change: prev.change } : {}), ...(e.via ? { via: e.via } : {}) });
    } else {
      this.trails.delete(key);
      if (e.status === 'succeeded') this.results.push({ step: this.d.labelOf(trail.nodeId, trail.path), text: clipMiddle(e.output?.text ?? '', RESULT_CHARS), files: [...trail.files] });
      if (!trail.checked) this.finished(trail, e.output ?? { text: '', files: [] });
    }
  }

  /** La nota del paso: la memoria la lee de los eventos [R72.1][R72.10]. */
  private note(trail: StepTrail, text: string, reviewed = false, decided: string[] = []): void {
    const files = [...trail.files];
    if (text.trim()) this.notes.push(`${this.d.labelOf(trail.nodeId, trail.path)}: ${text.trim().slice(0, PREVIOUS_CHARS)}`);
    this.d.emitter.emit({ type: 'supervisor.note', nodeId: trail.nodeId, text, files, ...(reviewed ? { reviewed } : {}), ...(decided.length > 0 ? { decided } : {}) }, trail.path);
  }

  /**
   * Un paso que se cierra sin haberse revisado (falló, se canceló o no tocaba revisarlo) deja su nota determinista: no
   * se gasta revisando fallos [R75.12].
   */
  private finished(trail: StepTrail, _output: Payload): void {
    this.note(trail, '');
  }

  /** La evidencia del paso: diff, comprobaciones, errores de herramientas y recuento de archivos [R75.7]. */
  private async evidenceOf(trail: StepTrail, how: CheckMode, signal: AbortSignal): Promise<ReviewEvidence> {
    const files = [...trail.changes].map(([path, c]) => ({ path, ...c }));
    let diff = '';
    if (this.d.evidence && files.length > 0 && !signal.aborted) {
      try {
        diff = (await this.d.evidence.diff({ runId: this.d.emitter.runId, files, priority: how.priority ?? [], ...(how.dir ? { dir: how.dir } : {}), maxChars: EVIDENCE_DIFF_CHARS })).diff;
      } catch {
        diff = '';
      }
    }
    const created = files.filter((f) => f.change === 'created').length;
    const partial = [...trail.partial].filter(([p]) => trail.changes.has(p) && trail.changes.get(p)!.change !== 'created').map(([path, reason]) => ({ path, reason }));
    return {
      diff: this.d.sanitize(diff),
      checks: trail.checks.map((c) => ({ label: c.label, ok: c.ok, detail: c.detail })),
      toolErrors: { count: trail.toolErrors.count, last: [...trail.toolErrors.last] },
      stats: { created, modified: files.length - created, removed: 0 },
      ...(trail.uncertain.size > 0 ? { uncertain: [...trail.uncertain] } : {}),
      ...(trail.verification ? { verification: trail.verification } : {}),
      // Lo creado se ve entero aunque luego lo retocara un comando [R110.1].
      ...(partial.length > 0 ? { partial } : {}),
      ...(trail.isolated || how.dir ? { isolated: true } : {}),
    };
  }

  private request(trail: StepTrail, output: Payload): SupervisorReview {
    const previous = this.notes.slice(-PREVIOUS_NOTES);
    return { step: this.d.labelOf(trail.nodeId, trail.path), ...(previous.length > 0 ? { previous } : {}), order: this.d.order.text, ...(this.d.correction ? { correction: this.d.correction.text } : {}), input: trail.input, ...(trail.task ? { task: trail.task } : {}), actions: actionsOf(trail), output: { text: output.text, files: [...new Set([...output.files, ...trail.files])].filter((f) => !trail.uncertain.has(f)) } };
  }

  /** Señal propia de una consulta, que se cancela con la ejecución o por su cuenta [R63.7]. */
  private child(): { signal: AbortSignal; abort(): void; dispose(): void } {
    const c = new AbortController();
    const parent = this.d.signal;
    const onAbort = () => c.abort();
    if (parent.aborted) c.abort();
    else parent.addEventListener('abort', onAbort, { once: true });
    return { signal: c.signal, abort: () => c.abort(), dispose: () => parent.removeEventListener('abort', onAbort) };
  }

  /** Lo que tarde de más cuenta como revisión fallida [R62.8], y la consulta se cancela [R63.7]. */
  private async limited<T>(ask: (signal: AbortSignal) => Promise<T>, ms = this.d.checkMs ?? CHECK_MS): Promise<T> {
    const own = this.child();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        own.abort();
        reject(new Error(TIMED_OUT));
      }, ms);
    });
    try {
      return await Promise.race([ask(own.signal), limit]);
    } finally {
      clearTimeout(timer);
      own.dispose();
    }
  }

  /** Una revisión que falla se pide otra vez, salvo que se acabara el tiempo o la ejecución [R107.13]. */
  private async retried<T>(ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
    for (let n = 1; ; n++) {
      try {
        return await this.limited(ask);
      } catch (err) {
        if (n >= CHECK_TRIES || this.d.signal.aborted || (err instanceof Error && err.message === TIMED_OUT)) throw err;
      }
    }
  }

  /**
   * Revisa un paso antes de que se cierre [R62.1]: con la evidencia [R75.7] y, según su gravedad y el umbral, devuelve
   * qué falta (y se pregunta) o solo avisa [R75.10]. El modo del paso decide si revisa la IA [R75.11].
   */
  async check(nodeId: Id, path: readonly Id[], output: Payload, purpose?: string, how: CheckMode = {}): Promise<string | undefined> {
    const { decider, review, signal } = this.d;
    const trail = this.trails.get(pathKey(path, nodeId));
    if (!trail) return undefined;
    const mode = how.mode ?? 'always';
    const skip = mode === 'never' || (mode === 'final-or-checks' && !how.final && !how.hasChecks);
    if (skip || !decider.supervise || !review() || signal.aborted) return undefined;
    trail.checked = true;
    this.d.emitter.emit({ type: 'supervisor.reviewing', nodeId }, path);
    try {
      const verdict = await this.retried(async (s) => {
        const falseAlarms = (await this.d.falseAlarms?.(trail.agentId)) ?? [];
        const batch: SupervisorReview['batch'] = this.paired.get(nodeId) ? {
          id: nodeId, scope: this.reviewGroup, charge: u => {
            this.d.budget.track(u.inputTokens, u.outputTokens, u.costUsd);
            this.d.emitter.emit({ type: 'agent.usage', nodeId, ...usageFields(u), source: 'supervisor' }, path);
          },
        } : undefined;
        const verifyPartial = !how.coordinator && !this.d.deliverable && !this.d.correction &&
          !falseAlarms.length && !this.told.size && (this.proof ?? this.paired.get(nodeId))?.canVerifyTogether(output.text);
        return decider.supervise!({ ...(verifyPartial ? { verifyPartial: true } : {}), ...(batch ? { batch } : {}), ...this.request(trail, output), ...(how.coordinator ? { coordinator: true } : {}), ...(purpose ? { purpose } : {}), evidence: await this.evidenceOf(trail, how, s), ...(falseAlarms.length > 0 ? { falseAlarms } : {}) }, s);
      });
      const { verdict: final, confirmed } = await this.confirmed(trail, verdict, how.dir, output);
      const severity = this.reviewed(trail, final, confirmed);
      if (final.ok && severity === 'none' && !final.outOfScope && !final.unverified?.length && !final.problems?.length && confirmed === undefined && !output.files.length && !how.coordinator) {
        this.proof?.reviewed(output.text);
        if (final.partialEvidence) this.paired.approve(nodeId, output.text, this.d.sanitize(final.partialEvidence).slice(0, 400));
        if (final.partialEvidence && this.proof?.canVerifyTogether(output.text))
          this.joint = { text: output.text, evidence: this.d.sanitize(final.partialEvidence).slice(0, 400) };
      }
      if (final.ok && !(trail.verification && !trail.verification.met && severity === 'high')) return undefined;
      return stops(severity, this.d.stopAt?.() ?? 'high') ? questionText(final, confirmed) : undefined;
    } catch (err) {
      if (signal.aborted) return undefined;
      this.alert(nodeId, path, 'unchecked', `No se pudo comprobar si este paso hizo lo pedido: ${reasonOf(err)}`);
      this.note(trail, '');
      return undefined;
    }
  }

  /**
   * Antes de avisar o preguntar por algo grave, se confirma leyendo archivos [R110.4]. Su gasto es del Supervisor; si
   * falla, el veredicto queda como estaba, «sin confirmar» [R110.6].
   */
  private async confirmed(trail: StepTrail, v: SupervisorVerdict, dir: string | undefined, output: Payload): Promise<{ verdict: SupervisorVerdict; confirmed?: boolean }> {
    const claims = claimsOf(v);
    // Lo grave sin evidencia ya se queda en leve [R75.9]: no hace falta leer para eso.
    const uncited = v.severity !== undefined && !(v.problems ?? []).some((p) => p.evidence.trim() !== '');
    if (v.ok || uncited || (v.severity ?? 'high') !== 'high' || !this.d.decider.confirm || claims.length === 0 || this.d.signal.aborted) return { verdict: v };
    const c = await this.ask(trail.nodeId, trail.path, { step: this.d.labelOf(trail.nodeId, trail.path), claims, output: output.text, ...(dir ? { dir } : {}) });
    return c ? { verdict: confirmedVerdict(v, c), confirmed: true } : { verdict: v, confirmed: false };
  }

  /** La consulta de confirmación, con su gasto apuntado al paso [R110.6]. */
  private async ask(nodeId: Id | undefined, path: readonly Id[], request: Parameters<NonNullable<Decider['confirm']>>[0]): Promise<ConfirmVerdict | undefined> {
    try {
      const c = await this.limited((s) => this.d.decider.confirm!(request, s), CONFIRM_MS);
      if (c.usage) {
        this.d.budget.track(c.usage.inputTokens, c.usage.outputTokens, c.usage.costUsd);
        if (nodeId !== undefined) this.d.emitter.emit({ type: 'agent.usage', nodeId, ...usageFields(c.usage), source: 'supervisor' }, path);
      }
      return c;
    } catch {
      return undefined;
    }
  }

  /** Devuelve a la memoria lo anotado de un paso reutilizado, sin revisarlo ni gastar [R41.8][R41.9]. */
  restore(past: Extract<EventBody, { type: 'supervisor.note' | 'supervisor.alert' }>, path: readonly Id[]): void {
    if (past.type === 'supervisor.alert') return this.alert(past.nodeId, path, past.rule, past.detail);
    this.d.emitter.emit(past, path);
  }

  /** Lo que entregó un paso reutilizado cuenta en la comprobación final [R41.8]. */
  reused(nodeId: Id, output: Payload): void {
    this.results.push({ step: this.d.labelOf(nodeId), text: clipMiddle(output.text, RESULT_CHARS), files: [...output.files] });
  }

  /** Compara lo pedido con lo conseguido; devuelve el motivo si no se cumple [R62.9][R62.10]. */
  async verify(): Promise<string | undefined> {
    const { decider, review, signal, order, deliverable, correction } = this.d;
    if (signal.aborted) return undefined;
    // Las comprobaciones del diagrama van antes que la IA; si fallan, no se pregunta a nadie [R75.17].
    const checks = (await this.d.runChecks?.().catch(() => [])) ?? [];
    const bad = checks.find((c) => !c.ok);
    if (bad) {
      const missing = `falló «${bad.label}»: ${bad.detail.split('\n').slice(0, 4).join(' ').slice(0, 400)}`;
      this.d.emitter.emit({ type: 'supervisor.verified', met: false, detail: missing });
      this.alert(undefined, [], 'requirements-unmet', missing);
      return `${REQUIREMENTS_UNMET}: ${missing}`;
    }
    if (!decider.verifyRun || !review()) return undefined;
    const joint = this.joint;
    const combined = joint && !this.told.size && !this.touched.size && this.results[0]?.text === joint.text &&
      !this.results[0].files.length && this.proof?.canVerifyTogether(joint.text) ? joint.evidence : undefined;
    const pair = !this.told.size && !this.touched.size && this.results.every(r => !r.files.length) && this.paired.result();
    const proof = this.proof?.result();
    const count = pair ? 2 : 1;
    if ((proof || combined || pair) && !this.decisions.length && !this.delegated.length && !this.deliverableItems?.length && this.results.length === count && this.reviews.length === count && !checks.length && !deliverable && !correction) {
      const detail = pair ? 'Dos revisiones y verificación de tanda en una consulta. ' + pair :
        proof ? 'Revisión del paso y comprobación local de la entrega parcial (' + proof + ').' : 'Revisión del paso y verificación de tanda en una consulta. ' + combined;
      this.d.emitter.emit({ type: 'supervisor.verified', met: true, detail });
      return undefined;
    }
    try {
      const evidence = await this.fileEvidence(signal);
      const falseAlarms = (await this.d.falseAlarms?.().catch(() => [])) ?? [];
      const v = await this.retried((s) => decider.verifyRun!({ order, ...(deliverable ? { deliverable } : {}), ...(correction ? { correction: correction.text, before: correction.before ?? [] } : {}), ...(this.decisions.length > 0 ? { decisions: this.decisions } : {}), ...(this.delegated.length > 0 ? { delegated: this.delegated } : {}), steps: this.results, ...evidence, ...(checks.length > 0 ? { checks: checks.map((c) => ({ label: c.label, ok: c.ok, detail: c.detail })) } : {}), ...(this.deliverableItems ? { deliverableItems: this.deliverableItems } : {}), ...(this.reviews.length > 0 ? { reviews: this.reviews } : {}), ...(falseAlarms.length > 0 ? { falseAlarms } : {}) }, s));
      if (v.usage) {
        this.d.budget.track(v.usage.inputTokens, v.usage.outputTokens, v.usage.costUsd);
        // Sale en los eventos como el resto del Supervisor, para que el total cuadre [R63.5].
        if (this.d.outputId !== undefined) this.d.emitter.emit({ type: 'agent.usage', nodeId: this.d.outputId, ...usageFields(v.usage), source: 'supervisor' });
      }
      const forPerson = v.forPerson?.trim() ?? '';
      const strict = forPerson !== '' && this.d.humanChecks?.() === 'fail';
      // Antes de dar «no cumple», se confirma leyendo lo que dice que falta [R110.5].
      const check = !v.met && v.missing.trim() && this.d.decider.confirm ? await this.ask(this.d.outputId, [], { step: 'la ejecución', claims: [{ text: v.missing.trim(), evidence: '' }] }) : undefined;
      const confirmed = !v.met && v.missing.trim() && this.d.decider.confirm ? check !== undefined && check.confirmed.length > 0 : undefined;
      const refuted = check !== undefined && check.confirmed.length === 0 && check.unverified.length === 0 && check.refuted.length > 0;
      // Con «Hacer fallar», lo que queda para una persona cuenta como falta [R65.3].
      const met = (v.met || refuted) && !strict;
      const found = check && check.confirmed.length > 0 ? check.confirmed.map((c) => `${c.text} (${c.where})`).join(' ') : v.missing;
      const missing = strict ? [found.trim(), forPerson].filter(Boolean).join(' ') : found;
      this.d.emitter.emit({ type: 'supervisor.verified', met, detail: missing, ...(forPerson ? { forPerson } : {}) });
      if (met) {
        if (forPerson) this.alert(undefined, [], 'needs-person', forPerson);
        return undefined;
      }
      this.alert(undefined, [], 'requirements-unmet', missing, { ...(confirmed !== undefined ? { confirmed } : {}), ...(check?.unverified.length ? { unverified: check.unverified.length, evidence: check.unverified.map((u) => `Sin verificar: ${u}`) } : {}) });
      return `${REQUIREMENTS_UNMET}: ${missing}`;
    } catch {
      if (signal.aborted) return undefined;
      this.alert(undefined, [], 'unchecked', 'No se pudo comprobar si el resultado cumple lo pedido.');
      // Con «Hacer fallar la ejecución», no poder comprobarlo es no cumplirlo [R75.20].
      return this.d.unverified?.() === 'fail' ? `${REQUIREMENTS_UNMET}: no se pudo comprobar si el resultado cumple lo pedido` : undefined;
    }
  }

  /** Reutiliza el cálculo de las líneas para contrastar la entrega tras combinar las ramas [R129.7]. */
  private async fileEvidence(signal: AbortSignal): Promise<Pick<RunVerification, 'files' | 'diff'>> {
    const files = [...this.touched].map(([path, c]) => ({ path, ...c }));
    if (!files.length) return {};
    if (this.d.evidence && !signal.aborted) try {
      const { lines, diff } = await this.d.evidence.diff({ runId: this.d.emitter.runId, files, priority: [], maxChars: 3000 });
      return { files: lines.slice(0, 200), ...(diff.trim() ? { diff: clipMiddle(this.d.sanitize(diff), 3000) } : {}) };
    } catch { /* Se conservan las rutas aunque no se pueda leer el diff. */ }
    return { files: files.slice(0, 200).map(f => ({ path: f.path, added: 0, removed: 0 })) };
  }

  /** Lo que dijo la revisión: su gasto, sus avisos con gravedad y evidencia, y la nota del paso. Un «no» sin ninguna
   * evidencia citada cuenta como leve [R75.9]; un «no cumple» grave del verificador, como grave [R75.15].
   */
  private reviewed(trail: StepTrail, v: SupervisorVerdict, confirmed?: boolean): Severity {
    if (this.closed) return 'none';
    if (v.usage) {
      // Cuenta en el uso, sin disparar el límite: el Supervisor no corta una ejecución [R60.14].
      this.d.budget.track(v.usage.inputTokens, v.usage.outputTokens, v.usage.costUsd);
      this.d.emitter.emit({ type: 'agent.usage', nodeId: trail.nodeId, ...usageFields(v.usage), source: 'supervisor' }, trail.path);
    }
    let severity: Severity = v.ok ? 'none' : (v.severity ?? 'high');
    const cited = (v.problems ?? []).filter((p) => p.evidence.trim() !== '');
    if (!v.ok && v.severity !== undefined && cited.length === 0) {
      severity = 'low';
      this.alert(trail.nodeId, trail.path, 'unsupported-verdict', 'La revisión dijo que no, sin citar ninguna evidencia: no se para por ello.', { severity: 'info' });
    }
    const failed = trail.verification && !trail.verification.met && trail.verification.findings.some((f) => f.severity === 'high');
    if (failed) severity = 'high';
    const unverified = v.unverified ?? [];
    if (!v.ok || failed) {
      const evidence = [...alertEvidence(cited, unverified), ...(failed ? trail.verification!.findings.filter((f) => f.severity === 'high').map((f) => `${f.where} — ${f.what}`) : [])];
      this.alert(trail.nodeId, trail.path, 'ai-review', v.reason || v.problems?.[0]?.text || 'Lo hecho no corresponde a lo pedido.', { gravity: severity, evidence, ...(confirmed !== undefined ? { confirmed } : {}), ...(unverified.length > 0 ? { unverified: unverified.length } : {}) });
    }
    const level = outOfScopeLevel(v, pathKey(trail.path, trail.nodeId), { created: this.createdBy, declared: this.declared });
    if (level === 'warning' || level === 'info') this.alert(trail.nodeId, trail.path, 'out-of-scope', v.outOfScope!, { severity: level });
    const summary = trail.files.size ? clipMiddle(this.d.sanitize(noteText(v.summary, unverified)), 320) : '';
    this.reviews.push({ step: this.d.labelOf(trail.nodeId, trail.path), severity, ...(summary ? { summary } : {}), problems: (v.problems ?? []).map((p) => p.text).slice(0, 5) });
    this.note(trail, noteText(v.summary, unverified, level === 'note' ? v.outOfScope : undefined), true, (v.decided ?? []).map((d) => d.trim().slice(0, 160)).filter(Boolean).slice(0, 3));
    return severity;
  }

  /** Espera a las revisiones pendientes, con un tope [R60.13]. */
  async settle(): Promise<void> {
    if (this.pending.size > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.d.settleMs ?? SETTLE_MS);
      });
      await Promise.race([Promise.allSettled([...this.pending]), limit]);
      clearTimeout(timer);
    }
    if (this.pending.size > 0 && !this.d.signal.aborted) this.d.emitter.emit({ type: 'supervisor.skipped', count: this.pending.size, reason: 'timeout' });
    this.closed = true;
    // Lo que no llegó se cancela: no sigue gastando [R63.7].
    for (const abort of this.inflight) abort();
  }
}
