import { redactSecrets } from '../../shared';
import type { RunEvent } from '../events';
import { pathKey } from '../replay';
import type { Finding, FindingChange, FindingEvidence, FindingState, ObservationDoc, ReportedEvidence, ReportedFinding } from './types';

const MAX_FINDINGS = 100;
const MAX_EVIDENCE = 40;
/** Una cita más corta está en cualquier archivo: no demuestra nada. */
const MIN_QUOTE = 8;

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** El mismo hallazgo, aunque cambien los acentos, las mayúsculas o la puntuación del título. */
const keyOf = (f: Pick<Finding, 'type' | 'title'>) =>
  `${f.type}|${flat(
    f.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' '),
  )}`;

/** La línea en la que está la cita, la más cercana a la que se dijo, o `undefined` si no está en el archivo [R105.10]. */
export function quoteLine(text: string, quote: string, near = 1): number | undefined {
  const wanted = flat(quote);
  if (wanted.length < MIN_QUOTE) return undefined;
  const lines = text.split(/\r?\n/);
  const span = quote.trim().split(/\r?\n/).length;
  let best: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    if (!flat(lines.slice(i, i + span).join(' ')).includes(wanted)) continue;
    if (best === undefined || Math.abs(i + 1 - near) < Math.abs(best - near)) best = i + 1;
  }
  return best;
}

const aboutEvent = (e: RunEvent) => ('rule' in e ? `${e.type}:${e.rule}` : 'tool' in e && e.tool ? `${e.type}:${e.tool}` : e.type);

/** Comprueba cada prueba: que el evento es de esta ejecución, o que la cita está en el archivo [R105.10]. */
export function checkEvidence(list: readonly ReportedEvidence[], events: readonly RunEvent[], read: (file: string) => Promise<string | undefined>): Promise<FindingEvidence[]> {
  const bySeq = new Map(events.map((e) => [e.seq, e]));
  return Promise.all(
    list.slice(0, MAX_EVIDENCE).map(async (x): Promise<FindingEvidence> => {
      const note = x.note ? { note: x.note } : {};
      if ('seq' in x) {
        const e = bySeq.get(x.seq);
        const step = e && 'nodeId' in e && e.nodeId !== undefined ? pathKey(e.nodePath, e.nodeId) : undefined;
        return { ok: e !== undefined, about: e ? aboutEvent(e) : 'event', seq: x.seq, ...(step ? { step } : {}), ...note };
      }
      const file = x.file.replace(/\\/g, '/');
      const text = await read(x.file).catch(() => undefined);
      const line = text === undefined ? undefined : quoteLine(text, x.quote, x.line);
      const shown = line ?? x.line;
      return { ok: line !== undefined, about: file, file, quote: x.quote, ...(shown !== undefined ? { line: shown } : {}), ...note };
    }),
  );
}

const sameEvidence = (a: FindingEvidence, b: FindingEvidence) => a.seq === b.seq && a.file === b.file && a.quote === b.quote;
/** Las de antes y las nuevas; una que no se pudo comprobar y ahora sí, cuenta como comprobada. */
function joinEvidence(a: readonly FindingEvidence[], b: readonly FindingEvidence[]): FindingEvidence[] {
  const out = [...a];
  for (const x of b) {
    const i = out.findIndex((y) => sameEvidence(x, y));
    if (i < 0) out.push(x);
    else if (x.ok && !out[i]!.ok) out[i] = x;
  }
  return out.slice(0, MAX_EVIDENCE);
}

/** Sin ninguna prueba válida queda «Sin confirmar» y su gravedad no pasa de baja [R105.10]. */
const settle = (f: Finding): Finding => {
  const confirmed = f.evidence.some((e) => e.ok);
  return { ...f, confirmed, severity: confirmed ? f.severity : 'low' };
};

export interface MergeInput {
  doc: ObservationDoc;
  reported: readonly (Omit<ReportedFinding, 'evidence'> & { evidence: FindingEvidence[] })[];
  retire: readonly string[];
  /** Documentos de otras ejecuciones del proyecto, del más nuevo al más antiguo, con su archivo. */
  others: readonly { doc: ObservationDoc; file: string }[];
  now: string;
}

/** Mete en el documento lo que dijo el Observador, sin repetir ni tocar lo que decidió la persona [R105.13][R105.14]. */
export function mergeFindings({ doc, reported, retire, others, now }: MergeInput): { doc: ObservationDoc; changes: FindingChange[] } {
  const findings = [...doc.findings];
  const changes: FindingChange[] = [];
  let next = doc.next;
  for (const { id, evidence, ...body } of reported) {
    const key = keyOf(body);
    const i = findings.findIndex((f) => f.state !== 'dismissed' && ((id !== undefined && f.id === id) || keyOf(f) === key));
    const old = findings[i];
    if (old) {
      const updated = settle({ ...old, ...body, evidence: joinEvidence(old.evidence, evidence) });
      if (JSON.stringify(updated) === JSON.stringify(old)) continue;
      findings[i] = { ...updated, updatedAt: now };
      changes.push({ action: 'updated', finding: findings[i] });
      continue;
    }
    // Uno descartado no vuelve, salvo con pruebas de otro tipo [R105.14].
    const dismissed = [...findings.filter((f) => f.id === id || keyOf(f) === key), ...others.flatMap((o) => o.doc.findings.filter((f) => keyOf(f) === key))].filter((f) => f.state === 'dismissed');
    const known = new Set(dismissed.flatMap((f) => f.evidence.map((e) => e.about)));
    if (dismissed.length > 0 && !evidence.some((e) => e.ok && !known.has(e.about))) continue;
    if (findings.length >= MAX_FINDINGS) break;
    const earlier = others.filter((o) => o.doc.diagramId === doc.diagramId && o.doc.findings.some((f) => f.state === 'pending' && keyOf(f) === key));
    const before = earlier[0] ? { before: { times: earlier.length + 1, runId: earlier[0].doc.runId, document: earlier[0].file } } : {};
    const created = settle({ ...body, id: `H${next++}`, evidence: joinEvidence([], evidence), confirmed: false, state: 'pending', at: now, updatedAt: now, ...before });
    findings.push(created);
    changes.push({ action: 'added', finding: created });
  }
  for (const id of retire) {
    const i = findings.findIndex((f) => f.id === id);
    const f = findings[i];
    // Lo que la persona ya miró no desaparece.
    if (!f || f.state !== 'pending' || f.note) continue;
    findings.splice(i, 1);
    changes.push({ action: 'retired', finding: f });
  }
  return { doc: redactSecrets({ ...doc, findings, next }) as ObservationDoc, changes: redactSecrets(changes) as FindingChange[] };
}

/** La persona cambia el estado o la nota de un hallazgo [R105.14]; `undefined` si no existe. */
export function decideFinding(doc: ObservationDoc, id: string, change: { state?: FindingState; note?: string }): ObservationDoc | undefined {
  if (!doc.findings.some((f) => f.id === id)) return undefined;
  const findings = doc.findings.map((f) => {
    if (f.id !== id) return f;
    const { note: oldNote, ...rest } = f;
    const note = (change.note ?? oldNote ?? '').trim().slice(0, 2000);
    return { ...rest, ...(change.state ? { state: change.state } : {}), ...(note ? { note } : {}) };
  });
  return redactSecrets({ ...doc, findings }) as ObservationDoc;
}
