import type { DeliverableSpec, TransformFormat } from '../diagrams';
import { type Id, type KnowledgeExtra, type KnowledgeKind, type Payload, type Severity, redactSecrets } from '../shared';
import type { AgentErrorKind, AgentSnapshot, AnsweredQuestion, ConflictQuestion, VerifyFinding, FileChange, FileVia, KnowledgeVia, PartialReason, PreviousAttempt, QuestionKind, ReviewQuestion } from './adapter';
import type { DelegateOutcome, DelegateSignature } from './delegation';
import type { FindingSeverity, FindingType, ObserverAdvice, ObserverSkip } from './observer/types';
import type { DeliverableItemResult, DeliverableLinks } from './deliverable';
import type { NodeStatus, RunStatus } from './run-types';
import type { SplitProblem } from './text/split';
import type { MemoryProposal } from './memory-proposals';
import type { MemoryStats } from './memory/memory-render';
import type { MediaSkip } from './media';

export type EventBody =
  | { type: 'run.started'; diagramId: Id; /** Ejecución que esta reanuda [R41.1]. */ resumedFrom?: string; /** Ejecución que esta corrige [R53.8]. */ correctedFrom?: string; /** Entregable efectivo [R46.3]. */ deliverable?: DeliverableSpec }
  | { type: 'run.finished'; status: RunStatus; reason?: string }
  /** Rama y commit de git con los que empieza la ejecución, y si la rama se creó para ella [R97.12]. */
  | { type: 'run.git'; branch: string; commit?: string; sha?: string; created?: boolean; from?: string; stash?: string; dirty?: number }
  /** Rama y commit en los que quedó la carpeta al terminar; se añade después de `run.finished` [R98.4]. */
  | { type: 'run.git.ended'; branch?: string; sha?: string }
  /** La persona (o el asistente, con su permiso) dio por buena una ejecución fallida; va después de `run.finished` [R65.5]. */
  | { type: 'run.accepted'; by: 'user' | 'assistant'; reason: string; previousReason?: string }
  | { type: 'run.cancelled'; reason?: string }
  | { type: 'run.paused' }
  | { type: 'run.resumed' }
  | { type: 'run.budget_reached'; limit: 'tokens' | 'cost'; used: number; max: number }
  /** Se pasó del 80 % del presupuesto; una vez por límite [R77.6]. */
  | { type: 'run.budget_warning'; limit: 'tokens' | 'cost'; used: number; max: number }
  /** La persona subió el límite al llegar al 90 % [R77.7]. */
  | { type: 'run.budget_raised'; limit: 'tokens' | 'cost'; max: number }
  /** El proveedor pidió esperar: nada nuevo arranca con él hasta `untilTs` [R77.4]. */
  | { type: 'provider.cooldown'; provider: string; untilTs: string; reason: 'rate_limit' | 'overloaded'; nodeId?: Id }
  /** En cola; `others`, si espera hueco en toda la app: agentes trabajando en otras ejecuciones [R77.3]. */
  | { type: 'node.queued'; nodeId: Id; others?: number }
  /** Con la ejecución en pausa, el paso queda retenido: su siguiente herramienta (`tool`) o el final de su turno [R77.13]. */
  | { type: 'node.paused'; nodeId: Id; tool?: string }
  | { type: 'node.started'; nodeId: Id; input?: Payload }
  | {
      /** Lo que recibe exactamente el agente en cada intento, con la configuración usada. */
      type: 'agent.request';
      nodeId: Id;
      agentId: Id;
      attempt: number;
      input: Payload;
      /** Continúa la sesión del intento anterior; o por qué empieza de cero una repetición [R109.9]. */
      continued?: boolean;
      freshReason?: string;
      task?: string;
      /** Modelo elegido en el paso, si lo tiene [R40.3]. */
      model?: string;
      /** El paso confirma antes de terminar [R43.4]. */
      confirm?: boolean;
      /** Regla de reparto que recibe este paso [R59.4]. */
      split?: string;
      /** Regla de la rama de git que recibió el paso [R97.10]. */
      git?: string;
      /** Memoria que recibe este paso [R60.25]. */
      memory?: string;
      /** Bloque «Estás dentro de un bucle» que recibe este paso [R84.4]. */
      loop?: string;
      /** Su sitio en el flujo [R80.8]. */
      flow?: string;
      /** Tokens estimados de cada bloque de la memoria y cuáles se recortaron [R72.19]. */
      memoryStats?: MemoryStats;
      /** Archivos a los que se limita [R60.16]. */
      scope?: string[];
      /** Paso interno: un agente que junta los archivos en conflicto [R73.15] o que verifica el paso [R75.14]. */
      kind?: 'merge' | 'verify';
      /** El paso trabaja en el espacio aislado de su rama (sin la ruta) [R73.8]. */
      isolated?: boolean;
      /** Entradas de la memoria del proyecto que recibió [R76.16]. */
      projectMemory?: Id[];
      /** Aviso del entregable que recibe este paso [R46.4]. */
      deliverable?: { role: 'final' | 'goal'; text: string };
      /** Lo añadido por el diagrama y por el paso, para saber de dónde vino cada cosa [R33.4]. */
      extra?: { diagram?: KnowledgeExtra; node?: KnowledgeExtra };
      snapshot?: AgentSnapshot;
      guidanceIds?: string[];
      previousAnswers?: AnsweredQuestion[];
      /** Lo que se le contó del intento anterior [R71.8]. */
      previousAttempt?: PreviousAttempt;
    }
  | {
      /** Decisión tomada por la IA fuera de los agentes de trabajo (enrutado, condición, evaluador de bucle). */
      type: 'decision';
      nodeId: Id;
      kind: 'route' | 'condition' | 'judge';
      request: unknown;
      response: unknown;
      /** Se tomó de la ejecución que se reanuda, sin consultar al motor [R74.4]. */
      reused?: boolean;
    }
  | { type: 'node.finished'; coordinated?: true; privateMatch?: true; nodeId: Id; status: NodeStatus; output?: Payload }
  /** El paso no se ejecuta: se reutiliza la salida que dio en la ejecución reanudada [R41.1]. */
  | { type: 'node.reused'; nodeId: Id; fromRunId: string; /** Lo que costó en la anterior: lo que se ahorra [R74.13]. */ costUsd?: number }
  | {
      type: 'node.retrying';
      nodeId: Id;
      attempt: number;
      max: number;
      delayMs: number;
      message: string;
      /** Tipo del error [R71.6]. */
      kind?: AgentErrorKind;
      /** Por qué se reintenta: un error, un corte por tiempo o por repetir la misma acción [R71.6]. */
      cause?: 'error' | 'timeout' | 'loop';
    }
  | { type: 'token.stream'; nodeId: Id; text: string }
  | { type: 'tool.called'; nodeId: Id; tool: string; input: unknown }
  | { type: 'tool.result'; nodeId: Id; tool: string; ok: boolean; output?: string }
  /** Imagen de una herramienta, guardada aparte; sin `mediaId` si no se guardó y `skipped` dice por qué [R100.6]. */
  | { type: 'tool.media'; nodeId: Id; tool: string; mime: string; size: number; mediaId?: string; skipped?: MediaSkip }
  /** Skill, contexto o MCP entregado o usado por el agente en un intento [R36.13]. */
  | { type: 'knowledge.used'; contextOnly?: true; nodeId: Id; attempt: number; kind: KnowledgeKind; id: Id; via: KnowledgeVia; required: boolean }
  /** Obligatorio que el agente no usó en un intento [R36.13]. */
  | { type: 'knowledge.unmet'; nodeId: Id; attempt: number; kind: KnowledgeKind; id: Id }
  | { type: 'agent.question'; nodeId: Id; questionId: string; text: string; options?: string[]; /** Confirmación del paso [R43.5]. */ confirm?: { round: number }; /** [R45.3] */ kind?: QuestionKind; /** Revisión humana [R53.3] */ review?: ReviewQuestion; /** Conflicto al juntar ramas [R73.14] */ conflict?: ConflictQuestion }
  /** Respuesta a una confirmación: aprobada o con cambios pedidos [R43.6][R43.7]. */
  | { type: 'confirm.decided'; nodeId: Id; round: number; verdict: 'approved' | 'changes'; text?: string }
  | ({ type: 'agent.answer'; nodeId: Id; questionId: string; text: string; /** Nadie respondió y se tomó la respuesta segura [R70.15]. */ auto?: true; /** Respondida con lo que dijo la persona en la ejecución que se reanuda [R74.6]. */ reused?: true } & Partial<DelegateSignature>)
  /** Un agente está decidiendo la pregunta porque la persona lo pidió [R106.2]. */
  | { type: 'delegate.started'; nodeId: Id; questionId: string }
  /** La pregunta vuelve a la persona: con la opinión del agente, o porque no pudo [R106.8][R106.14]. */
  | { type: 'delegate.returned'; nodeId: Id; questionId: string; outcome: DelegateOutcome; reason: string; evidence?: string[] }
  /** El Observador apunta, cambia o retira un hallazgo; entero está en el documento de la ejecución [R105.21]. */
  | { type: 'observer.finding'; action: 'added' | 'updated' | 'retired'; id: string; title: string; kind: FindingType; severity: FindingSeverity; confirmed: boolean }
  /** Su opinión sobre una pregunta pendiente; responde siempre la persona [R105.11]. */
  | ({ type: 'observer.advice'; nodeId: Id; questionId: string } & ObserverAdvice)
  /** Una consulta del Observador y lo que gastó: no cuenta en el presupuesto [R105.20]. */
  | { type: 'observer.usage'; consults: number; max: number; inputTokens: number; outputTokens: number; cachedTokens?: number; costUsd?: number }
  /** Una consulta que no se hizo o no salió, y por qué [R105.19][R105.20]. */
  | { type: 'observer.skipped'; reason: ObserverSkip; detail?: string }
  /** Recordatorio de una pregunta que sigue sin respuesta [R70.16]. */
  | { type: 'question.reminder'; nodeId: Id; questionId: string; text: string; minutes: number }
  /** Archivos devueltos al punto de partida antes de reintentar [R71.10]. */
  | { type: 'files.restored'; nodeId: Id; attempt: number; restored: string[]; removed: string[]; failed: { path: string; reason: string }[] }
  /** El motor cortó un intento por inactividad, por su duración o por repetir la misma acción [R70.5][R70.11]. */
  | { type: 'node.timeout'; nodeId: Id; attempt: number; kind: 'idle' | 'tool' | 'total' | 'loop'; minutes: number; tool?: string }
  /** Revisión humana: a qué paso vuelve el trabajo y quién lo decidió [R53.5]. */
  | { type: 'correction.routed'; nodeId: Id; round: number; targetId: Id; reason: string; by: 'assistant' | 'user' }
  /** El paso corregido de una corrección arranca con la corrección del usuario [R53.8]. */
  | { type: 'correction.applied'; nodeId: Id; fromRunId: string; text: string }
  /** Sesión del motor de un intento, sin su contenido; `spaceId`: el espacio aislado en el que trabajó [R109.4]. */
  | { type: 'agent.session'; nodeId: Id; sessionId: string; model?: string; spaceId?: string; resumed?: boolean }
  | {
      type: 'agent.usage';
      nodeId: Id;
      inputTokens: number;
      outputTokens: number;
      /** Lo leído de la caché, ya incluido en `inputTokens` [R83.2]. */
      cachedTokens?: number;
      /** Lo escrito en caché, ya incluido en `inputTokens` [R109.1]. */
      cacheWriteTokens?: number;
      /** Turnos del intento [R109.2]. */
      turns?: number;
      costUsd?: number;
      /** Gasto de una pieza interna, no del paso [R60.30][R34.28]; `decision`: router y bucles [R63.15]. */
      source?: 'supervisor' | 'judge' | 'decision';
    }
  /** Archivo escrito por el paso; `change` dice si es nuevo o modificado (los adaptadores que no lo saben lo omiten) [R45.2]. */
  | { type: 'file.produced'; nodeId: Id; path: string; change?: FileChange; /** [R55.3] */ via?: FileVia; /** No se sabe si es de este paso o de otro que trabajaba a la vez [R107.6]. */ uncertain?: boolean; /** Viene de un paso reutilizado [R41.9]. */ reused?: boolean }
  /** Un comando o un MCP cambió este archivo del paso: su diff no está entero [R110.1]. */
  | { type: 'file.partial'; nodeId: Id; path: string; reason: PartialReason }
  /** El paso creó una rama de git o actuó en ella [R58.1]. */
  | { type: 'git.branch'; nodeId: Id; branch: string; via: 'head' | 'command' | 'mcp' | 'ran'; created?: boolean }
  /** El paso hizo esto en una rama [R58.11]. */
  | { type: 'git.action'; nodeId: Id; branch: string; action: 'commit' | 'push' | 'pr' | 'merge' | 'delete' | 'switch'; /** PR o merge request [R58.14]. */ url?: string }
  /** El Supervisor detecta algo o frena una acción [R60.1]. */
  | { type: 'supervisor.alert'; nodeId?: Id; rule: string; severity: 'info' | 'warning'; detail: string; /** Gravedad de la revisión con IA y su evidencia [R75.10][R75.25]. */ gravity?: Severity; evidence?: string[]; /** La pasada de confirmación lo comprobó leyendo archivos (`false`: no se pudo) [R110.6][R110.12]. */ confirmed?: boolean; /** Puntos que quedaron sin verificar [R110.12]. */ unverified?: number }
  /** Si el resultado final cumple lo pedido [R62.9]. */
  | { type: 'supervisor.verified'; met: boolean; detail: string; /** Lo que queda para una persona [R65.3]. */ forPerson?: string }
  /** Entrada de la memoria de la ejecución [R60.18]. */
  | { type: 'supervisor.note'; nodeId: Id; text: string; files: string[]; /** Salió de una revisión con IA [R60.29]. */ reviewed?: boolean; /** Lo que el paso decidió por su cuenta [R72.10]. */ decided?: string[] }
  /** Nota que un paso deja a los siguientes, sacada de su salida [R72.11]. */
  | { type: 'memory.note'; nodeId: Id; text: string }
  /** Propuestas para la memoria del proyecto, al terminar la ejecución; ninguna se guarda sola [R76.8]. */
  | { type: 'memory.proposed'; proposals: MemoryProposal[]; usage?: { inputTokens: number; outputTokens: number; cachedTokens?: number; costUsd?: number } }
  /** Lo que la persona hizo con una propuesta [R76.11]. */
  | { type: 'memory.decided'; proposalId: string; decision: 'save' | 'discard'; entryId?: Id; edited?: boolean; by?: 'user' | 'assistant' }
  /** Resultado de una comprobación determinista del paso [R75.3]. */
  | { type: 'check.result'; nodeId: Id; checkId: string; label: string; kind: 'command' | 'files' | 'output' | 'schema'; ok: boolean; detail: string; durationMs: number }
  /** Lo que encontró el agente verificador [R75.15]. */
  | { type: 'verify.result'; nodeId: Id; met: boolean; findings: VerifyFinding[] }
  /** La persona dice si un aviso era un problema o no [R75.21]. */
  | { type: 'supervisor.feedback'; alertSeq: number; verdict: 'false-alarm' | 'confirmed'; note?: string; nodeId?: Id }
  /** El Supervisor empieza a vigilar [R60.28]. */
  | { type: 'supervisor.started'; review: boolean; model?: string }
  /** Empieza a revisar un paso con IA [R60.29]. */
  | { type: 'supervisor.reviewing'; nodeId: Id }
  /** Revisiones que no se pudieron hacer [R60.13][R60.15]. */
  | { type: 'supervisor.skipped'; count: number; reason: 'timeout' | 'failed' }
  /** Una rama en paralelo empieza a trabajar en su propio espacio [R73.7]; la ruta nunca sale en el evento. */
  | { type: 'workspace.opened'; regionId: Id; branchNodeIds: Id[]; strategy: 'git' | 'copy'; warning?: string; spaceId?: string; rescued?: boolean }
  /** Lo de una rama llegó al destino; `nodeId`, el nodo que las junta [R73.13]. */
  | { type: 'workspace.merged'; nodeId: Id; files: string[]; regionId?: Id; branchNodeIds?: Id[]; mergedByLines?: string[] }
  | { type: 'workspace.conflict'; nodeIds: Id[]; files: string[]; regionId?: Id; branchNodeIds?: Id[]; savedTo?: string }
  /** La persona (o un agente) resolvió un conflicto [R73.14][R73.15]. */
  | { type: 'workspace.resolved'; regionId: Id; nodeIds: Id[]; files: string[]; choice: 'target' | 'branch' | 'agent' }
  /** Una rama que falló o se canceló no se fusiona; lo cambiado queda aparte [R73.17]. */
  | { type: 'workspace.discarded'; regionId: Id; branchNodeIds: Id[]; files: string[] }
  | { type: 'iteration.snapshot'; loopId: Id; n: number; path: string }
  | {
      type: 'route.decided';
      fromNodeId: Id;
      /** Ids de los nodos destino elegidos. */
      chosen: Id[];
      mode: 'ai' | 'rules';
      reason: string;
    }
  | { type: 'edge.traversed'; edgeId: Id; fromNodeId: Id; toNodeId: Id; /** La parte enviada, si el origen reparte [R59.7]. */ input?: Payload }
  /** El paso no repartió bien su trabajo y se repite [R59.8]. */
  | { type: 'split.rejected'; nodeId: Id; attempt: number; problems: SplitProblem[] }
  | {
      type: 'loop.iteration';
      loopId: Id;
      n: number;
      max: number;
      verdict: 'continue' | 'done';
      reason?: string;
    }
  | {
      /** Decisión de una revisión: aprobado, rechazado (vuelve atrás o sigue por ✗) o agotado [R34.12]. */
      type: 'review.decided';
      nodeId: Id;
      round: number;
      max: number;
      verdict: 'approved' | 'rejected' | 'exhausted';
      /** `human`: la decidió el usuario; `reused`: ya se aprobó en la ejecución anterior [R53.3][R53.9]. */
      source: 'verdict' | 'ai' | 'human' | 'reused';
      reason?: string;
      /** Nodo al que vuelve cuando se recorre el retorno. */
      returnTo?: Id;
    }
  | { type: 'subdiagram.started'; nodeId: Id; templateId: Id; version: number | 'latest' }
  | { type: 'subdiagram.finished'; nodeId: Id; status: NodeStatus }
  | {
      /** Resultado del nodo «Transformar»: intentos usados, errores de formato y huecos vacíos [R37.10]. */
      type: 'transform.done';
      nodeId: Id;
      mode: 'rules' | 'ai';
      format: TransformFormat;
      attempts: number;
      ok: boolean;
      errors?: string[];
      warnings?: string[];
    }
  | {
      /** Entregable compuesto por la Salida del nivel principal [R46.7]. */
      type: 'deliverable.done';
      nodeId: Id;
      ok: boolean;
      fileName: string;
      markdown: string;
      json?: string;
      links?: DeliverableLinks;
      items: DeliverableItemResult[];
    }
  | { type: 'error'; nodeId?: Id; message: string; retriable: boolean };

export type RunEvent = EventBody & {
  runId: Id;
  /** Estrictamente creciente por ejecución, empieza en 1. */
  seq: number;
  ts: string;
  /** Ruta de nodos contenedores (bucles/subdiagramas) hasta el emisor. Ausente en el nivel raíz. */
  nodePath?: Id[];
};

export type EventListener = (event: RunEvent) => void;

export class EventBus {
  private seq = 0;
  private readonly log: RunEvent[] = [];
  private readonly listeners = new Set<EventListener>();
  /** Eventos por entregar: el que emite un oyente espera a que acabe el actual [R2.9]. */
  private readonly outbox: RunEvent[] = [];
  private delivering = false;

  constructor(
    readonly runId: Id,
    private readonly now: () => Date = () => new Date(),
    /** Se aplica a todo lo que entra en el log (por defecto, oculta claves y tokens). */
    private readonly redact: (value: unknown) => unknown = redactSecrets,
  ) {}

  emit(body: EventBody, nodePath: readonly Id[] = []): RunEvent {
    const event = {
      ...(this.redact(body) as EventBody),
      runId: this.runId,
      seq: ++this.seq,
      ts: this.now().toISOString(),
      ...(nodePath.length > 0 ? { nodePath: [...nodePath] } : {}),
    } as RunEvent;
    this.log.push(event);
    this.outbox.push(event);
    if (!this.delivering) this.deliver();
    return event;
  }

  private deliver(): void {
    this.delivering = true;
    for (let next = this.outbox.shift(); next; next = this.outbox.shift()) {
      for (const listener of [...this.listeners]) {
        try {
          listener(next);
        } catch {
          // Un listener defectuoso nunca debe romper la ejecución.
        }
      }
    }
    this.delivering = false;
  }

  /**
   * Suscribe un listener. Con `fromSeq` primero recibe el historial desde ese número
   * (útil para reconectar la UI a una ejecución en curso) y después los eventos en vivo.
   */
  subscribe(listener: EventListener, opts: { fromSeq?: number } = {}): () => void {
    if (opts.fromSeq !== undefined) {
      for (const event of this.log) {
        if (event.seq >= opts.fromSeq) listener(event);
      }
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  history(): readonly RunEvent[] {
    return this.log;
  }
}
