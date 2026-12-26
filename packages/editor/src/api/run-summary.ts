/** Resumen del historial compartido por los listados y el comparador de ejecuciones. */
export interface RunSummary {
  runId: string;
  diagramId: string;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  reason?: string;
  usage: { inputTokens: number; outputTokens: number; costUsd: number; /** [R107.17] */ cachedTokens?: number };
  eventCount: number;
  order?: string;
  /** Nombre del diagrama al ejecutarse (R35.16). */
  diagramName?: string;
  /** Ejecución que esta reanuda, y la que la reanudó [R41.2]. */
  resumedFrom?: string;
  resumedBy?: string;
  /** Ejecución que esta corrige, y las que la corrigieron [R53.14]. */
  correctedFrom?: string;
  correctedBy?: string[];
  /** Dada por buena tras fallar [R65.7]. */
  accepted?: { by: 'user' | 'assistant'; reason: string; at: string; previousReason?: string };
  /** Reintentos de la ejecución [R77.19]. */
  retries?: number;
}
