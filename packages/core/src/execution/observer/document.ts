import { slugify } from '../../shared';
import { FINDING_TYPES, type Finding, type FindingEvidence, type FindingSeverity, type FindingState, type FindingType, type ObservationDoc } from './types';

export const FINDING_TYPE_NAMES: Record<FindingType, string> = { app: 'La aplicación', diagram: 'El diagrama', agent: 'Los agentes', project: 'El proyecto' };
export const FINDING_SEVERITY_NAMES: Record<FindingSeverity, string> = { high: 'Alta', medium: 'Media', low: 'Baja' };
export const FINDING_STATE_NAMES: Record<FindingState, string> = { pending: 'Pendiente', fixed: 'Corregido', dismissed: 'Descartado' };

/** `<fecha>-<diagrama>-<id corto>`, sin extensión [R105.12]. */
export function observationsName(doc: Pick<ObservationDoc, 'runId' | 'diagramName' | 'startedAt'>): string {
  return `${doc.startedAt.slice(0, 10)}-${slugify(doc.diagramName, new Set(), 'diagrama')}-${doc.runId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}`;
}

const line = (s: string) => s.replace(/\s+/g, ' ').trim();
const cell = (s: string) => line(s).replace(/\|/g, '\\|');

function evidenceLine(e: FindingEvidence): string {
  const what = e.file ? `\`${e.file}${e.line ? `:${e.line}` : ''}\`${e.quote ? `: «${line(e.quote)}»` : ''}` : `evento ${e.seq}${e.step ? ` (paso ${e.step})` : ''}`;
  return `- ${what}${e.note ? ` — ${line(e.note)}` : ''}${e.ok ? '' : ' (no comprobada)'}`;
}

/** Un hallazgo como texto: en el documento y al copiarlo [R105.12][R105.17]. */
export function findingMarkdown(f: Finding, level = '###'): string {
  const part = (name: string, text?: string) => (text?.trim() ? [`**${name}:** ${text.trim()}`] : []);
  return [
    `${level} ${f.id} · ${line(f.title)}`,
    `Gravedad: ${FINDING_SEVERITY_NAMES[f.severity].toLowerCase()} · Tipo: ${FINDING_TYPE_NAMES[f.type].toLowerCase()} · Estado: ${FINDING_STATE_NAMES[f.state].toLowerCase()}${f.confirmed ? '' : ' · **Sin confirmar**'}`,
    ...part('Qué pasa', f.what),
    ...part('Efecto', f.effect),
    ...part('Causa', f.cause),
    ...part('Arreglo propuesto', f.fix),
    ...part('Cómo comprobarlo', f.check),
    ...(f.before ? [`**Visto antes:** va en ${f.before.times} ejecuciones de este diagrama; la anterior, en \`${f.before.document}\`.`] : []),
    ...(f.evidence.length > 0 ? [`**Pruebas:**\n\n${f.evidence.map(evidenceLine).join('\n')}`] : []),
    ...part('Nota', f.note),
  ].join('\n\n');
}

/** El `.md` de una ejecución [R105.12]. */
export function observationsMarkdown(doc: ObservationDoc): string {
  const out = [
    `# Observaciones · ${line(doc.diagramName)}`,
    [
      `- **Ejecución:** ${doc.runId}`,
      `- **Empezó:** ${doc.startedAt}`,
      doc.finishedAt ? `- **Terminó:** ${doc.finishedAt}${doc.status ? ` (${doc.status})` : ''}` : '- **Sigue en marcha.**',
      `- **Consultas del Observador:** ${doc.consults} de ${doc.maxConsults}`,
      ...(doc.skipped.length > 0 ? [`- **Consultas que no se hicieron:** ${doc.skipped.length}`] : []),
    ].join('\n'),
  ];
  if (doc.findings.length === 0) {
    out.push(doc.consults === 0 ? 'Todavía no se ha revisado nada.' : 'No se ha encontrado ningún fallo ni mejora.');
    return `${out.join('\n\n')}\n`;
  }
  const rows = doc.findings.map((f) => `| ${f.id} | ${cell(f.title)}${f.confirmed ? '' : ' (sin confirmar)'} | ${FINDING_SEVERITY_NAMES[f.severity]} | ${FINDING_TYPE_NAMES[f.type]} | ${FINDING_STATE_NAMES[f.state]} |`);
  out.push('## Resumen', ['| Nº | Hallazgo | Gravedad | Tipo | Estado |', '|---|---|---|---|---|', ...rows].join('\n'));
  for (const type of FINDING_TYPES) {
    const list = doc.findings.filter((f) => f.confirmed && f.type === type);
    if (list.length > 0) out.push(`## ${FINDING_TYPE_NAMES[type]}`, ...list.map((f) => findingMarkdown(f)));
  }
  const loose = doc.findings.filter((f) => !f.confirmed);
  if (loose.length > 0) out.push('## Sin confirmar', 'La aplicación no ha podido comprobar sus pruebas: míralos con cuidado.', ...loose.map((f) => findingMarkdown(f)));
  return `${out.join('\n\n')}\n`;
}
