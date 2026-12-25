import { exactAggregate } from '../aggregate';
import type { RunEvent } from '../events';
import type { TeamTask } from '../team';
import { handoffOf } from '../records';

export interface PartialReview { task: TeamTask; goal: string; parallelTasks?: TeamTask[]; contracted?: true; matchesPrivate?: (node: string, agent: string, text: string) => boolean }

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function arithmetic(task: TeamTask, goal: string, outputs: Record<string, unknown>, text: string) {
  if (task.dependsOn.length || (task.received && task.received !== '[]') || Object.keys(outputs).length !== 1) return;
  const match = /^(?:calcula\s+)?(-?\d{1,9})\s*([+*×/-])\s*(-?\d{1,9})[.?]?$/i.exec(goal.trim());
  if (task.task.trim() !== goal.trim()) return;
  if (!match) {
    const aggregate = exactAggregate(goal);
    if (aggregate && exactDelivery(aggregate.value, outputs, text)) return aggregate.detail;
    return;
  }
  const a = Number(match[1]), b = Number(match[3]);
  const value = match[2] === '+' ? a + b : match[2] === '-' ? a - b : match[2] === '/' ? a / b : a * b;
  if (exactDelivery(value, outputs, text)) return a + ' ' + match[2] + ' ' + b + ' = ' + value;
}

function exactDelivery(value: number, outputs: Record<string, unknown>, text: string) {
  if (!Number.isSafeInteger(value) || (outputs['result'] ?? outputs['resultado']) !== value ||
      text.split('<handoff>')[0]!.trim() !== String(value)) return;
  const raw = /^-?\d+\s*<handoff>(.*?)<\/handoff>$/s.exec(text.trim());
  if (!raw || Object.keys(JSON.parse(raw[1]!)).length !== 1) return;
  return true;
}

function projection(task: TeamTask, goal: string, outputs: Record<string, unknown>, text: string) {
  const match = /^devuelve solo los campos ([a-z]\w*(?:,\s*[a-z]\w*){1,15}) en JSON$/i.exec(goal.trim());
  if (!match || task.task.trim() !== goal.trim() || task.dependsOn.length !== 1) return;
  const fields = match[1]!.split(/,\s*/);
  if (new Set(fields).size !== fields.length || Object.keys(outputs).length !== fields.length) return;
  const records = JSON.parse(task.received ?? '[]');
  if (!Array.isArray(records) || records.some(r => r.taskId !== task.dependsOn[0] ||
      !['task', 'usage', 'review', 'result'].includes(r.kind) || r.status === 'failed')) return;
  const results = records.filter(r => r.kind === 'result');
  if (results.length !== 1) return;
  const source = results[0];
  const review = source?.supervisor;
  const data = source?.declared?.outputs;
  if (source?.kind !== 'result' || source.status !== 'succeeded' || source.taskId !== task.dependsOn[0] ||
      !object(data) || review?.status !== 'reviewed' || review.alerts?.length !== 0 ||
      !Array.isArray(review.messages) || !review.messages.length || review.messages.some((m: { text: string }) => /sin verificar|pendiente|no se pudo/i.test(m.text)) ||
      ['issues', 'questions', 'requests'].some(k => source.declared[k]?.length)) return;
  for (const key of fields) {
    const value = data[key];
    if (!Object.hasOwn(data, key) || !Object.hasOwn(outputs, key) || value !== outputs[key] ||
        !(Number.isSafeInteger(value) || typeof value === 'boolean' || (typeof value === 'string' && value.length <= 256))) return;
  }
  const visible = JSON.stringify(outputs);
  const marker = text.indexOf('<handoff>');
  if (marker < 0 || text.slice(0, marker).trim() !== visible ||
      text.slice(marker).trim() !== '<handoff>' + JSON.stringify({ outputs }) + '</handoff>') return;
  return fields.length + ' campos cotejados con el resultado revisado';
}

function transfer(task: TeamTask, goal: string, outputs: Record<string, unknown>, text: string) {
  const field = /^devuelve solo el campo ([a-zA-Z]\w*)$/i.exec(goal.trim())?.[1];
  if (!field || task.task.trim() !== goal.trim() || task.dependsOn.length !== 1 || Object.keys(outputs).length !== 1) return;
  const records = JSON.parse(task.received ?? '[]');
  if (!Array.isArray(records) || records.length !== 1) return;
  const r = records[0];
  if (r.kind !== 'result' || r.status !== 'succeeded' || r.taskId !== task.dependsOn[0] ||
      r.supervisor?.status !== 'reviewed' || r.supervisor.alerts?.length !== 0 ||
      r.supervisor.messages?.some((m: { text: string }) => /sin verificar/i.test(m.text))) return;
  const value = r.declared?.outputs?.[field];
  if (Number.isSafeInteger(value) && outputs[field] === value && exactDelivery(value, { result: value }, text))
    return 'campo entero cotejado con la entrega revisada';
}

function product(task: TeamTask, goal: string, outputs: Record<string, unknown>, text: string) {
  const match = /(?:^|\s)(\d{1,9})\s*(?:€|euros?)\s+(?:por unidad|cada una)\b/i.exec(goal);
  if (!match || goal.match(/\d+/g)?.length !== 1 || /descuento|recargo|redonde|comisi[oó]n|envío|iva\b|impuestos/i.test(goal)) return;
  const records: unknown = JSON.parse(task.received ?? '[]');
  if (!Array.isArray(records) || records.length !== 1) return;
  if (task.dependsOn.some(id => id !== records[0]?.taskId)) return;
  const data: unknown = records[0]?.declared?.outputs;
  if (!object(data) || Object.keys(data).length !== 1) return;
  const units = data['unidades'] ?? data['quantity'];
  if (typeof units !== 'number' || !Number.isSafeInteger(units) || units < 0) return;
  const price = Number(match[1]);
  const total = units * price;
  if (!Number.isSafeInteger(total)) return;
  let found = false;
  for (const [k,v] of Object.entries(outputs)) {
    if (/^total(?:_?sin_?impuestos)?(?:_?eur)?$/i.test(k) && v === total) found = true;
    else if (/^(?:moneda|currency)$/i.test(k) && (v === 'EUR' || v === '€')) continue;
    else if (/^(?:unidades|quantity)$/i.test(k) && v === units) continue;
    else if (/^(?:precio|price)(?:_?unitario|_?por_?unidad)?(?:_?eur)?$/i.test(k) && v === price) continue;
    else return;
  }
  const numbers = text.split('<handoff>')[0]!.match(/-?\d+(?:[.,]\d+)?/g)?.map(Number) ?? [];
  if (found && numbers.includes(total) && numbers.every(n => [price, units, total].includes(n))) return units + ' × ' + price + ' = ' + total + ' €';
}

/** Evidencia adicional para una entrega parcial. Nunca sustituye la revisión del agente. */
export class PartialProof {
  private invalid = false;
  private requests = 0;
  private tool?: string;
  private data?: string;
  private proof?: string;
  constructor(private readonly input: PartialReview) {}

  canVerifyTogether(text: string) {
    const { task, contracted } = this.input;
    if (this.invalid || this.requests !== 1 || this.tool || task.profile?.permission !== 'readonly' ||
        task.difficulty === 'complex' || task.retryOf || task.reviewOf || task.parent || task.temporary ||
        task.requiredMcp || (task.dependsOn.length && !contracted) || !text || text.length > 3000) return false;
    const declared = handoffOf(text);
    const outputs = declared?.['outputs'];
    return object(outputs) && Object.keys(outputs).length > 0 &&
      !['issues','requests','questions'].some(k => Array.isArray(declared?.[k]) && declared[k].length);
  }

  risk() {
    const { task } = this.input;
    if (this.invalid || task.retryOf || task.reviewOf || task.difficulty === 'complex' ||
        task.temporary || task.parent || task.profile?.permission !== 'readonly' || task.dependsOn.length > 1) return 'high';
    if (task.requiredMcp || task.dependsOn.length || task.difficulty !== 'simple') return 'standard';
    return 'low';
  }

  observe(e: RunEvent) {
    switch (e.type) {
      case 'agent.request':
        if (++this.requests !== 1 || e.nodeId !== this.input.task.id || e.attempt !== 1) this.invalid = true;
        break;
      case 'tool.called':
        if (this.tool || !this.input.task.requiredMcp || !e.tool.startsWith('mcp__' + this.input.task.requiredMcp + '__') ||
          !/^(?:consulta[r]?|listar|get|read|list|fetch)(?:_|$)/i.test(e.tool.split('__').at(-1)!)) this.invalid = true;
        this.tool = e.tool;
        break;
      case 'tool.result':
        if (!e.ok || !e.output || e.tool !== this.tool || this.data !== undefined || e.output.length > 2000) this.invalid = true;
        else this.data = e.output;
        break;
      case 'tool.media': case 'file.produced': case 'file.partial': case 'error': case 'agent.question':
      case 'agent.answer': case 'check.result': case 'verify.result': case 'supervisor.alert':
        this.invalid = true;
    }
  }

  reviewed(text: string) {
    const { task, goal } = this.input;
    if (this.risk() === 'high' || this.requests !== 1) return;
    try {
      const handoff = handoffOf(text);
      if (['issues', 'questions', 'requests'].some(k => Array.isArray(handoff?.[k]) && handoff[k].length)) {
        this.invalid = true;
        return;
      }
      const out = handoff?.['outputs'];
      if (!object(out) || !Object.keys(out).length) return;
      if (this.risk() === 'low' && !this.tool && (!task.received || task.received === '[]') &&
          task.task.trim() === goal.trim() && goal.length <= 1500) {
        const json = JSON.stringify(out);
        const requested = /^devuelve (?:solo )?(?:este )?JSON\s*:?\s*(\{.*\})$/i.exec(goal.trim());
        const fields = /^devuelve (?:solo )?(?:un )?JSON con (?:las claves|los campos) ([a-z]\w*(?:,\s*[a-z]\w*){0,15})$/i
          .exec(goal.trim())?.[1]?.split(/,\s*/);
        const exactFields = fields && fields.length === Object.keys(out).length && new Set(fields).size === fields.length &&
          fields.every(k => Object.hasOwn(out, k) && ['number', 'boolean', 'string'].includes(typeof out[k]));
        if ((requested?.[1] === json || exactFields) && text.trim() === json + ' <handoff>' + JSON.stringify({ outputs: out }) + '</handoff>') {
          this.proof = exactFields ? 'riesgo bajo, claves y entrega JSON cotejadas' : 'riesgo bajo, contrato JSON idéntico al solicitado';
          return;
        }
      }
      if (!task.requiredMcp && !this.tool) this.proof = arithmetic(task, goal, out, text) ?? projection(task, goal, out, text) ?? transfer(task, goal, out, text) ?? product(task, goal, out, text);
      else if (!task.dependsOn.length && this.data && (!task.received || task.received === '[]')) {
        const source: unknown = JSON.parse(this.data);
        if (object(source) && Object.keys(source).length === Object.keys(out).length &&
            Object.entries(source).every(([k,v]) => Object.hasOwn(out, k) && ['string','number','boolean'].includes(typeof v) && out[k] === v))
          this.proof = 'campos cotejados con la respuesta de ' + this.tool;
      }
    } catch { this.invalid = true; }
  }

  result() { return this.invalid ? undefined : this.proof; }
}

/** Una tanda conjunta solo acredita los dos resultados exactos que recibió el verificador. */
export class ParallelProof {
  private readonly proofs = new Map<string, PartialProof>();
  private readonly approvals = new Map<string, { text: string; evidence: string; finished: boolean }>();

  constructor(partial?: PartialReview) {
    if (partial?.parallelTasks?.length === 2) {
      for (const task of partial.parallelTasks) this.proofs.set(task.id, new PartialProof({ task, goal: partial.goal }));
    }
  }

  get(id: string) { return this.proofs.get(id); }

  observe(e: RunEvent) {
    if (!this.proofs.size) return;
    if ('nodeId' in e && e.nodeId && this.proofs.has(e.nodeId)) {
      this.proofs.get(e.nodeId)!.observe(e);
      if (e.type === 'node.finished') {
        const approval = this.approvals.get(e.nodeId);
        if (approval) approval.finished = e.status === 'succeeded' && e.output?.text === approval.text && !e.output.files?.length;
      }
    } else for (const proof of this.proofs.values()) proof.observe(e);
  }

  approve(id: string, text: string, evidence: string) {
    if (this.get(id)?.canVerifyTogether(text)) this.approvals.set(id, { text, evidence, finished: false });
  }

  result() {
    const pair = [...this.approvals.entries()];
    if (pair.length === 2 && pair.every(([id, a]) => a.finished && a.evidence && a.evidence === pair[0]![1].evidence &&
        this.get(id)?.canVerifyTogether(a.text))) return pair[0]![1].evidence;
  }
}
