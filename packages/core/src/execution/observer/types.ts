import type { Id } from '../../shared';
import type { TransformUsage } from '../adapter';

/** Tiempo de cada consulta, también la última [R105.19]. */
export const OBSERVER_MS = 5 * 60_000;
/** Entre dos consultas, salvo con una pregunta pendiente o en la última [R105.5]. */
export const OBSERVER_GAP_MS = 2 * 60_000;
export const OBSERVATIONS_VERSION = 1;

/** Cómo se observa una ejecución; queda fijo al lanzarla [R105.2]. */
export interface ObserveOptions {
  model: string;
  /** Consultas como máximo, contando la última [R105.1]. */
  maxConsults: number;
  /** Carpeta del código de Orquestador, para buscar la causa de los fallos de la app [R105.9]. */
  codeFolder?: string;
}

export const FINDING_TYPES = ['app', 'diagram', 'agent', 'project'] as const;
export type FindingType = (typeof FINDING_TYPES)[number];
export const FINDING_SEVERITIES = ['high', 'medium', 'low'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
/** Lo que decide la persona de un hallazgo [R105.14]. */
export const FINDING_STATES = ['pending', 'fixed', 'dismissed'] as const;
export type FindingState = (typeof FINDING_STATES)[number];

/** Una prueba tal como la da el Observador: un evento, o un archivo con su cita [R105.8]. */
export type ReportedEvidence = { seq: number; note?: string } | { file: string; line?: number; quote: string; note?: string };

/** Una prueba ya comprobada por la app [R105.10]. */
export interface FindingEvidence {
  /** El evento existe en esta ejecución, o la cita está en el archivo. */
  ok: boolean;
  /** De qué es: el tipo del evento o el archivo. Sirve para saber si una prueba es de otro tipo [R105.14]. */
  about: string;
  seq?: number;
  /** Paso del evento (`ruta/nodo`), para ir a él [R105.16]. */
  step?: string;
  file?: string;
  line?: number;
  quote?: string;
  note?: string;
}

export interface ReportedFinding {
  /** Uno suyo de esta ejecución que cambia o al que suma pruebas. */
  id?: string;
  title: string;
  type: FindingType;
  severity: FindingSeverity;
  what: string;
  effect?: string;
  cause?: string;
  fix?: string;
  check?: string;
  evidence: ReportedEvidence[];
}

/** Un hallazgo guardado [R105.8][R105.12]. */
export interface Finding extends Omit<ReportedFinding, 'id' | 'evidence'> {
  id: string;
  evidence: FindingEvidence[];
  /** Tiene al menos una prueba que la app ha comprobado; si no, «Sin confirmar» [R105.10]. */
  confirmed: boolean;
  state: FindingState;
  /** Nota de la persona. */
  note?: string;
  at: string;
  updatedAt: string;
  /** En cuántas ejecuciones de este diagrama va, con esta, y en cuál se vio antes [R105.13]. */
  before?: { times: number; runId: Id; document: string };
}

/** Lo que recomienda ante una pregunta pendiente; responde siempre la persona [R105.11]. */
export interface ObserverAdvice {
  option: string;
  reason: string;
  evidence: FindingEvidence[];
}

export interface ObserverReport {
  findings: ReportedFinding[];
  /** Hallazgos suyos que retira. */
  retire: string[];
  advice?: { option: string; reason: string; evidence: ReportedEvidence[] };
  /** Claude avisó de que se acerca el límite de la suscripción [R105.20]. */
  nearLimit?: boolean;
  usage?: TransformUsage;
}

/** Lo que recibe el Observador en una consulta: son datos, no órdenes [R105.7]. */
export interface ObserverRequest extends ObserveOptions {
  final: boolean;
  order: string;
  correction?: string;
  diagram: string;
  steps: string;
  signals: string;
  /** Tarea, propósito y entrega de los pasos de las señales. */
  involved: string;
  /** Sus hallazgos de esta ejecución, los abiertos de otras y los descartados por la persona. */
  findings: string;
  question?: { text: string; options: string[]; step: string };
  /** Carpeta de la ejecución. */
  runDir: string;
}

/** Por qué no se hizo una consulta [R105.19][R105.20]. */
export type ObserverSkip = 'failed' | 'timeout' | 'limit' | 'near-limit';

/** El documento de una ejecución: la app escribe el `.json` y el `.md` a partir de él [R105.12]. */
export interface ObservationDoc {
  schemaVersion: number;
  runId: Id;
  diagramId: Id;
  diagramName: string;
  startedAt: string;
  finishedAt?: string;
  status?: string;
  consults: number;
  maxConsults: number;
  skipped: { reason: ObserverSkip; detail?: string; at: string }[];
  usage: { inputTokens: number; outputTokens: number; cachedTokens: number };
  /** Número del siguiente hallazgo: los ids no se reutilizan. */
  next: number;
  findings: Finding[];
}

/** Lo que cambia en el documento tras una consulta. */
export interface FindingChange {
  action: 'added' | 'updated' | 'retired';
  finding: Finding;
}
