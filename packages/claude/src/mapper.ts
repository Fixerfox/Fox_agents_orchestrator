import { AgentError, type AgentStreamEvent, type ReportedUsage } from '@orquestador/core';
import { explainAssistantError, explainResult, scrub } from './errors';
import type { SdkMessage } from './sdk-types';

interface Block {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
  source?: { type?: string; media_type?: string; data?: string };
}

const MAX_OUTPUT = 4000;

/** Imágenes de un resultado de herramienta (bloques `image` en base64) [R100.5]. */
function imagesOf(content: unknown): { mime: string; bytes: Uint8Array }[] {
  if (!Array.isArray(content)) return [];
  const out: { mime: string; bytes: Uint8Array }[] = [];
  for (const c of content as Block[]) {
    const src = c && typeof c === 'object' && c.type === 'image' ? c.source : undefined;
    if (src?.type !== 'base64' || typeof src.data !== 'string' || !src.media_type?.startsWith('image/')) continue;
    out.push({ mime: src.media_type, bytes: new Uint8Array(Buffer.from(src.data, 'base64')) });
  }
  return out;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c && typeof c === 'object' && 'text' in c ? String((c as Block).text ?? '') : '')).join('');
  return '';
}

/** Traduce mensajes del SDK en eventos del orquestador, recordando qué herramienta es cada resultado [R27.5][R27.6]. */
export class MessageMapper {
  private readonly tools = new Map<string, string>();
  /** Contexto de la última llamada al modelo [R109.6]. */
  private lastContext = 0;
  constructor(
    private readonly secret?: string,
    /** Presupuesto del intento, para decirlo si se pasa [R77.9]. */
    private readonly maxBudgetUsd?: number,
  ) {}

  /** El uso de un resultado, aunque sea un error: lo gastado cuenta igual [R77.9]. */
  usageOf(msg: SdkMessage): AgentStreamEvent[] {
    if (msg.type !== 'result' || !msg.usage) return [];
    return [this.usage(msg)];
  }

  /** Se continúa una sesión anterior: el evento `session` lo dice [R109.4]. */
  resumed = false;
  codexCumulative = false;
  /** Lo que el SDK ya dio de la sesión que se continúa [R109.23]. */
  previous: ReportedUsage | undefined;
  /** Entrada de cada llamada de esta tanda, una vez por mensaje [R109.23]. */
  private readonly calls = new Map<string, number>();

  map(msg: SdkMessage): AgentStreamEvent[] {
    // La sesión del SDK, para poder continuarla en el siguiente intento [R109.4].
    if (msg.type === 'system' && msg.subtype === 'init' && typeof msg.session_id === 'string' && msg.session_id) {
      return [{ type: 'session', sessionId: msg.session_id, ...(this.resumed ? { resumed: true } : {}) }];
    }
    if (this.codexCumulative && msg.type === 'system' && msg.subtype === 'codex_usage' && msg.usage) {
      const current = this.usage(msg);
      if (current.type === 'usage') this.previous = current.reported ?? reportedOf(current);
      return [current];
    }
    if (msg.type === 'assistant') {
      if (msg.error) throw explainAssistantError(msg.error);
      // Lo que ocupa el contexto en esta llamada: decide si conviene continuar la sesión [R109.6].
      const u = msg.message?.usage;
      if (u) {
        this.lastContext = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        this.calls.set(msg.message?.id ?? `#${this.calls.size}`, this.lastContext);
      }
      const out: AgentStreamEvent[] = [];
      for (const b of asBlocks(msg.message?.content)) {
        if (b.type === 'text' && b.text) out.push({ type: 'token', text: scrub(b.text, this.secret) });
        else if (b.type === 'tool_use' && b.name) {
          if (b.id) this.tools.set(b.id, b.name);
          out.push({ type: 'tool_call', tool: b.name, input: b.input ?? {} });
        }
      }
      return out;
    }
    if (msg.type === 'user') {
      const out: AgentStreamEvent[] = [];
      for (const b of asBlocks(msg.message?.content)) {
        if (b.type !== 'tool_result') continue;
        const output = scrub(textOf(b.content), this.secret);
        out.push({
          type: 'tool_result',
          tool: (b.tool_use_id && this.tools.get(b.tool_use_id)) || 'herramienta',
          ok: !b.is_error,
          ...(output ? { output: output.length > MAX_OUTPUT ? `${output.slice(0, MAX_OUTPUT)}…` : output } : {}),
          ...(b.tool_use_id ? { id: b.tool_use_id } : {}),
        });
        // Las imágenes van aparte: el texto no las lleva y el núcleo decide si se guardan [R100.5].
        const tool = (b.tool_use_id && this.tools.get(b.tool_use_id)) || 'herramienta';
        for (const img of imagesOf(b.content)) out.push({ type: 'tool_media', tool, mime: img.mime, bytes: img.bytes, ...(b.tool_use_id ? { id: b.tool_use_id } : {}) });
      }
      return out;
    }
    if (msg.type === 'result') {
      if (msg.is_error || (msg.subtype && msg.subtype !== 'success')) throw explainResult(msg.subtype, msg.errors, msg.result, this.secret, this.maxBudgetUsd);
      if (typeof msg.result !== 'string') throw new AgentError('Claude terminó sin devolver un resultado.', false);
      const out: AgentStreamEvent[] = [];
      if (msg.usage) out.push(this.usage(msg));
      out.push({ type: 'result', text: scrub(msg.result, this.secret) });
      return out;
    }
    return [];
  }

  /**
   * El uso del resultado. Al continuar una sesión, si su total vuelve a incluir lo ya contado (el de esta tanda se
   * parece más a «total − lo anterior» que al total), se resta: así el presupuesto no cuenta dos veces [R109.23].
   */
  private usage(msg: SdkMessage): AgentStreamEvent {
    const ev = usageEvent(msg, this.lastContext) as Extract<AgentStreamEvent, { type: 'usage' }>;
    // Codex informa del acumulado, una cota conservadora para el límite de contexto de R109.6.
    if (this.codexCumulative && !ev.lastContextTokens) ev.lastContextTokens = ev.inputTokens;
    const p = this.previous;
    // Sin restar, el evento ya es el total tal como lo dio el SDK.
    if (!p || !this.codexCumulative && !cumulative(ev.inputTokens, p.inputTokens, [...this.calls.values()].reduce((a, b) => a + b, 0))) return ev;
    const reported = reportedOf(ev);
    const minus = (a: number | undefined, b: number | undefined) => Math.max(0, (a ?? 0) - (b ?? 0));
    const cached = minus(ev.cachedTokens, p.cachedTokens);
    const written = minus(ev.cacheWriteTokens, p.cacheWriteTokens);
    const turns = minus(ev.turns, this.codexCumulative ? 0 : p.turns);
    return {
      type: 'usage',
      reported,
      ...(ev.lastContextTokens ? { lastContextTokens: ev.lastContextTokens } : {}),
      inputTokens: minus(ev.inputTokens, p.inputTokens),
      outputTokens: minus(ev.outputTokens, p.outputTokens),
      ...(cached > 0 ? { cachedTokens: cached } : {}),
      ...(written > 0 ? { cacheWriteTokens: written } : {}),
      ...(turns > 0 ? { turns } : {}),
      ...(ev.costUsd !== undefined ? { costUsd: minus(ev.costUsd, p.costUsd) } : {}),
    };
  }
}

/** Los totales de un evento de uso, tal como los dio el SDK [R109.23]. */
export const reportedOf = (ev: Extract<AgentStreamEvent, { type: 'usage' }>): ReportedUsage => ({
  inputTokens: ev.inputTokens,
  outputTokens: ev.outputTokens,
  ...(ev.cachedTokens ? { cachedTokens: ev.cachedTokens } : {}),
  ...(ev.cacheWriteTokens ? { cacheWriteTokens: ev.cacheWriteTokens } : {}),
  ...(ev.turns ? { turns: ev.turns } : {}),
  ...(ev.costUsd !== undefined ? { costUsd: ev.costUsd } : {}),
});

/**
 * ¿El total del resultado incluye lo de la sesión anterior? Se compara con la entrada de las llamadas de esta tanda.
 * Sin esa medida no se resta nada: contar de más para antes, contar de menos deja gastar de más [R109.23].
 */
export function cumulative(total: number, previous: number, thisRound: number): boolean {
  if (thisRound <= 0 || previous <= 0 || total < previous) return false;
  return Math.abs(total - previous - thisRound) < Math.abs(total - thisRound);
}

/** Uso de un resultado: la entrada es todo lo que lee Claude, también lo escrito y leído de la caché [R83.1][R83.2]. */
function usageEvent(msg: SdkMessage, lastContext = 0): AgentStreamEvent {
  const u = msg.usage ?? {};
  const cached = u.cache_read_input_tokens ?? 0;
  const written = u.cache_creation_input_tokens ?? 0;
  return {
    type: 'usage',
    inputTokens: (u.input_tokens ?? 0) + written + cached,
    outputTokens: u.output_tokens ?? 0,
    ...(cached > 0 ? { cachedTokens: cached } : {}),
    // Lo escrito en caché aparte: es la parte cara de la entrada [R109.1].
    ...(written > 0 ? { cacheWriteTokens: written } : {}),
    ...(typeof msg.num_turns === 'number' && msg.num_turns > 0 ? { turns: msg.num_turns } : {}),
    ...(lastContext > 0 ? { lastContextTokens: lastContext } : {}),
    ...(typeof msg.total_cost_usd === 'number' ? { costUsd: msg.total_cost_usd } : {}),
  };
}

function asBlocks(content: unknown): Block[] {
  return Array.isArray(content) ? (content.filter((b) => b && typeof b === 'object') as Block[]) : [];
}
