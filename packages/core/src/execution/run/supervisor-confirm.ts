import type { ConfirmVerdict, SupervisorVerdict } from '../adapter';
import { withinDeclared } from '../text/split';

/** Lo que se pasa a la pasada de confirmación: cada problema con su evidencia, o el motivo si no los hay [R110.4]. */
export function claimsOf(v: SupervisorVerdict): { text: string; evidence: string }[] {
  const problems = (v.problems ?? []).filter((p) => p.text.trim() !== '');
  if (problems.length > 0) return problems;
  return v.reason.trim() ? [{ text: v.reason.trim(), evidence: '' }] : [];
}

/**
 * El veredicto tras confirmar [R110.4]: se quedan los problemas confirmados con su archivo y línea; los que no se
 * pudieron comprobar pasan a «sin verificar», y los desmentidos se caen. Sin ninguno confirmado, el paso está bien.
 */
export function confirmedVerdict(v: SupervisorVerdict, c: ConfirmVerdict): SupervisorVerdict {
  const unverified = [...(v.unverified ?? []), ...c.unverified];
  if (c.confirmed.length === 0) {
    const rest: SupervisorVerdict = { ...v, ok: true, reason: '', severity: 'none' };
    delete rest.problems;
    return { ...rest, ...(unverified.length > 0 ? { unverified } : {}) };
  }
  const reason = c.confirmed.length === claimsOf(v).length && v.reason.trim() ? v.reason : c.confirmed.map((p) => p.text).join(' ');
  return { ...v, reason, problems: c.confirmed.map((p) => ({ text: p.text, evidence: p.where })), ...(unverified.length > 0 ? { unverified } : {}) };
}

/** Lo que va a la pregunta: el motivo y dónde se confirmó; lo «sin verificar» no va [R110.3][R110.7]. */
export function questionText(v: SupervisorVerdict, confirmed: boolean | undefined): string {
  const reason = v.reason || v.problems?.[0]?.text || 'Lo hecho no corresponde a lo pedido.';
  if (!confirmed) return reason;
  const where = (v.problems ?? []).map((p) => p.evidence).filter(Boolean).slice(0, 3);
  return where.length > 0 ? `${reason} (comprobado en ${where.join(', ')})` : reason;
}

/** La evidencia de la alerta: lo confirmado y lo que quedó sin verificar [R110.7]. */
export function alertEvidence(problems: readonly { text: string; evidence: string }[], unverified: readonly string[]): string[] {
  return [...problems.filter((p) => p.evidence.trim() !== '').map((p) => `${p.text} — ${p.evidence}`), ...unverified.map((u) => `Sin verificar: ${u}`)];
}

/** La nota del paso con lo que quedó sin verificar y lo ajeno que no llega a aviso [R110.3][R110.8]. */
export function noteText(summary: string, unverified: readonly string[], minorOutOfScope?: string): string {
  return [summary.trim(), ...(unverified.length > 0 ? [`Sin verificar: ${unverified.slice(0, 5).join('; ')}`] : []), ...(minorOutOfScope ? [`Además: ${minorOutOfScope}`] : [])].filter(Boolean).join('\n');
}

/** Lo que otros pasos declararon (R60.16) o crearon antes: pisarlo es meterse en lo suyo [R110.9]. */
export interface OthersWork {
  created: ReadonlyMap<string, string>;
  declared: ReadonlyMap<string, readonly string[]>;
}

/**
 * Cómo se trata lo que salió de lo pedido [R110.8][R110.9]: aviso si toca archivos de otro paso; aviso informativo si
 * tiene peso; si no, a la nota. Un motor que no dice archivos ni peso sigue avisando como antes.
 */
export function outOfScopeLevel(v: SupervisorVerdict, step: string, others: OthersWork): 'warning' | 'info' | 'note' | undefined {
  if (!v.outOfScope) return undefined;
  const files = v.outOfScopeFiles ?? [];
  const theirs = files.some((f) => {
    const by = others.created.get(f);
    if (by !== undefined && by !== step) return true;
    return [...others.declared].some(([k, d]) => k !== step && withinDeclared(f, d));
  });
  if (theirs) return 'warning';
  if (v.outOfScopeHeavy === undefined && v.outOfScopeFiles === undefined) return 'warning';
  return v.outOfScopeHeavy ? 'info' : 'note';
}
