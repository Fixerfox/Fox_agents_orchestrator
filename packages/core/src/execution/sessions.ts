import type { ReportedUsage } from './adapter';

/** Por qué se repite un intento o una pasada de un paso de agente [R109.5][R109.6]. */
export type RepeatCause =
  | 'transient'
  | 'unmet'
  | 'supervisor'
  | 'confirm'
  | 'checks'
  | 'split'
  | 'next-pass'
  | 'resume'
  | 'loop-cut'
  | 'timeout'
  | 'restored'
  | 'correction';

/** La sesión del último intento de un paso [R109.4]. */
export interface SessionRecord {
  sessionId: string;
  /** Espacio aislado en el que trabajó; sin él, la carpeta del nivel. */
  spaceId?: string;
  model?: string;
  /** Contexto del último turno, en tokens. */
  lastContext?: number;
  /** Continuaciones seguidas que lleva. */
  chain: number;
  /** Totales del último resultado, tal como los dio el SDK [R109.23]. */
  reported?: ReportedUsage;
}

/** Continuaciones seguidas como mucho; después, de cero [R109.6]. */
export const MAX_CONTINUATIONS = 3;
/** Ventana de contexto que se supone si el modelo no dice otra. */
export const CONTEXT_WINDOW = 200_000;
/** Por encima de esta parte de la ventana, de cero [R109.6]. */
export const CONTEXT_SHARE = 0.6;

/** Lo que se envía al continuar tras un error temporal [R109.5]. */
export const CONTINUE_TEXT = 'El intento anterior se cortó por un error temporal. Continúa donde lo dejaste y termina la tarea.';

/** Motivos de empezar de cero, tal como se enseñan [R109.6][R109.9]. */
export const FRESH_REASONS = {
  independent: 'revisa con ojos limpios: no continúa su sesión al juzgar otra vez',
  'loop-cut': 'se cortó por repetir la misma acción',
  timeout: 'se cortó por inactividad o por su duración',
  restored: 'se restauraron los archivos que había tocado',
  correction: 'es una corrección pedida en otra ejecución',
  'no-session': 'no hay sesión anterior que continuar',
  folder: 'trabaja en otra carpeta',
  model: 'usa otro modelo',
  chain: `ya continuó ${MAX_CONTINUATIONS} veces seguidas`,
  context: 'el contexto ya es muy grande',
} as const;

/**
 * ¿Continúa la sesión del intento anterior o empieza de cero? El autor continúa al corregir su propio trabajo; un
 * revisor empieza de cero para juzgar con ojos limpios; y cualquiera empieza de cero cuando el problema está en el contexto, cambió la carpeta o el modelo, o ya creció demasiado [R109.5][R109.6].
 */
export function sessionPlan(prev: SessionRecord | undefined, next: { cause: RepeatCause; spaceId?: string; model?: string; window?: number; independent?: boolean }): { resume: string } | { fresh: string } {
  if (next.cause === 'loop-cut' || next.cause === 'timeout' || next.cause === 'restored' || next.cause === 'correction') return { fresh: FRESH_REASONS[next.cause] };
  // Un revisor (agente de solo lectura) juzga con ojos limpios: solo continúa tras un corte o un cierre [R109.5].
  if (next.independent && next.cause !== 'transient' && next.cause !== 'resume') return { fresh: FRESH_REASONS.independent };
  if (!prev) return { fresh: FRESH_REASONS['no-session'] };
  if ((prev.spaceId ?? '') !== (next.spaceId ?? '')) return { fresh: FRESH_REASONS.folder };
  if ((prev.model ?? '') !== (next.model ?? '')) return { fresh: FRESH_REASONS.model };
  if (prev.chain >= MAX_CONTINUATIONS) return { fresh: FRESH_REASONS.chain };
  if ((prev.lastContext ?? 0) > (next.window ?? CONTEXT_WINDOW) * CONTEXT_SHARE) return { fresh: FRESH_REASONS.context };
  return { resume: prev.sessionId };
}
