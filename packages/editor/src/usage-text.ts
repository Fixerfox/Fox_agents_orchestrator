import { t } from './i18n';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** De la entrada, lo releído de la caché; falta en las ejecuciones de antes [R107.17]. */
  cachedTokens?: number;
  /** De la entrada nueva, lo escrito en caché [R109.1]. */
  cacheWriteTokens?: number;
}

/** Tokens de forma compacta: hasta 9.999 tal cual; después «433 k» o «1,2 M» [R83.6]. */
export function formatTokens(n: number): string {
  if (n < 10_000) return Math.round(n).toLocaleString('es-ES');
  if (n < 1_000_000) return `${Math.round(n / 1000).toLocaleString('es-ES')} k`;
  return `${(n / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M`;
}

/**
 * Lo que de verdad se ha trabajado: entrada nueva y salida. En cada herramienta, el agente relee su conversación
 * entera de la caché, y sumar esas relecturas multiplica el total por diez [R107.15].
 */
export const newTokens = (u: TokenUsage): number => Math.max(0, u.inputTokens - (u.cachedTokens ?? 0)) + u.outputTokens;

/** «7,1 M tokens (2 M escritos en caché) · 53,7 M releídos de caché» [R107.15][R109.2]. */
export function tokensText(fresh: number, cached = 0, written = 0): string {
  const main = written > 0 ? `${t('usage.tokens', { n: formatTokens(fresh) })} ${t('usage.written', { n: formatTokens(written) })}` : t('usage.tokens', { n: formatTokens(fresh) });
  return cached > 0 ? `${main} · ${t('usage.cached', { n: formatTokens(cached) })}` : main;
}

/** Lo nuevo primero, con lo escrito en caché, y lo releído aparte, porque cuesta mucho menos [R83.6][R107.15][R109.2]. */
export const usageText = (u: TokenUsage): string => tokensText(newTokens(u), u.cachedTokens, u.cacheWriteTokens);

/** Pista para una cifra suelta en una tabla, o nada si no hubo caché [R107.16]. */
export const cachedHint = (cached: number | undefined): string | undefined => (cached ? t('usage.cached.more', { n: formatTokens(cached) }) : undefined);
