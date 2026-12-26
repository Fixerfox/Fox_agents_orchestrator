import { MAX_REVIEW_BODY, MAX_REVIEW_TITLE, checkProblems, deliverableProblems, isRelativeInside, memoryEntryProblems, readGitAction, readUnanswered, validBranchName } from '@orquestador/core';
import type { CheckResult, DeliverableSpec, Diagram, ReviewDraft, ReviewInfo, ReviewProvider, GitAction, GitBranchInfo, GitChoice, GitCommit, GitFileChange, GitOrigin, GitStash, GitState, Id, MemoryEntry, MemoryKind, PendingQuestion, RuleStats, RunEvent, StepCheck, UnansweredPolicy } from '@orquestador/core';
import { UNHANDLED, isObject, safeId, type RequestCheck } from './check';
import { CHANNELS } from './contract';
import type { ApiResult } from './result';

export interface StartRunRequest {
  diagramId: Id;
  order: string;
  maxTokens?: number;
  maxCostUsd?: number;
  /** Entregable solo para esta ejecución; `null` lo quita [R46.12]. */
  deliverable?: DeliverableSpec | null;
  /** Archivos del proyecto para la entrada, relativos a la carpeta de trabajo [R48.6]. */
  files?: string[];
  /** Adjuntos preparados con `stageAttachment` o `pickAttachments` [R48.6]. */
  attachments?: string[];
  /** Si ya hay otra de este diagrama en marcha: a la vez (por defecto) o en cola [R52.3]. */
  whenBusy?: 'parallel' | 'queue';
  /** Qué hacer si nadie responde a una pregunta de esta ejecución [R70.19]. */
  unanswered?: UnansweredPolicy;
  /** En qué rama de git corre: la actual o una nueva; sin elegir, la de por defecto [R97.3]. */
  git?: GitChoice;
}

/** Lo que el diálogo «Ejecutar» sabe de git: estado sin rutas, nombre propuesto y ejecuciones en marcha [R97.2]. */
export interface GitGuardView {
  state: GitState;
  suggested: string;
  otherRuns: number;
}

/** Lo que devuelve lanzar: la ejecución, o el lanzamiento en cola [R52.4]. */
export type StartRunResult = { runId: string; queuedId?: undefined } | { queuedId: string; runId?: undefined };

/** Un lanzamiento en la cola de su diagrama [R52.3]. */
export interface QueuedRunView {
  queuedId: string;
  diagramId: Id;
  diagramName: string;
  order: string;
  /** ISO 8601. */
  at: string;
}

/** Adjunto de la entrada ya guardado en el proyecto; nunca lleva rutas absolutas [R48.6]. */
export interface InputAttachment {
  id: string;
  name: string;
  size: number;
  image: boolean;
}
/** Archivo del proyecto elegido para la entrada [R48.6]. */
export interface InputProjectFile {
  path: string;
  size: number;
  image: boolean;
}
/** Límites de la entrada [R48.3]. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_INPUT_FILES = 20;
export type RunAction = 'pause' | 'resume' | 'cancel';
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
/** Id de una imagen de herramienta guardada [R100.7]. */
const MEDIA_ID_RE = /^[a-z0-9]{6,40}$/;

/** Vista previa de un archivo que hizo un paso [R54.4]. */
export interface FilePreview {
  path: string;
  kind: 'image' | 'html' | 'markdown' | 'text' | 'model' | 'other' | 'missing';
  /** Formato de un modelo 3D [R100.1]. */
  format?: 'glb' | 'gltf' | 'obj' | 'stl';
  tooLarge?: boolean;
  source?: 'run' | 'previous' | 'live';
  fromRunId?: string;
  dataUrl?: string;
  url?: string;
  srcdoc?: string;
  text?: string;
  truncated?: boolean;
  size?: number;
}

/** Propuesta para corregir una ejecución [R53.10]. */
export interface CorrectionProposal {
  candidates: { nodeId: string; label: string }[];
  proposal: { nodeId: string; reason: string };
}

export interface OutputFileInfo {
  path: string;
  size: number;
}

/** Un fichero que tocó una ejecución, para el visor: lo de ahora y la copia de antes [R45.11]. */
export interface RunFileContent {
  path: string;
  missing: boolean;
  binary: boolean;
  current?: { text: string; truncated: boolean };
  before?: { text: string; truncated: boolean };
}

/** Ejecución que hay que abrir, pedida al pulsar un aviso [R61.12]. */
export interface OpenRunTarget {
  runId: Id;
  /** ¿Sigue en marcha? Decide si se abre en «En directo» o en «Historial» [R61.11]. */
  live: boolean;
}

/** Ejecuciones: lanzar y controlar, cola, entrada, resultados, correcciones y copias. */
/** La sección «Versiones» de un vistazo: estado, ramas, cambios y apartados, sin rutas del equipo [R98.2]. */
export interface GitOverviewView {
  state: GitState;
  branches: GitBranchInfo[];
  changes: GitFileChange[];
  stashes: GitStash[];
  /** Ejecuciones en marcha en la carpeta [R98.8]. */
  running: number;
  /** Rama → el trabajo que la creó [R98.4]. */
  origins: Record<string, GitOrigin>;
}
export interface GitHistoryView {
  commits: GitCommit[];
  /** Commit → el trabajo que lo hizo [R98.4]. */
  origins: Record<string, GitOrigin>;
}
/** Las PR o MR del repositorio en GitHub o GitLab [R99.7]. */
export interface GitReviewsView {
  provider: ReviewProvider;
  /** «PR» o «MR». */
  word: 'PR' | 'MR';
  host: string;
  project: string;
  /** Cómo está conectado; sin valor, no lo está. */
  via?: 'cli' | 'token';
  reviews: ReviewInfo[];
  /** Destino que se propone para una revisión nueva. */
  base?: string;
  error?: string;
}
/** Tope de un token de GitHub o GitLab [R99.10]. */
export const MAX_REVIEW_TOKEN = 400;

/** Tope de commits que se piden de una vez [R98.11]. */
export const MAX_GIT_HISTORY = 500;

export interface RunsApi {
  // --- control de versiones (SPEC-098) ---
  /** Estado de git de la carpeta del proyecto; `null` si no es un repositorio [R98.2]. */
  gitOverview(): Promise<ApiResult<GitOverviewView | null>>;
  gitHistory(req: { limit?: number }): Promise<ApiResult<GitHistoryView>>;
  /** Diferencia de un archivo con cambios, relativa al repositorio [R98.3]. */
  gitDiff(req: { path: string }): Promise<ApiResult<string>>;
  /** Hace una acción de git y devuelve cómo queda todo [R98.6]. */
  gitAct(action: GitAction): Promise<ApiResult<GitOverviewView>>;
  // --- PR y MR (SPEC-099) ---
  /** Revisiones del repositorio; `null` si `origin` no es de GitHub ni de GitLab [R99.7]. */
  gitReviews(): Promise<ApiResult<GitReviewsView | null>>;
  gitCreateReview(draft: ReviewDraft): Promise<ApiResult<ReviewInfo>>;
  /** Guarda cifrado el token para el servidor de `origin`; nunca vuelve a la interfaz [R99.8]. */
  setReviewToken(req: { token: string }): Promise<ApiResult<null>>;
  clearReviewToken(): Promise<ApiResult<null>>;
  // --- ejecución (R19.7) ---
  startRun(req: StartRunRequest): Promise<ApiResult<StartRunResult>>;
  /** Estado de git de la carpeta del proyecto para elegir la rama; `null` si no hay git [R97.2]. */
  gitGuard(req: { diagramId: Id }): Promise<ApiResult<GitGuardView | null>>;
  /** Cola de lanzamientos y quitar uno [R52.3]. */
  listQueue(): Promise<ApiResult<QueuedRunView[]>>;
  unqueue(queuedId: string): Promise<ApiResult<boolean>>;
  controlRun(req: { runId: string; action: RunAction }): Promise<ApiResult<null>>;
  /** Reanuda una ejecución interrumpida, fallida o cancelada en otra nueva que reutiliza lo hecho [R41.2]. */
  resumeRun(runId: string): Promise<ApiResult<{ runId: string }>>;
  /** Cierra como cancelada una ejecución interrumpida [R41.3]. */
  dismissRun(runId: string): Promise<ApiResult<boolean>>;
  /** «Dar por bueno» una ejecución fallida que no está en marcha [R65.6]. */
  acceptRun(req: { runId: string; by: 'user' | 'assistant'; reason: string }): Promise<ApiResult<boolean>>;
  /** «No era un problema» o «Sí lo era» en un aviso del Supervisor [R75.21]. */
  supervisorFeedback(req: { runId: string; alertSeq: number; verdict: 'false-alarm' | 'confirmed'; note?: string }): Promise<ApiResult<boolean>>;
  /** Avisos por regla y cuántos se marcaron, en la ejecución y en las últimas 50 [R75.22]. */
  supervisorStats(runId: string): Promise<ApiResult<{ run: RuleStats[]; recent: RuleStats[] }>>;
  /** «Ejecutar ahora» una comprobación desde el lateral del paso [R75.24]. */
  tryCheck(check: StepCheck): Promise<ApiResult<CheckResult>>;
  /** «Guardar», «Editar y guardar» o «Descartar» una propuesta de memoria [R76.10]. */
  decideMemory(req: { runId: string; proposalId: string; decision: 'save' | 'discard'; edited?: { title?: string; text?: string } }): Promise<ApiResult<MemoryEntry[]>>;
  /** La memoria del proyecto [R76.21]. */
  projectMemory(): Promise<ApiResult<MemoryEntry[]>>;
  /** Añadir, editar, archivar o restaurar una entrada [R76.21]. */
  saveMemoryEntry(entry: { id?: string; kind: MemoryKind; scope: string; title: string; text: string; status?: 'active' | 'archived'; by?: 'user' | 'assistant' }): Promise<ApiResult<MemoryEntry[]>>;
  /** Pasos que se pueden corregir de una ejecución que no está en marcha y cuál propone el asistente [R53.12]. */
  proposeCorrection(req: { runId: string; text: string; prefer?: string }): Promise<ApiResult<CorrectionProposal>>;
  /** Vista previa de un archivo que hizo el paso `key` (`ruta/id`) en una ejecución [R54.4]. */
  previewFile(req: { runId: string; key: string; path: string }): Promise<ApiResult<FilePreview>>;
  /** Abre fuera de la app (con el programa del sistema) la copia que se previsualiza [R54.5]. */
  openPreview(req: { runId: string; key: string; path: string }): Promise<ApiResult<boolean>>;
  /** Imagen que devolvió una herramienta en una ejecución [R100.7]. */
  previewMedia(req: { runId: string; mediaId: string }): Promise<ApiResult<FilePreview>>;
  /** Corrige una ejecución en otra nueva desde el paso elegido [R53.12]. */
  correctRun(req: { runId: string; text: string; nodeId: string; files?: string[]; attachments?: string[] }): Promise<ApiResult<{ runId: string }>>;
  answerRun(req: { runId: string; questionId: string; text: string }): Promise<ApiResult<boolean>>;
  /** «Que decida un agente» esa pregunta del Supervisor, o dejarlo con `cancel` [R106.2]. */
  delegateRun(req: { runId: string; questionId: string; cancel?: boolean }): Promise<ApiResult<boolean>>;
  /** Devuelve el historial desde `fromSeq` y empieza a enviar los eventos en vivo a `onRunEvents`. */
  subscribeRun(req: { runId: string; fromSeq: number }): Promise<ApiResult<RunEvent[]>>;
  unsubscribeRun(runId: string): Promise<ApiResult<null>>;
  listRuns(): Promise<ApiResult<RunSummary[]>>;
  pendingQuestions(runId: string): Promise<ApiResult<PendingQuestion[]>>;
  /** Diagrama tal como estaba al arrancar la ejecución; `null` si es anterior y no se guardó (R35.16). */
  runDiagram(runId: string): Promise<ApiResult<Diagram | null>>;
  /** Copias de los subdiagramas que usó la ejecución; vacía si es anterior [R104.2]. */
  runDiagrams(runId: string): Promise<ApiResult<Diagram[]>>;
  listOutput(runId: string): Promise<ApiResult<OutputFileInfo[]>>;
  readOutput(req: { runId: string; path: string }): Promise<ApiResult<{ text: string; truncated: boolean }>>;
  /** Un fichero que tocó la ejecución, con su copia previa; solo los que registró [R45.11]. */
  readRunFile(req: { runId: string; path: string }): Promise<ApiResult<RunFileContent>>;
  /** Guarda un archivo arrastrado o pegado en la Entrada (bytes, nunca rutas) [R48.6]. */
  stageAttachment(req: { name: string; data: Uint8Array }): Promise<ApiResult<InputAttachment>>;
  /** Devuelve solo las selecciones que ya no están disponibles en el proyecto activo [R222.3]. */
  checkRunInputs(req: { attachments: string[]; files: string[] }): Promise<ApiResult<{ attachments: string[]; files: string[] }>>;
  /** Diálogo del sistema para adjuntar archivos de fuera [R48.6]. */
  pickAttachments(): Promise<ApiResult<InputAttachment[] | null>>;
  /** Diálogo del sistema en la carpeta de trabajo: rutas relativas [R48.6]. */
  pickProjectFiles(): Promise<ApiResult<InputProjectFile[] | null>>;
  /** Archivos que los agentes modificaron en una ejecución y de los que hay copia [R31.6]. */
  listBackups(runId: Id): Promise<ApiResult<string[]>>;
  /** Devuelve un archivo de la carpeta de trabajo a como estaba antes de la ejecución [R31.6]. */
  restoreBackup(req: { runId: Id; path: string }): Promise<ApiResult<boolean>>;
  /** Eventos en vivo (por lotes). Devuelve la función para darse de baja. */
  onRunEvents(listener: (runId: string, events: RunEvent[]) => void): () => void;
  /** Peticiones de abrir una ejecución. Devuelve la función para darse de baja [R61.12]. */
  onOpenRun(listener: (target: OpenRunTarget) => void): () => void;
}

/** ¿Es una elección de rama bien formada? Los nombres se comprueban como los de git [R97.14]. */
function readGitChoice(v: unknown): v is GitChoice {
  if (!isObject(v)) return false;
  if (v.mode === 'stay') return Object.keys(v).length === 1;
  if (v.mode !== 'new') return false;
  if (Object.keys(v).some((k) => !['mode', 'name', 'from', 'changes'].includes(k))) return false;
  if (typeof v.name !== 'string' || !validBranchName(v.name)) return false;
  if (typeof v.from !== 'string' || !validBranchName(v.from)) return false;
  return v.changes === undefined || v.changes === 'carry' || v.changes === 'stash';
}

export function parseRunsRequest(channel: string, payload: unknown, { bad, exact, str }: RequestCheck): unknown {
  switch (channel) {
    case CHANNELS.listRuns:
    case CHANNELS.listQueue:
    case CHANNELS.pickAttachments:
    case CHANNELS.pickProjectFiles:
      if (payload !== undefined && payload !== null) throw bad('no admite argumentos');
      return undefined;
    case CHANNELS.checkRunInputs:
    case CHANNELS.startRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      if (channel === CHANNELS.checkRunInputs) {
        exact(payload, ['files', 'attachments']);
        if (!Array.isArray(payload.files) || !Array.isArray(payload.attachments)) throw bad('selección no válida');
      }
      exact(payload, ['diagramId', 'order', 'maxTokens', 'maxCostUsd', 'deliverable', 'files', 'attachments', 'whenBusy', 'unanswered', 'git', 'observe']);
      if (payload.observe !== undefined && typeof payload.observe !== 'boolean') throw bad('observe no válido');
      if (payload.git !== undefined && !readGitChoice(payload.git)) throw bad('git no válido');
      if (payload.unanswered !== undefined && !readUnanswered(payload.unanswered)) throw bad('unanswered no válido');
      if (payload.whenBusy !== undefined && payload.whenBusy !== 'parallel' && payload.whenBusy !== 'queue') throw bad('whenBusy no válido');
      // Archivos de la entrada: rutas relativas y adjuntos ya guardados [R48.6].
      const files = payload.files ?? [];
      const atts = payload.attachments ?? [];
      if (!Array.isArray(files) || !files.every((f) => typeof f === 'string' && f.length <= 500 && isRelativeInside(f))) throw bad('files no válido');
      if (!Array.isArray(atts) || !atts.every(safeId)) throw bad('attachments no válido');
      if (files.length + atts.length > MAX_INPUT_FILES) throw bad(`como mucho ${MAX_INPUT_FILES} archivos`);
      if (channel === CHANNELS.checkRunInputs) return payload;
      // El entregable de esta ejecución se comprueba igual que el del diagrama [R46.12].
      if (payload.deliverable !== undefined && payload.deliverable !== null) {
        const problems = deliverableProblems(payload.deliverable);
        if (problems.length > 0) throw bad(`entregable no válido: ${problems[0]!.message}`);
      }
      if (!safeId(payload.diagramId)) throw bad('diagramId no válido');
      str(payload.order, 'order', 20000, files.length + atts.length > 0 ? 0 : 1);
      if (payload.maxTokens !== undefined && !(Number.isInteger(payload.maxTokens) && (payload.maxTokens as number) > 0)) throw bad('maxTokens no válido');
      if (payload.maxCostUsd !== undefined && !(typeof payload.maxCostUsd === 'number' && payload.maxCostUsd > 0 && Number.isFinite(payload.maxCostUsd))) throw bad('maxCostUsd no válido');
      return payload as unknown as StartRunRequest;
    }
    case CHANNELS.stageAttachment: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['name', 'data']);
      str(payload.name, 'name', 255, 1);
      if (!(payload.data instanceof Uint8Array) || payload.data.byteLength === 0 || payload.data.byteLength > MAX_ATTACHMENT_BYTES) throw bad('el archivo está vacío o supera los 20 MB');
      return payload;
    }
    case CHANNELS.gitOverview:
    case CHANNELS.gitReviews:
    case CHANNELS.clearReviewToken:
      if (payload !== undefined) throw bad('no admite argumentos');
      return undefined;
    case CHANNELS.gitCreateReview:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['title', 'body', 'head', 'base', 'draft']);
      if (typeof payload.title !== 'string' || payload.title.trim() === '' || payload.title.length > MAX_REVIEW_TITLE || /[\r\n]/.test(payload.title)) throw bad('title no válido');
      if (payload.body !== undefined && (typeof payload.body !== 'string' || payload.body.length > MAX_REVIEW_BODY)) throw bad('body no válido');
      if (typeof payload.head !== 'string' || !validBranchName(payload.head) || typeof payload.base !== 'string' || !validBranchName(payload.base)) throw bad('rama no válida');
      if (payload.draft !== undefined && typeof payload.draft !== 'boolean') throw bad('draft no válido');
      return payload;
    case CHANNELS.setReviewToken:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['token']);
      if (typeof payload.token !== 'string' || payload.token.length < 8 || payload.token.length > MAX_REVIEW_TOKEN || /\s/.test(payload.token)) throw bad('token no válido');
      return payload;
    case CHANNELS.gitHistory:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['limit']);
      if (payload.limit !== undefined && (!Number.isInteger(payload.limit) || (payload.limit as number) < 1 || (payload.limit as number) > MAX_GIT_HISTORY)) throw bad('limit no válido');
      return payload;
    case CHANNELS.gitDiff:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['path']);
      if (typeof payload.path !== 'string' || payload.path.length > 1000 || payload.path.startsWith('-') || !isRelativeInside(payload.path)) throw bad('path no válido');
      return payload;
    case CHANNELS.gitAct:
      if (!readGitAction(payload)) throw bad('acción de git no válida');
      return payload;
    case CHANNELS.gitGuard:
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['diagramId']);
      if (!safeId(payload.diagramId)) throw bad('diagramId no válido');
      return payload;
    case CHANNELS.resumeRun:
    case CHANNELS.dismissRun:
    case CHANNELS.unqueue:
      if (!safeId(payload)) throw bad('runId no válido');
      return payload;
    case CHANNELS.acceptRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'by', 'reason']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (payload.by !== 'user' && payload.by !== 'assistant') throw bad('by no válido');
      str(payload.reason, 'reason', 2000, 1);
      return payload;
    }
    case CHANNELS.supervisorFeedback: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'alertSeq', 'verdict', 'note']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (!Number.isInteger(payload.alertSeq) || (payload.alertSeq as number) < 1) throw bad('alertSeq no válido');
      if (payload.verdict !== 'false-alarm' && payload.verdict !== 'confirmed') throw bad('verdict no válido');
      if (payload.note !== undefined) str(payload.note, 'note', 1000);
      return payload;
    }
    case CHANNELS.supervisorStats:
      if (!safeId(payload)) throw bad('runId no válido');
      return payload;
    case CHANNELS.decideMemory: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'proposalId', 'decision', 'edited']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (!safeId(payload.proposalId)) throw bad('proposalId no válido');
      if (payload.decision !== 'save' && payload.decision !== 'discard') throw bad('decision no válida');
      if (payload.edited !== undefined) {
        if (!isObject(payload.edited)) throw bad('edited no válido');
        exact(payload.edited, ['title', 'text']);
        if (payload.edited.title !== undefined) str(payload.edited.title, 'title', 80);
        if (payload.edited.text !== undefined) str(payload.edited.text, 'text', 600);
      }
      return payload;
    }
    case CHANNELS.projectMemory:
      if (payload !== undefined && payload !== null) throw bad('no admite argumentos');
      return undefined;
    case CHANNELS.saveMemoryEntry: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['id', 'kind', 'scope', 'title', 'text', 'status', 'by']);
      if (payload.by !== undefined && payload.by !== 'user' && payload.by !== 'assistant') throw bad('by no válido');
      if (payload.id !== undefined && !safeId(payload.id)) throw bad('id no válido');
      const problems = memoryEntryProblems(payload as Partial<MemoryEntry>);
      if (problems.length > 0 && payload.status !== 'archived') throw bad(problems[0]!);
      if (payload.status !== undefined && payload.status !== 'active' && payload.status !== 'archived') throw bad('status no válido');
      return payload;
    }
    case CHANNELS.tryCheck: {
      const problems = checkProblems([payload]);
      if (problems.length > 0) throw bad(problems[0]!);
      return payload;
    }
    case CHANNELS.proposeCorrection: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'text', 'prefer']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      str(payload.text, 'text', 20_000);
      if (payload.prefer !== undefined && !safeId(payload.prefer)) throw bad('prefer no válido');
      return payload;
    }
    case CHANNELS.previewFile:
    case CHANNELS.openPreview: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'key', 'path']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      const key = str(payload.key, 'key', 1000, 1);
      if (!key.split('/').every(safeId)) throw bad('key no válida');
      const rel = str(payload.path, 'path', 1024, 1);
      if (rel.includes('\\') || rel.startsWith('/') || rel.split('/').some((s) => s === '' || s === '.' || s === '..')) throw bad('path no válido');
      return payload;
    }
    case CHANNELS.previewMedia: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'mediaId']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (typeof payload.mediaId !== 'string' || !MEDIA_ID_RE.test(payload.mediaId)) throw bad('mediaId no válido');
      return payload;
    }
    case CHANNELS.correctRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'text', 'nodeId', 'files', 'attachments']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (!safeId(payload.nodeId)) throw bad('nodeId no válido');
      str(payload.text, 'text', 20_000, 1);
      for (const k of ['files', 'attachments'] as const) {
        const v = payload[k];
        if (v !== undefined && (!Array.isArray(v) || v.length > 20 || !v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 1024))) throw bad(`${k} no válido`);
      }
      return payload;
    }
    case CHANNELS.controlRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'action']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (payload.action !== 'pause' && payload.action !== 'resume' && payload.action !== 'cancel') throw bad('acción no válida');
      return payload;
    }
    case CHANNELS.answerRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'questionId', 'text']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      str(payload.questionId, 'questionId', 200, 1);
      str(payload.text, 'text', 20000);
      return payload;
    }
    case CHANNELS.delegateRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'questionId', 'cancel']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      str(payload.questionId, 'questionId', 200, 1);
      if (payload.cancel !== undefined && typeof payload.cancel !== 'boolean') throw bad('cancel no válido');
      return payload;
    }
    case CHANNELS.subscribeRun: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'fromSeq']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      if (!Number.isInteger(payload.fromSeq) || (payload.fromSeq as number) < 1) throw bad('fromSeq no válido');
      return payload;
    }
    case CHANNELS.unsubscribeRun:
    case CHANNELS.listBackups:
    case CHANNELS.pendingQuestions:
    case CHANNELS.runDiagram:
    case CHANNELS.runDiagrams:
    case CHANNELS.listOutput:
      if (!safeId(payload)) throw bad('runId no válido');
      return payload;
    case CHANNELS.restoreBackup: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'path']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      str(payload.path, 'path', 500, 1);
      return payload;
    }
    case CHANNELS.readOutput:
    case CHANNELS.readRunFile: {
      if (!isObject(payload)) throw bad('se esperaba un objeto');
      exact(payload, ['runId', 'path']);
      if (!safeId(payload.runId)) throw bad('runId no válido');
      str(payload.path, 'path', 500, 1);
      return payload;
    }
    default:
      return UNHANDLED;
  }
}
