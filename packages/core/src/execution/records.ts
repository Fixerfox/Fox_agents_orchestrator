import { redactSecrets, redactString } from '../shared';
import type { RunEvent } from './events';
import { mismatch, type Contract } from './chat-contract';
import { pathKey } from './replay';

export const HANDOFF_RULE = 'Al terminar, añade si hay datos para otro agente un objeto JSON al final entre <handoff> y </handoff>. Campos opcionales: summary (texto), outputs (objeto), decisions, constraints, knowledge, issues, questions, requests y suggestedTasks (listas de textos). Indica en requests a quién solicitas información. No incluyas secretos ni transcripciones. No declares validaciones como hechos.';

interface ReviewReport {
  status: 'unreviewed' | 'reviewing' | 'reviewed' | 'unavailable';
  messages: { seq: number; text: string; decisions: string[] }[];
  alerts: { seq: number; rule: string; detail: string; level: string; evidence: string[]; confirmed?: boolean; unverified?: number }[];
}

function emptyReview(): ReviewReport {
  return { status: 'unreviewed', messages: [], alerts: [] };
}

export interface WorkRecord {
  supervisor?: ReviewReport;
  schemaVersion: 1;
  id: string;
  runId: string;
  seq: number;
  taskId: string;
  path: string[];
  agentId: string;
  attempt: number;
  kind: 'task' | 'action' | 'artifact' | 'question' | 'decision' | 'validation' | 'review' | 'usage' | 'result' | 'issue';
  summary: string;
  status?: string;
  data?: Record<string, unknown>;
  declared?: Record<string, unknown>;
}

/** Declaraciones de un agente. Las pruebas, el estado y los archivos proceden solo de eventos. */
export function handoffOf(text: string): Record<string, unknown> | undefined {
  const match = /<handoff>([\s\S]{1,16000}?)<\/handoff>\s*$/.exec(text);
  if (!match) return;
  try {
    const raw = JSON.parse(match[1]!);
    const out: Record<string, unknown> = {};
    if (typeof raw.summary === 'string') out['summary'] = raw.summary.slice(0, 1000);
    for (const key of ['decisions', 'constraints', 'knowledge', 'issues', 'questions', 'requests', 'suggestedTasks', 'risks', 'pending']) {
      if (Array.isArray(raw[key])) out[key] = raw[key].filter((v: unknown) => typeof v === 'string').slice(0, 12).map((v: string) => v.slice(0, 500));
    }
    if (raw.outputs && typeof raw.outputs === 'object' && !Array.isArray(raw.outputs)) out['outputs'] = raw.outputs;
    return Object.keys(out).length ? redactSecrets(out) as Record<string, unknown> : undefined;
  } catch { return; }
}

export function recordsOf(events: readonly RunEvent[], tasks?: readonly { id: string; outputTypes?: Contract }[]): WorkRecord[] {
  const records: WorkRecord[] = [];
  type Actor = { agentId: string; attempt: number };
  const agents = new Map<string, Actor & { report: ReviewReport; helper?: Actor }>();
  for (const e of events) {
    if (!('nodeId' in e) || !e.nodeId) continue;
    const taskId = e.nodeId;
    const path = e.nodePath ?? [];
    const key = e.runId + ':' + pathKey(path, taskId);
    if (e.type === 'node.started') agents.delete(key);
    if (e.type === 'agent.request') {
      const current = agents.get(key);
      const actor = { agentId: e.agentId, attempt: e.attempt };
      // El verificador opera en la misma ruta. Sus acciones son propias, la entrega sigue siendo del titular.
      if (current && (e.kind === 'verify' || e.kind === 'merge')) current.helper = actor;
      else agents.set(key, { ...actor, report: emptyReview() });
    }
    const owner = agents.get(key);
    if (!owner) continue;
    const { report } = owner;
    const { agentId, attempt } = e.type === 'node.finished' || e.type.startsWith('supervisor.') ? owner : owner.helper ?? owner;
    const add = (kind: WorkRecord['kind'], summary: string, extra: Pick<WorkRecord, 'status' | 'data' | 'declared' | 'supervisor'> = {}) => {
      records.push({ schemaVersion: 1, id: e.runId + ':' + e.seq, runId: e.runId, seq: e.seq, taskId, path: [...path], agentId, attempt, kind, summary: redactString(summary.slice(0, 1500)), ...extra });
    };
    switch (e.type) {
      case 'agent.request': add('task', e.task ?? e.input.text, { data: { files: e.input.files } }); break;
      case 'tool.called': add('action', e.tool, { status: 'started' }); break;
      case 'tool.result': add('action', e.tool, { status: e.ok ? 'succeeded' : 'failed' }); break;
      case 'agent.question': add('question', e.text, { data: { questionId: e.questionId } }); break;
      case 'agent.answer': add('decision', e.text, { data: { questionId: e.questionId, automatic: !!e.auto } }); break;
      case 'file.produced': add('artifact', e.path, { data: { path: e.path, change: e.change, via: e.via, uncertain: !!e.uncertain } }); break;
      case 'check.result': add('validation', e.label, { status: e.ok ? 'passed' : 'failed', data: { checkId: e.checkId, detail: e.detail.slice(0, 800) } }); break;
      case 'supervisor.reviewing':
        report.status = 'reviewing';
        break;
      case 'supervisor.alert':
        if (e.rule === 'unchecked') report.status = 'unavailable';
        report.alerts.push({
          seq: e.seq, rule: e.rule, detail: e.detail, level: e.gravity ?? e.severity,
          evidence: e.evidence ?? [], ...(e.confirmed === undefined ? {} : { confirmed: e.confirmed }),
          ...(e.unverified ? { unverified: e.unverified } : {}),
        });
        break;
      case 'supervisor.note':
        if (e.reviewed) report.status = 'reviewed';
        else if (report.status === 'reviewing') report.status = 'unavailable';
        if (e.text.trim() || e.decided?.length) report.messages.push({ seq: e.seq, text: e.text, decisions: e.decided ?? [] });
        add('review', e.text, { data: { reviewed: !!e.reviewed, decisions: e.decided ?? [] } });
        break;
      case 'verify.result':
        add('validation', 'Verificación independiente', { status: e.met ? 'passed' : 'failed', data: { findings: e.findings } });
        delete owner.helper;
        break;
      case 'agent.usage': add('usage', 'Tokens', { data: { input: e.inputTokens, output: e.outputTokens, cache: e.cachedTokens ?? 0,
        ...(e.source ? { source: e.source } : {}) } }); break;
      case 'node.finished': {
        if (report.status === 'reviewing') report.status = 'unavailable';
        const text = e.output?.text ?? '';
        let declared = handoffOf(text);
        const schema = !path.length && e.status === 'succeeded' && tasks?.find(t => t.id === taskId)?.outputTypes;
        const missing = schema ? mismatch(schema, declared?.['outputs']) : [];
        if (missing.length) {
          declared = { ...declared, issues: ['Contrato incorrecto en outputs: ' + missing.join(', '), ...((declared?.['issues'] as string[]) ?? [])] };
        }
        add(e.status === 'failed' ? 'issue' : 'result', String(declared?.['summary'] ?? text.split('<handoff>')[0] ?? ''), { status: e.status,
          ...(e.coordinated || missing.length ? { data: { ...(missing.length ? { contractErrors: missing } : {}), ...(e.coordinated ? { coordinated: true } : {}), ...(e.privateMatch ? { privateMatch: true } : {}) } } : {}),
          ...(!e.coordinated || report.alerts.length ? { supervisor: report } : {}), ...(declared ? { declared } : {}) });
        break;
      }
    }
  }
  return redactSecrets(records) as WorkRecord[];
}

/** Conserva valores de salida íntegros o los omite. Solo se abrevia el texto descriptivo. */
function compactRecord(r: WorkRecord, budget: number): string | undefined {
  const { id, taskId, kind, supervisor, declared } = r;
  const out: Record<string, unknown> = { id, taskId, kind, truncated: true };
  let text = JSON.stringify(out);
  if (text.length > budget) return;
  const keep = (target: Record<string, unknown>, key: string, value: unknown) => {
    if (value === undefined) return false;
    const old = target[key];
    target[key] = value;
    const candidate = JSON.stringify(out);
    if (candidate.length <= budget) {
      text = candidate;
      return true;
    }
    target[key] = old;
    return false;
  };
  const clip = (s: string, n: number) => s.length <= n ? s : s.slice(0, n - 1) + '…';
  keep(out, 'agentId', r.agentId);
  keep(out, 'status', r.status);
  const alert = supervisor?.alerts.find(a => a.level === 'high') ?? supervisor?.alerts.at(-1);
  const review = { status: supervisor?.status, truncated: true };
  const reviewed = supervisor && keep(out, 'supervisor', review);
  if (reviewed && alert) {
    const { seq, level, confirmed, detail } = alert;
    if (!keep(review, 'alerts', [{ seq, level, confirmed, detail: clip(detail, 120) }])) {
      keep(review, 'alerts', [{ level, detail: clip(detail, 40) }]);
    }
  }
  const data = {};
  if (declared && keep(out, 'declared', data)) {
    const outputs = declared['outputs'];
    const fields = outputs && typeof outputs === 'object' ? Object.entries(outputs)
      .map(([key, value]) => ({ key, value, size: JSON.stringify([key, value]).length }))
      .sort((a,b) => a.size - b.size) : [];
    const selected = new Map<string, unknown>();
    const include = (max: number) => {
      for (const { key, value, size } of fields) {
        if (size > max || size > budget - text.length + 2) break;
        if (selected.has(key)) continue;
        selected.set(key, value);
        if (!keep(data, 'outputs', Object.fromEntries(selected))) selected.delete(key);
      }
    };
    include(100);
    for (const name of ['issues','questions','requests','risks','pending','constraints','decisions']) {
      const list = declared[name];
      if (Array.isArray(list) && list.length && typeof list[0] === 'string') keep(data, name, [clip(list[0], 120)]);
    }
    include(budget);
  }
  const message = supervisor?.messages.at(-1);
  if (reviewed && message) keep(review, 'messages', [{ seq: message.seq, text: clip(message.text, 140), decisions: message.decisions.slice(0, 1) }]);
  keep(out, 'attempt', r.attempt);
  if (r.path.length) keep(out, 'path', r.path);
  if (r.summary) keep(out, 'summary', clip(r.summary, Math.max(1, Math.min(180, budget - text.length - 13))));
  if (reviewed) keep(out, 'supervisor', supervisor);
  if (declared && !keep(out, 'declared', declared) && declared['outputs']) {
    const kept = (data as Record<string,unknown>)['outputs'] ?? {};
    const omitted = Object.keys(declared['outputs']).filter(k => !Object.hasOwn(kept,k)).slice(0,32);
    if (omitted.length) keep(out,'omittedOutputs',omitted);
  }
  return text;
}

/** JSON acotado. Primero, una entrega por predecesor. Con el espacio libre, los demás hechos recientes. */
export function recordContext(records: readonly WorkRecord[], max = 8000): string {
  const seen = new Set<string>();
  const owners = new Set<string>();
  const primary: WorkRecord[] = [];
  const rest: WorkRecord[] = [];
  for (const r of [...records].reverse()) {
    if (seen.has(r.id) || ['action','task','usage','review'].includes(r.kind)) continue;
    seen.add(r.id);
    const owner = r.runId + ':' + pathKey(r.path, r.taskId);
    if ((r.kind === 'result' || r.kind === 'issue') && !owners.has(owner)) {
      owners.add(owner);
      primary.push(r);
    } else rest.push(r);
  }
  const entries = new Map<string, string>();
  let left = max - 1; // Cada entrada paga su coma. La última cubre el corchete de cierre.
  const add = (r: WorkRecord, full: string, budget: number) => {
    const text = full.length <= budget ? full : compactRecord(r, budget);
    if (!text) return;
    entries.set(r.id, text);
    left -= text.length + 1;
  };
  // Las entregas pequeñas liberan su excedente para las más largas.
  const deliveries = primary.map(r => ({ r, full: JSON.stringify(r) })).sort((a,b) => a.full.length - b.full.length);
  for (const [i, { r, full }] of deliveries.entries()) add(r, full, Math.floor(left / (deliveries.length - i)) - 1);
  for (const r of rest) {
    if (left < 20) break;
    add(r, JSON.stringify(r), left - 1);
  }
  return '[' + [...seen].reverse().flatMap(id => entries.get(id) ?? []).join(',') + ']';
}
