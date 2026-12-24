import { redactString, redactWith } from '@orquestador/core';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ClaudeQueryOptions, SdkMcpServer } from './sdk-types';

const DISCOVERY_MS = 20_000;
const CALL_MS = 60_000;
const OUTPUT_CHARS = 60_000;
const MEDIA_CHARS = 12_000_000;
const MAX_TOOLS = 256;
type Image = { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };
type Action = {
  description: string;
  inputSchema: unknown;
  validate(input: unknown): boolean;
  call(input: Record<string, unknown>): ReturnType<Client['callTool']>;
};

/** Un cliente por servidor y consulta. Las credenciales y los transportes nunca salen del proceso principal. */
async function connect(server: SdkMcpServer, cwd: string | undefined, signal: AbortSignal | undefined) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const client = new Client({ name: 'orquestador', version: '1' });
  let terminate: (() => Promise<void>) | undefined;
  const close = async () => {
    await terminate?.().catch(() => undefined);
    await client.close().catch(() => undefined);
  };
  const deadline = AbortSignal.timeout(DISCOVERY_MS);
  const discovery = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let initializing = true;
  try {
    if (server.type === 'stdio') {
      const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
      discovery.throwIfAborted();
      // El SDK usa shell:false y un entorno mínimo. No hereda las claves del motor ni de otros servidores.
      const transport = new StdioClientTransport({ ...server, cwd, stderr: 'ignore', maxBufferSize: 16 * 1024 * 1024 });
      await client.connect(transport, { signal: discovery, timeout: DISCOVERY_MS });
    } else {
      const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
      discovery.throwIfAborted();
      const url = new URL(server.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Dirección MCP no válida.');
      const transport = new StreamableHTTPClientTransport(url, {
        requestInit: { headers: server.headers },
        fetch: (input, init) => {
          const limits = [AbortSignal.timeout(init?.method === 'DELETE' ? 2000 : CALL_MS)];
          if (init?.signal) limits.push(init.signal);
          if (initializing) limits.push(discovery);
          if (signal && init?.method !== 'DELETE') limits.push(signal);
          return fetch(input, { ...init, redirect: 'error', signal: AbortSignal.any(limits) });
        },
      });
      terminate = async () => { if (transport.sessionId) await transport.terminateSession(); };
      await client.connect(transport, { signal: discovery, timeout: DISCOVERY_MS });
    }
    const tools: Awaited<ReturnType<Client['listTools']>>['tools'] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 16; page++) {
      discovery.throwIfAborted();
      const result = await client.listTools({ cursor }, { signal: discovery, timeout: DISCOVERY_MS });
      tools.push(...result.tools.slice(0, MAX_TOOLS - tools.length));
      cursor = result.nextCursor;
      if (!cursor || tools.length >= MAX_TOOLS) break;
    }
    initializing = false;
    return { client, tools, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Solo se pasan al modelo esquemas públicos y resultados de texto. Las imágenes viajan por tool_media. */
export class CodexMcp {
  readonly tools = new Map<string, Action>();
  readonly status: { name: string; status: string }[] = [];
  private readonly connections: (() => Promise<void>)[] = [];
  private readonly secrets: string[] = [];
  private readonly clean = redactWith(() => this.secrets);
  private text(value: string) {
    let out = redactString(value);
    for (const secret of this.secrets) if (secret) out = out.replaceAll(secret, '[REDACTED]');
    return out;
  }

  private resultText(text: string) {
    if (/^\s*[{[]/.test(text)) {
      try { return JSON.stringify(this.clean(JSON.parse(text))); } catch { /* Texto libre. */ }
    }
    return text;
  }

  async discover(options: ClaudeQueryOptions) {
    // Los servidores en proceso de la propia aplicación se resuelven aparte, por identidad.
    const assigned = Object.entries(options.mcpServers ?? {}).filter(([, server]) => server.type === 'stdio' || server.type === 'http');
    if (!assigned.length) return;
    for (const [, server] of assigned) {
      for (const secret of Object.values((server.type === 'stdio' ? server.env : server.headers) ?? {})) {
        this.secrets.push(secret);
        const token = /^(?:Bearer|Basic)\s+(\S+)$/i.exec(secret)?.[1];
        if (token) this.secrets.push(token);
      }
    }
    const signal = options.abortController?.signal;
    const { AjvJsonSchemaValidator } = await import('@modelcontextprotocol/sdk/validation/ajv');
    const load = async ([key, server]: [string, SdkMcpServer]) => {
      if (signal?.aborted) return;
      const state = { name: key, status: 'failed' };
      this.status.push(state);
      try {
        const { tools, client, close } = await connect(server, options.cwd, signal);
        this.connections.push(close);
        const validator = new AjvJsonSchemaValidator();
        state.status = 'connected';
        for (const tool of tools) {
          const name = 'mcp__' + key + '__' + tool.name;
          if (options.disallowedTools?.includes(name) || this.tools.has(name) || this.text(name) !== name) continue;
          const schema = JSON.stringify(tool.inputSchema);
          if (schema.length > 32_000 || this.text(schema) !== schema || tool.inputSchema['$async']) continue;
          try {
            const validate = (tool.inputSchema['$id'] ? new AjvJsonSchemaValidator() : validator).getValidator(tool.inputSchema);
            this.tools.set(name, {
              inputSchema: tool.inputSchema, description: this.text(tool.description ?? '').slice(0, 1000),
              validate: args => validate(args).valid,
              call: args => client.callTool({ name: tool.name, arguments: args }, undefined, { signal, timeout: CALL_MS }),
            });
          } catch { /* Un esquema no compatible no debe inutilizar las demás herramientas. */ }
        }
      } catch { /* El error del transporte puede incluir credenciales. Solo se comunica el estado. */ }
    };
    for (let i = 0; i < assigned.length; i += 4) {
      signal?.throwIfAborted();
      await Promise.all(assigned.slice(i, i + 4).map(load));
    }
    signal?.throwIfAborted();
  }

  async invoke(options: ClaudeQueryOptions, name: string, args: Record<string, unknown>, id: string) {
    const action = this.tools.get(name);
    if (!action || options.disallowedTools?.includes(name)) throw new Error('Herramienta MCP no disponible.');
    if (!action.validate(args)) throw new Error('Los argumentos no cumplen el esquema de la herramienta.');
    const signal = options.abortController?.signal;
    signal?.throwIfAborted();
    const decision = await options.canUseTool?.(name, args, { toolUseID: id, signal });
    if (decision?.behavior !== 'allow') throw new Error(this.text(decision?.message ?? 'Permiso denegado.'));
    if (!action.validate(decision.updatedInput)) throw new Error('Los argumentos autorizados no cumplen el esquema.');
    signal?.throwIfAborted();
    try {
      const result = await action.call(decision.updatedInput);
      if (!Array.isArray(result.content)) throw new Error('Respuesta MCP no válida.');
      const images: Image[] = [];
      const lines: string[] = [];
      let space = MEDIA_CHARS;
      for (const item of result.content) {
        if (item.type === 'text') lines.push(this.resultText(item.text));
        if (item.type === 'resource' && 'text' in item.resource) lines.push(this.resultText(item.resource.text));
        if (item.type === 'image' && item.mimeType.startsWith('image/') && item.data.length <= space) {
          space -= item.data.length;
          images.push({ type: 'image', source: { type: 'base64', media_type: item.mimeType, data: item.data } });
        }
      }
      const structured = result.structuredContent ? JSON.stringify(this.clean(result.structuredContent)) : undefined;
      const bodies = lines.map(line => {
        try { return JSON.parse(line); } catch { return undefined; }
      });
      if (structured && !bodies.some(body => JSON.stringify(body) === structured)) lines.push(structured);
      const rejected = (result.structuredContent as { success?: unknown } | undefined)?.success === false || bodies.some(body => body?.success === false);
      if (images.length) lines.push('Imágenes disponibles en la galería: ' + images.length);
      const text = this.text(lines.join('\n')).slice(0, OUTPUT_CHARS);
      return { text, images, failed: !!result.isError || rejected };
    } catch {
      signal?.throwIfAborted();
      throw new Error('El servidor MCP no respondió correctamente o agotó el tiempo de espera.');
    }
  }

  async close() {
    await Promise.all(this.connections.splice(0).map(close => close()));
    this.tools.clear();
    this.secrets.length = 0;
  }
}
