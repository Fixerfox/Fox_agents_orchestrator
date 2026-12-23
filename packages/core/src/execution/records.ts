import { redactSecrets, redactString } from '../shared';
import type { RunEvent } from './events';
import { pathKey } from './replay';

export const HANDOFF_RULE = 'Al terminar, añade si hay datos para otro agente un objeto JSON al final entre <handoff> y </handoff>. Campos opcionales: summary (texto), outputs (objeto), decisions, constraints, knowledge, issues, questions, requests y suggestedTasks (listas de textos). Indica en requests a quién solicitas información. No incluyas secretos ni transcripciones. No declares validaciones como hechos.';

export interface WorkRecord {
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
    for (const key of ['decisions', 'constraints', 'knowledge', 'issues', 'questions', 'requests', 'suggestedTasks']) {
      if (Array.isArray(raw[key])) out[key] = raw[key].filter((v: unknown) => typeof v === 'string').slice(0, 12).map((v: string) => v.slice(0, 500));
    }
    if (raw.outputs && typeof raw.outputs === 'object' && !Array.isArray(raw.outputs)) out['outputs'] = raw.outputs;
    return Object.keys(out).length ? redactSecrets(out) as Record<string, unknown> : undefined;
  } catch { return; }
}

export function recordsOf(events: readonly RunEvent[]): WorkRecord[] {
  const records: WorkRecord[] = [];
  const agents = new Map<string, { agentId: string; attempt: number }>();
  for (const e of events) {
    if (!('nodeId' in e) || !e.nodeId) continue;
    const taskId = e.nodeId;
    const path = e.nodePath ?? [];
    const key = pathKey(path, taskId);
    if (e.type === 'node.started') agents.delete(key);
    if (e.type === 'agent.request') agents.set(key, { agentId: e.agentId, attempt: e.attempt });
    const owner = agents.get(key);
    if (!owner) continue;
    const add = (kind: WorkRecord['kind'], summary: string, extra: Pick<WorkRecord, 'status' | 'data' | 'declared'> = {}) => {
      records.push({ schemaVersion: 1, id: e.runId + ':' + e.seq, runId: e.runId, seq: e.seq, taskId, path: [...path], ...owner, kind, summary: redactString(summary.slice(0, 1500)), ...extra });
    };
    switch (e.type) {
      case 'agent.request': add('task', e.task ?? e.input.text, { data: { files: e.input.files } }); break;
      case 'tool.called': add('action', e.tool, { status: 'started' }); break;
      case 'tool.result': add('action', e.tool, { status: e.ok ? 'succeeded' : 'failed' }); break;
      case 'agent.question': add('question', e.text, { data: { questionId: e.questionId } }); break;
      case 'agent.answer': add('decision', e.text, { data: { questionId: e.questionId, automatic: !!e.auto } }); break;
      case 'file.produced': add('artifact', e.path, { data: { path: e.path, change: e.change, via: e.via, uncertain: !!e.uncertain } }); break;
      case 'check.result': add('validation', e.label, { status: e.ok ? 'passed' : 'failed', data: { checkId: e.checkId, detail: e.detail.slice(0, 800) } }); break;
      case 'supervisor.note': add('review', e.text, { data: { reviewed: !!e.reviewed, decisions: e.decided ?? [] } }); break;
      case 'agent.usage': add('usage', 'Tokens', { data: { input: e.inputTokens, output: e.outputTokens, cache: e.cachedTokens ?? 0 } }); break;
      case 'node.finished': {
        const text = e.output?.text ?? '';
        const declared = handoffOf(text);
        add(e.status === 'failed' ? 'issue' : 'result', String(declared?.['summary'] ?? text.split('<handoff>')[0] ?? ''), { status: e.status, ...(declared ? { declared } : {}) });
        break;
      }
    }
  }
  return redactSecrets(records) as WorkRecord[];
}

/** JSON completo y acotado. Al recortar se conserva la referencia al registro original. */
export function recordContext(records: readonly WorkRecord[], max = 8000): string {
  const seen = new Set<string>();
  const entries: string[] = [];
  let left = max - 2;
  for (const r of [...records].reverse()) {
    if (seen.has(r.id) || ['action','task','usage'].includes(r.kind)) continue;
    seen.add(r.id);
    let text = JSON.stringify(r);
    if (text.length > left) text = JSON.stringify({ id: r.id, taskId: r.taskId, kind: r.kind, status: r.status, summary: r.summary.slice(0, 240) });
    if (text.length + 1 > left) continue;
    entries.unshift(text);
    left -= text.length + 1;
  }
  return '[' + entries.join(',') + ']';
}
