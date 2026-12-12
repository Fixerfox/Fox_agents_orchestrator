import { supervisorView } from './supervisor-view';
import { memoryCards, type MemoryCard } from './memory-cards';
import { describeSplitProblem, pathKey, type DeliverableItemResult, type NodeStatus, type RunEvent } from '@orquestador/core';
import { branchesOf } from './branches';
import { t } from './i18n';

/**
 * Resumen legible de una ejecución a partir de sus eventos: cómo terminó, qué hizo cada paso, revisiones, preguntas
 * y archivos. Lo usan la pestaña «Resumen» y la herramienta `get_run` del asistente [R38.23][R38.24].
 */
export interface RunStepSummary {
  key: string;
  nodeId: string;
  nodePath: string[];
  label: string;
  status: NodeStatus | 'running';
  /** Veces que empezó (vueltas de revisión o bucle, reintentos). */
  runs: number;
  /** Lo último que entregó, recortado. */
  output?: string;
  files: string[];
  error?: string;
  /** Se reutilizó la salida de la ejecución reanudada [R41.5]. */
  reused?: boolean;
}
export interface RunReviewSummary {
  label: string;
  round: number;
  max: number;
  verdict: 'approved' | 'rejected' | 'exhausted';
  reason?: string;
}
/** Una pregunta de la ejecución y quién la respondió [R106.11]. */
export interface SummaryQuestion {
  label: string;
  text: string;
  answer?: string;
  delegate?: { reason: string; evidence: string[] };
}

export interface RunSummaryView {
  status: 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  reason?: string;
  input?: string;
  startedAt?: string;
  finishedAt?: string;
  durationSec: number;
  usage: { inputTokens: number; outputTokens: number; costUsd: number; /** Leídos de la caché [R83.5]. */ cachedTokens?: number; /** Escritos en caché [R109.1]. */ cacheWriteTokens?: number };
  steps: RunStepSummary[];
  reviews: RunReviewSummary[];
  questions: SummaryQuestion[];
  files: string[];
  /** Rama y commit con los que empezó, si la carpeta es un repositorio [R97.12]. */
  git?: { branch: string; commit?: string; created?: boolean; from?: string; stash?: string; dirty?: number };
  /** Ramas de git en las que se actuó y qué pasos lo hicieron [R58.10]. */
  branches: { name: string; created: boolean; deleted: boolean; prUrl?: string; steps: { label: string; actions: string[] }[] }[];
  /** Lo que vio y anotó el Supervisor, si estaba activo [R60.10]. */
  supervisor?: { final?: { met: boolean; detail: string; /** [R65.4] */ forPerson?: string }; alerts: { label: string; detail: string; rule?: string; key?: string }[]; notes: MemoryCard[]; skipped?: { count: number; reason: 'timeout' | 'failed' }; /** [R60.36] */ balance?: { reviewed: number; costUsd: number; model?: string }; branch?: string };
  /** Repartos rechazados: quién y por qué [R59.14]. */
  splitRejections: { label: string; problems: string[] }[];
  errors: { label: string; message: string }[];
  finalOutput?: string;
  /** Paso donde falló, si falló. */
  failedAt?: string;
  /** Frase que lo cuenta todo de un vistazo. */
  headline: string;
  /** Dada por buena tras fallar: quién, por qué y por qué había fallado [R65.7]. */
  accepted?: { by: 'user' | 'assistant'; reason: string; previousReason?: string };
  /** Al reanudar: lo que se reutilizó de la anterior y lo que eso ahorró [R74.13]. */
  reused?: { steps: number; decisions: number; answers: number; savedUsd: number };
  /** Entregable pedido y, si se compuso, cómo quedó [R46.12]. */
  deliverable?: { done?: { ok: boolean; fileName: string; markdown: string; items: DeliverableItemResult[] } };
}

const SKIP = new Set(['entry', 'output']);
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);
const key = (path: readonly string[] | undefined, id: string) => [...(path ?? []), id].join('/');

/** `interrupted`: la lista de ejecuciones sabe que se cortó (la app se cerró) aunque no haya `run.finished` [R35.14]. */
export function summarizeRun(events: readonly RunEvent[], labelOf: (nodeId: string, nodePath: readonly string[]) => string = (id) => id, maxText = 600, now = Date.now(), interrupted = false): RunSummaryView {
  const steps = new Map<string, RunStepSummary>();
  const reviews = new Map<string, RunReviewSummary>();
  const questions = new Map<string, SummaryQuestion>();
  const files: string[] = [];
  const errors: { label: string; message: string }[] = [];
  const splitRejections: RunSummaryView['splitRejections'] = [];
  const started = events.find((e) => e.type === 'run.git');
  const gitStart: RunSummaryView['git'] = started
    ? { branch: started.branch, ...(started.commit ? { commit: started.commit } : {}), ...(started.created ? { created: true } : {}), ...(started.from ? { from: started.from } : {}), ...(started.stash ? { stash: started.stash } : {}), ...(started.dirty !== undefined ? { dirty: started.dirty } : {}) }
    : undefined;
  let supervisor: RunSummaryView['supervisor'];
  const watched = () => (supervisor ??= { alerts: [], notes: [] });
  const watch = supervisorView(events, false, labelOf);
  const usage: RunSummaryView['usage'] = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let status: RunSummaryView['status'] = 'running';
  let reason: string | undefined;
  let accepted: RunSummaryView['accepted'];
  let input: string | undefined;
  let finalOutput: string | undefined;
  let finishedAt: string | undefined;
  let deliverable: RunSummaryView['deliverable'];
  const startedAt = events[0]?.ts;
  const step = (e: { nodeId: string; nodePath?: string[] }) => {
    const k = key(e.nodePath, e.nodeId);
    let s = steps.get(k);
    if (!s) {
      s = { key: k, nodeId: e.nodeId, nodePath: [...(e.nodePath ?? [])], label: labelOf(e.nodeId, e.nodePath ?? []), status: 'queued', runs: 0, files: [] };
      steps.set(k, s);
    }
    return s;
  };
  for (const e of events) {
    switch (e.type) {
      case 'run.started':
        if (e.deliverable) deliverable = {};
        break;
      case 'deliverable.done':
        deliverable = { done: { ok: e.ok, fileName: e.fileName, markdown: e.markdown, items: e.items } };
        break;
      case 'run.finished':
        status = e.status;
        reason = e.reason;
        finishedAt = e.ts;
        break;
      case 'run.accepted':
        // Dada por buena: cuenta como terminada bien, sin olvidar por qué falló [R65.7].
        status = 'succeeded';
        accepted = { by: e.by, reason: e.reason, ...(e.previousReason !== undefined ? { previousReason: e.previousReason } : {}) };
        break;
      case 'node.started':
        if (e.nodeId === 'entry' && !e.nodePath?.length) input = e.input?.text;
        if (SKIP.has(e.nodeId)) break;
        step(e).status = 'running';
        step(e).runs++;
        break;
      case 'node.finished':
        if (e.nodeId === 'output' && !e.nodePath?.length && e.output?.text !== undefined) finalOutput = e.output.text;
        if (SKIP.has(e.nodeId)) break;
        step(e).status = e.status;
        if (e.output?.text) step(e).output = cut(e.output.text.trim(), maxText);
        break;
      case 'node.reused':
        step(e).reused = true;
        break;
      case 'file.produced': {
        if (!files.includes(e.path)) files.push(e.path);
        const s = step(e);
        if (!s.files.includes(e.path)) s.files.push(e.path);
        break;
      }
      case 'error':
        if (e.nodeId) step(e as { nodeId: string; nodePath?: string[] }).error = e.message;
        errors.push({ label: e.nodeId ? labelOf(e.nodeId, e.nodePath ?? []) : '', message: e.message });
        break;
      case 'supervisor.alert':
        watched().alerts.push({ label: e.nodeId !== undefined ? labelOf(e.nodeId, e.nodePath ?? []) : '', detail: e.detail, rule: e.rule, ...(e.nodeId !== undefined ? { key: pathKey(e.nodePath ?? [], e.nodeId) } : {}) });
        break;
      case 'supervisor.note':
        watched();
        break;
      case 'supervisor.verified':
        watched().final = { met: e.met, detail: e.detail, ...(e.forPerson ? { forPerson: e.forPerson } : {}) };
        break;
      case 'supervisor.skipped':
        watched().skipped = { count: e.count, reason: e.reason };
        break;
      case 'split.rejected':
        splitRejections.push({ label: labelOf(e.nodeId, e.nodePath ?? []), problems: e.problems.map(describeSplitProblem) });
        break;
      case 'review.decided':
        reviews.set(key(e.nodePath, e.nodeId), { label: labelOf(e.nodeId, e.nodePath ?? []), round: e.round, max: e.max, verdict: e.verdict, ...(e.reason ? { reason: e.reason } : {}) });
        break;
      case 'agent.question':
        questions.set(e.questionId, { label: labelOf(e.nodeId, e.nodePath ?? []), text: e.text });
        break;
      case 'agent.answer': {
        const q = questions.get(e.questionId);
        if (q) {
          q.answer = e.text;
          if (e.by === 'delegate') q.delegate = { reason: e.reason ?? '', evidence: [...(e.evidence ?? [])] };
        }
        break;
      }
      case 'agent.usage':
        usage.inputTokens += e.inputTokens;
        usage.outputTokens += e.outputTokens;
        usage.costUsd += e.costUsd ?? 0;
        if (e.cachedTokens) usage.cachedTokens = (usage.cachedTokens ?? 0) + e.cachedTokens;
        if (e.cacheWriteTokens) usage.cacheWriteTokens = (usage.cacheWriteTokens ?? 0) + e.cacheWriteTokens;
        break;
      default:
        break;
    }
  }
  if (interrupted && status === 'running') status = 'interrupted';
  const list = [...steps.values()];
  const failed = list.find((s) => s.status === 'failed');
  const end = finishedAt ?? (status === 'running' ? new Date(now).toISOString() : events.at(-1)?.ts);
  const durationSec = startedAt && end ? Math.max(0, (Date.parse(end) - Date.parse(startedAt)) / 1000) : 0;
  const done = list.filter((s) => s.status === 'succeeded' && !s.reused).length;
  const reusedCount = list.filter((s) => s.reused).length;
  const rounds = [...reviews.values()].reduce((n, r) => n + Math.max(0, r.round - (r.verdict === 'approved' ? 1 : 0)), 0);
  const parts = [
    done === 1 ? t('rsum.steps.one') : t('rsum.steps.many', { count: done }),
    rounds > 0 ? (rounds === 1 ? t('rsum.rounds.one') : t('rsum.rounds.many', { count: rounds })) : '',
    files.length > 0 ? (files.length === 1 ? t('rsum.files.one') : t('rsum.files.many', { count: files.length })) : '',
    reusedCount > 0 ? t('rsum.reused.many', { count: reusedCount }) : '',
  ].filter(Boolean);
  const headline =
    status === 'interrupted'
      ? t('rsum.head.interrupted', { what: parts.join(', ') })
      : status === 'running'
      ? t('rsum.head.running', { what: parts.join(', ') })
      : accepted
        ? t(accepted.by === 'assistant' ? 'rsum.head.acceptedAssistant' : 'rsum.head.accepted', { reason: accepted.reason })
        : status === 'succeeded' && supervisor?.final?.forPerson
        ? t('rsum.head.forPerson', { what: parts.join(', ') })
        : status === 'succeeded'
        ? t('rsum.head.ok', { what: parts.join(', ') })
        : status === 'cancelled'
          ? t('rsum.head.cancelled', { what: parts.join(', ') })
          : failed
            ? t('rsum.head.failedAt', { step: failed.label, reason: failed.error ?? reason ?? t('rsum.noReason') })
            : t('rsum.head.failed', { reason: reason ?? t('rsum.noReason') });
  return {
    status,
    ...(reason !== undefined ? { reason } : {}),
    ...(input !== undefined ? { input: cut(input, maxText) } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    durationSec,
    usage,
    steps: list,
    reviews: [...reviews.values()],
    questions: [...questions.values()],
    files,
    ...(gitStart ? { git: gitStart } : {}),
    branches: branchesOf(events).list.map((b) => ({ name: b.name, created: b.created, deleted: b.deleted, ...(b.prUrl ? { prUrl: b.prUrl } : {}), steps: b.steps.map((s) => ({ label: labelOf(s.nodeId, s.nodePath), actions: s.actions })) })),
    splitRejections,
    ...(watch || supervisor ? { supervisor: { ...(supervisor ?? { alerts: [], notes: [] }), notes: memoryCards(events, labelOf), ...(watch ? { balance: { reviewed: watch.reviewed, costUsd: watch.costUsd, ...(watch.model ? { model: watch.model } : {}) } } : {}), ...(watch?.branch ? { branch: watch.branch } : {}) } } : {}),
    errors,
    ...(finalOutput !== undefined ? { finalOutput: cut(finalOutput, maxText * 10) } : {}),
    ...(failed ? { failedAt: failed.label } : {}),
    headline,
    ...(deliverable ? { deliverable } : {}),
    ...(accepted ? { accepted } : {}),
    ...reusedOf(events),
  };
}

/** Pasos, decisiones y respuestas reutilizados de la ejecución que se reanudó, y lo que costaron entonces [R74.13]. */
function reusedOf(events: readonly RunEvent[]): Pick<RunSummaryView, 'reused'> {
  let steps = 0;
  let decisions = 0;
  let answers = 0;
  let savedUsd = 0;
  for (const e of events) {
    if (e.type === 'node.reused') {
      steps++;
      savedUsd += e.costUsd ?? 0;
    } else if (e.type === 'decision' && e.reused) decisions++;
    else if (e.type === 'agent.answer' && e.reused) answers++;
  }
  return steps + decisions + answers > 0 ? { reused: { steps, decisions, answers, savedUsd } } : {};
}
