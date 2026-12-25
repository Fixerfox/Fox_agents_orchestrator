import type { SupervisorReview } from '@orquestador/core';
import { askOnce, extractJson, type OnceArgs } from './once';

type Reply = Awaited<ReturnType<typeof askOnce>> & { verification?: Record<string, unknown> };
type ReviewArgs = OnceArgs & { verifySystem?: string };
type Batch = NonNullable<SupervisorReview['batch']>;
interface Job { batch: Batch; args: ReviewArgs; resolve: (value: Promise<Reply> | Reply) => void; reject: (error: unknown) => void }
const pending = new WeakMap<object, { job: Job; clear: () => void }>();
const closed = new WeakSet<object>();

async function joint(first: Job, second: Job) {
  const jobs = [first, second];
  const signal = AbortSignal.any(jobs.map(j => j.args.signal!));
  const split = '</datos>\n\nResponde ';
  const items = jobs.map(j => j.batch.id + '\n' + j.args.prompt.split(split)[0] + '</datos>').join('\n');
  const verify = first.args.verifySystem && second.args.verifySystem;
  const reply = await askOnce({ ...first.args, signal,
    system: first.args.system + '\nEvalúa cada bloque por separado. Nunca uses evidencia de otro paso. Devuelve únicamente el objeto conjunto solicitado.' + (verify ? '\nDespués verifica la tanda completa. ' + verify : ''),
    prompt: items + '\nResponde {"reviews":[{"id":"id del paso","verdict":...}]} con ambos ids. Cada verdict sigue este formato: ' + first.args.prompt.split(split).at(-1) +
      (verify ? '\nAñade en la raíz, junto a reviews, "tanda":{"met":true|false,"evidence":{"id de cada paso":"contraste concreto de ese resultado con lo pedido"},"missing":"","forPerson":""}. Exige los dos resultados y contrasta su compatibilidad.' : ''),
  });
  if (reply.usage) first.batch.charge(reply.usage);
  signal.throwIfAborted();
  const result = extractJson(reply.text);
  const rows = result?.['reviews'];
  const round = result?.['tanda'] as Record<string,unknown> | undefined;
  const evidence = round?.['evidence'] as Record<string,unknown> | undefined;
  const complete = verify && round?.['met'] === true && evidence && Object.keys(evidence).length === 2 &&
    jobs.every(j => typeof evidence[j.batch.id] === 'string' && String(evidence[j.batch.id]).trim());
  const verification = complete ? { ...round, evidence: jobs.map(j => j.batch.id + ': ' + evidence![j.batch.id]).join(' · ') } : undefined;
  const answers = jobs.map(j => Array.isArray(rows) && rows.length === 2 ? rows.find(r => r?.id === j.batch.id)?.verdict : undefined);
  const valid = answers.every(v => typeof v?.ok === 'boolean' && typeof v.summary === 'string' && v.summary.trim());
  jobs.forEach((j, i) => j.resolve(valid ? { text: JSON.stringify(answers[i]), ms: reply.ms, ...(verification ? { verification } : {}) } : askOnce(j.args)));
}

export function reviewOnce(batch: Batch | undefined, args: ReviewArgs): Promise<Reply> {
  if (!batch || !args.signal || closed.has(batch.scope)) return askOnce(args);
  const { scope } = batch;
  const signal = args.signal;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const job = { batch, args, resolve, reject };
    const prior = pending.get(scope);
    if (prior) {
      prior.clear();
      const other = prior.job;
      if (other.batch.id === batch.id || other.args.query !== args.query || other.args.apiKey !== args.apiKey ||
          other.args.cwd !== args.cwd || JSON.stringify(other.args.settings) !== JSON.stringify(args.settings)) {
        other.resolve(askOnce(other.args));
        resolve(askOnce(args));
      } else void joint(other, job).catch(e => { other.reject(e); reject(e); });
      return;
    }
    const clear = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      pending.delete(scope);
      closed.add(scope);
    };
    const abort = () => { clear(); reject(signal.reason); };
    const timer = setTimeout(() => { clear(); resolve(askOnce(args)); }, 3000);
    pending.set(scope, { job, clear });
    signal.addEventListener('abort', abort, { once: true });
  });
}
