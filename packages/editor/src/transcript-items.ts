import { delegateViews, observerAdvice, describePreviousAttempt, pathKey, type Payload, type ConflictQuestion, type DelegateView, type ObserverAdvice, type Id, type NodeStatus, type QuestionKind, type ReviewQuestion, type RunEvent } from '@orquestador/core';
import type { ToolMediaView } from './gallery';
import { newTokens } from './usage-text';

const textOf = (p: Payload | undefined): string | undefined => (p ? p.text : undefined);

export type TranscriptItem =
  /** `pass` solo aparece cuando el nodo se ejecutó más de una vez [R15.14]. */
  | { kind: 'input'; attempt: number; pass?: number; agentId: Id; text: string; config?: unknown; model?: string; /** La memoria que recibió [R60.37]. */ memory?: string; /** Lo que se le contó del intento anterior [R71.15]. */ previous?: string; /** Bloques de la memoria que se recortaron [R72.23]. */ memoryTrimmed?: string[]; /** Entradas de la memoria del proyecto que recibió [R76.22]. */ projectMemory?: string[] }
  /** Empieza la pasada `n` (≥ 2); `by` y `reason`, si la devolvió una revisión [R15.14]. */
  | { kind: 'pass'; n: number; by?: Id; reason?: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; tool: string; input?: unknown; ok?: boolean; output?: string; /** Imágenes que devolvió [R100.8]. */ media?: ToolMediaView[] }
  | { kind: 'question'; questionId: string; text: string; options?: string[]; answer?: string; /** Confirmación del paso [R43.9]. */ confirm?: { round: number }; /** Tipo de pregunta [R45.3]. */ ask?: QuestionKind; /** Revisión humana [R53.15]. */ review?: ReviewQuestion; /** Conflicto al juntar ramas [R73.16]. */ conflict?: ConflictQuestion; /** Cómo va «Que decida un agente» [R106.2]. */ delegate?: DelegateView; /** Opinión del Observador [R105.11]. */ advice?: ObserverAdvice; /** Lo decidió un agente: por qué y con qué pruebas [R106.11]. */ decidedBy?: { reason: string; evidence: string[]; accepted?: string } }
  /** Nota que el paso dejó a los siguientes [R72.24]. */
  | { kind: 'note'; text: string }
  /** Comprobaciones seguidas del paso, en una fila que se despliega [R75.25]. */
  | { kind: 'checks'; results: { label: string; ok: boolean; detail: string }[] }
  | { kind: 'retry'; attempt: number; max: number; message: string; /** Por qué [R71.15]. */ cause?: 'error' | 'timeout' | 'loop' }
  | { kind: 'error'; message: string }
  | { kind: 'usage'; inputTokens: number; outputTokens: number; costUsd: number; /** De la entrada, lo releído de la caché [R107.16]. */ cachedTokens?: number }
  | { kind: 'output'; status: NodeStatus; text?: string };

/**
 * Transcripción legible de un nodo: lo que recibió, lo que fue diciendo y haciendo, y su salida (R15.2).
 * Si el nodo se ejecutó más de una vez, cada pasada desde la segunda empieza con un elemento `pass` y las entradas llevan su pasada [R15.14].
 */
export function transcriptItems(events: readonly RunEvent[], nodeId: Id, nodePath: readonly Id[] = []): TranscriptItem[] {
  const key = pathKey(nodePath, nodeId);
  const items: TranscriptItem[] = [];
  const usage: { inputTokens: number; outputTokens: number; costUsd: number; cachedTokens?: number } = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let sawUsage = false;
  let pass = 0;
  let open = false;
  // Última revisión que devolvió el flujo a este nodo, para explicar la pasada siguiente [R15.14].
  let returned: { by: Id; reason?: string } | undefined;
  for (const e of events) {
    const nid = 'nodeId' in e ? e.nodeId : undefined;
    if (nid === undefined) continue;
    if (e.type === 'review.decided' && e.verdict === 'rejected' && e.returnTo === nodeId && pathKey(e.nodePath, e.returnTo) === key) {
      returned = { by: e.nodeId, ...(e.reason !== undefined ? { reason: e.reason } : {}) };
    }
    if (pathKey(e.nodePath, nid) !== key) continue;
    switch (e.type) {
      case 'node.started':
        // Un `node.started` repetido sin haber terminado no es otra pasada.
        if (!open) {
          pass++;
          if (pass > 1) items.push({ kind: 'pass', n: pass, ...(returned ?? {}) });
        }
        open = true;
        returned = undefined;
        break;
      case 'agent.request':
        items.push({ kind: 'input', attempt: e.attempt, pass: Math.max(1, pass), agentId: e.agentId, text: e.input.text, ...(e.snapshot ? { config: e.snapshot } : {}), ...(e.model ? { model: e.model } : {}), ...(e.memory ? { memory: e.memory } : {}), ...(e.previousAttempt ? { previous: describePreviousAttempt(e.previousAttempt) } : {}), ...(e.memoryStats && e.memoryStats.trimmed.length > 0 ? { memoryTrimmed: [...e.memoryStats.trimmed] } : {}), ...(e.projectMemory && e.projectMemory.length > 0 ? { projectMemory: [...e.projectMemory] } : {}) });
        break;
      case 'memory.note':
        items.push({ kind: 'note', text: e.text });
        break;
      case 'check.result': {
        const last = items.at(-1);
        const r = { label: e.label, ok: e.ok, detail: e.detail };
        if (last?.kind === 'checks') last.results.push(r);
        else items.push({ kind: 'checks', results: [r] });
        break;
      }
      case 'token.stream': {
        const last = items[items.length - 1];
        if (last?.kind === 'text') last.text += e.text;
        else items.push({ kind: 'text', text: e.text });
        break;
      }
      case 'tool.called':
        items.push({ kind: 'tool', tool: e.tool, input: e.input });
        break;
      case 'tool.result': {
        const open = [...items].reverse().find((i) => i.kind === 'tool' && i.tool === e.tool && i.ok === undefined);
        if (open && open.kind === 'tool') {
          open.ok = e.ok;
          if (e.output !== undefined) open.output = e.output;
        } else items.push({ kind: 'tool', tool: e.tool, ok: e.ok, ...(e.output !== undefined ? { output: e.output } : {}) });
        break;
      }
      case 'tool.media': {
        // Va con la última llamada de esa herramienta; si no hay, con una propia [R100.8].
        const view: ToolMediaView = { mime: e.mime, size: e.size, ...(e.mediaId ? { mediaId: e.mediaId } : {}), ...(e.skipped ? { skipped: e.skipped } : {}) };
        const last = [...items].reverse().find((i) => i.kind === 'tool' && i.tool === e.tool);
        if (last && last.kind === 'tool') (last.media ??= []).push(view);
        else items.push({ kind: 'tool', tool: e.tool, ok: true, media: [view] });
        break;
      }
      case 'agent.question':
        items.push({ kind: 'question', questionId: e.questionId, text: e.text, ...(e.options ? { options: e.options } : {}), ...(e.confirm ? { confirm: e.confirm } : {}), ...(e.kind ? { ask: e.kind } : {}), ...(e.review ? { review: e.review } : {}), ...(e.conflict ? { conflict: e.conflict } : {}) });
        break;
      case 'agent.answer': {
        const q = items.find((i) => i.kind === 'question' && i.questionId === e.questionId);
        if (q && q.kind === 'question') {
          q.answer = e.text;
          if (e.by === 'delegate') q.decidedBy = { reason: e.reason ?? '', evidence: [...(e.evidence ?? [])], ...(e.accepted ? { accepted: e.accepted } : {}) };
        }
        break;
      }
      case 'node.retrying':
        items.push({ kind: 'retry', attempt: e.attempt, max: e.max, message: e.message, ...(e.cause ? { cause: e.cause } : {}) });
        break;
      case 'error':
        items.push({ kind: 'error', message: e.message });
        break;
      case 'agent.usage':
        if (e.source) break;
        sawUsage = true;
        usage.inputTokens += e.inputTokens;
        usage.outputTokens += e.outputTokens;
        usage.costUsd += e.costUsd ?? 0;
        if (e.cachedTokens) usage.cachedTokens = (usage.cachedTokens ?? 0) + e.cachedTokens;
        break;
      case 'node.finished': {
        open = false;
        const t = textOf(e.output);
        items.push({ kind: 'output', status: e.status, ...(t !== undefined ? { text: t } : {}) });
        break;
      }
      default:
        break;
    }
  }
  if (items.some((i) => i.kind === 'question' && i.ask === 'unfinished' && i.answer === undefined)) {
    const delegates = delegateViews(events);
    for (const i of items) if (i.kind === 'question' && delegates.has(i.questionId)) i.delegate = delegates.get(i.questionId)!;
  }
  if (items.some((i) => i.kind === 'question' && i.answer === undefined)) {
    const advice = observerAdvice(events);
    for (const i of items) if (i.kind === 'question' && i.answer === undefined && advice.has(i.questionId)) i.advice = advice.get(i.questionId)!;
  }
  // Con una sola pasada no se habla de pasadas: se ve como siempre.
  if (pass <= 1) for (const it of items) if (it.kind === 'input') delete it.pass;
  // El consumo es el total de todas las pasadas: va justo antes de la última salida [R15.14].
  if (sawUsage) {
    const lastOut = items.map((i) => i.kind).lastIndexOf('output');
    items.splice(lastOut === -1 ? items.length : lastOut, 0, { kind: 'usage', ...usage });
  }
  return items;
}

/** Lo esencial de un paso para la tarjeta de estado del panel [R68.4]. */
export interface StepOverview {
  status?: NodeStatus;
  /** De que empieza a que termina; sin valor si no ha terminado. */
  durationMs?: number;
  /** Entrada nueva más salida, en todas sus pasadas [R107.16]. */
  tokens: number;
  /** Lo releído de la caché. */
  cachedTokens: number;
  costUsd: number;
  /** Si hubo algún uso que contar. */
  hasUsage: boolean;
  /** La última salida del paso, si la hay. */
  output?: string;
}

/** Estado, duración, tokens, coste y última salida de un paso, desde sus eventos [R68.4]. */
export function stepOverview(events: readonly RunEvent[], nodeId: Id, nodePath: readonly Id[] = []): StepOverview {
  const key = pathKey(nodePath, nodeId);
  const items = transcriptItems(events, nodeId, nodePath);
  let tokens = 0;
  let cachedTokens = 0;
  let costUsd = 0;
  let hasUsage = false;
  let output: string | undefined;
  let status: NodeStatus | undefined;
  for (const it of items) {
    if (it.kind === 'usage') {
      hasUsage = true;
      tokens += newTokens(it);
      cachedTokens += it.cachedTokens ?? 0;
      costUsd += it.costUsd;
    }
    if (it.kind === 'output') {
      status = it.status;
      if (it.text !== undefined) output = it.text;
    }
  }
  let started: number | undefined;
  let finished: number | undefined;
  for (const e of events) {
    if (!('nodeId' in e) || e.nodeId !== nodeId || pathKey(e.nodePath, nodeId) !== key) continue;
    if (e.type === 'node.started' && started === undefined) started = Date.parse(e.ts);
    if (e.type === 'node.finished') finished = Date.parse(e.ts);
  }
  const out: StepOverview = { tokens, cachedTokens, costUsd, hasUsage };
  if (status) out.status = status;
  if (output !== undefined) out.output = output;
  if (started !== undefined && finished !== undefined && finished >= started) out.durationMs = finished - started;
  return out;
}

