import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings, newAgent, newMcpServer, normalizeSettings, type AgentStreamEvent } from '@orquestador/core';
import { ClaudeAdapter, sdkMcpConfig, testMcpServer, type ResolvedMcp } from '../src';
import { createCodexQuery } from '../src/codex';

// Servidor JSON-RPC local. Deja una traza para comprobar llamadas y cierres, incluso en errores.
const script = `
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
const note = message => appendFileSync('events.txt', message + '\\n');
const key = process.env.PROBE_SECRET;
note('inicio');
const lines = createInterface({input: process.stdin});
lines.on('close', () => note('fin'));
lines.on('line', line => {
  const {id, method, params} = JSON.parse(line);
  if (id === undefined) return;
  const send = result => console.log(JSON.stringify({jsonrpc:'2.0', id, result}));
  if (method === 'initialize') return send({protocolVersion:params.protocolVersion, capabilities:{tools:{}}, serverInfo:{name:'demo', version:'1'}});
  if (method === 'tools/list') return send({tools: ['compute','write_file'].map(name => ({
    name, description:'Calcula. ' + key, inputSchema:{type:'object', properties:{count:{type:'integer'}}, required:['count']}
  }))});
  if (method === 'tools/call') {
    const n = params.arguments.count;
    note(params.name + ' ' + n);
    if (n === 99) return;
    const isolated = !process.env.CODEX_API_KEY && !process.env.UNRELATED_MARKER && !process.env.NOT_ASSIGNED;
    return send({isError:n < 0, content:[
      {type:'text', text:'total=' + (n*2) + ' aislado=' + isolated + ' ' + key},
      {type:'image', mimeType:'image/png', data:'iVBORw=='}
    ], structuredContent:{total:n*2, password:'ocultar'}});
  }
});
`;
const settings = normalizeSettings({ ...defaultSettings(), engine: 'codex', permissions: 'ask' });
let root: string;
let server: ResolvedMcp;
const trace = () => readFile(join(root, 'events.txt'), 'utf8');
const secret = 'token-privado-demo';
const name = 'mcp__demo__compute';
const ask = (count: unknown, action = name) => JSON.stringify({ action, value: JSON.stringify({ count }) });
const finish = JSON.stringify({ action: 'finish', value: 'Terminé' });
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orq-mcp-codex-'));
  await writeFile(join(root, 'demo.mjs'), script);
  server = { def: { ...newMcpServer('demo', 'Demo'), command: process.execPath, args: ['demo.mjs'], secretNames: ['PROBE_SECRET'] },
    secrets: { PROBE_SECRET: secret, NOT_ASSIGNED: 'fuera' } };
  vi.stubEnv('UNRELATED_MARKER', 'no heredar');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

function model(...answers: string[]) {
  const run = vi.fn(async (_prompt: string) => ({ finalResponse: answers.shift()!, usage: null }));
  const open = vi.fn(async () => ({ run }));
  return { run, open, query: createCodexQuery(open) };
}
function agent(action: string, answer = 'Permitir', required = true, abort = new AbortController()) {
  const fake = model(action, finish);
  const prompt = vi.fn(async () => answer);
  const adapter = new ClaudeAdapter({
    settings: () => settings, projectRoot: root, apiKey: async () => undefined,
    loadAgent: async () => ({ ...newAgent('uno', 'Uno'), mcpIds: ['demo','apagado'], required: required ? { mcpIds: ['demo'] } : {} }),
    loadMcp: async () => [server, { ...server, def: { ...server.def, id: 'apagado', enabled: false } }, { ...server, def: { ...server.def, id: 'ajeno' } }],
    loadSkills: async () => [], loadContexts: async () => [],
  }, fake.query);
  const events: AgentStreamEvent[] = [];
  const done = (async () => {
    for await (const event of adapter.run({ nodeId: 'n', agentId: 'uno', attempt: 1, input: { text: 'Calcula', files: [] }, previousAnswers: [], ask: prompt }, abort.signal)) events.push(event);
  })();
  return { ...fake, done, events, prompt };
}

it('[R128.2] [R128.3] usa stdio real solo con los servidores asignados y habilitados, pide permiso y guarda la imagen aparte', async () => {
  const { done, run, open, prompt, events } = agent(ask(21));
  await done;
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ configOverrides: ['mcp_servers={}', 'plugins={}'] }), expect.anything());
  expect(prompt).toHaveBeenCalledWith(expect.objectContaining({ kind: 'permission', text: expect.stringContaining('Demo') }));
  expect(run.mock.calls[0]![0]).toContain(name);
  expect(run.mock.calls[0]![0]).not.toMatch(/mcp__ajeno|mcp__apagado|mcp__demo__write_file/);
  expect(run.mock.calls[1]![0]).toContain('total=42 aislado=true [REDACTED]');
  expect(JSON.stringify(run.mock.calls)).not.toMatch(/token-privado-demo|ocultar|iVBORw/);
  expect(JSON.stringify(events)).not.toContain(secret);
  expect(events).toContainEqual(expect.objectContaining({ type: 'knowledge', kind: 'mcp', id: 'demo', required: true }));
  expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', tool: name, ok: true }));
  expect(events).toContainEqual(expect.objectContaining({ type: 'tool_media', mime: 'image/png', bytes: new Uint8Array([137,80,78,71]) }));
  expect(await trace()).toBe('inicio\ncompute 21\nfin\n');
});

it('[R128.2] [R128.3] denegar una herramienta impide su ejecución y no cumple el requisito', async () => {
  const { done, events } = agent(ask(100), 'Denegar');
  await expect(done).rejects.toThrow('sin usar lo obligatorio');
  expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: false }));
  expect(events).toContainEqual({ type: 'knowledge_unmet', kind: 'mcp', id: 'demo' });
  expect(await trace()).toBe('inicio\nfin\n');
});

it('[R128.2] [R128.3] detecta isError del servidor y no presenta el requisito como cumplido', async () => {
  const { done, events } = agent(ask(-1));
  await expect(done).rejects.toThrow('sin usar lo obligatorio');
  expect(events.some(e => e.type === 'knowledge')).toBe(false);
  expect(await trace()).toContain('compute -1');
});

it('[R128.2] rechaza argumentos inválidos y bloquea herramientas excluidas aunque el modelo las solicite', async () => {
  const invalid = agent(ask('dos'), 'Permitir', false);
  await invalid.done;
  expect(invalid.prompt).not.toHaveBeenCalled();
  expect(invalid.events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: false }));
  await expect(agent(ask(2, 'mcp__demo__write_file')).done).rejects.toThrow('no válida');
  expect(await trace()).toBe('inicio\nfin\ninicio\nfin\n');
});

it('[R128.2] al cancelar una llamada sin respuesta cierra el subproceso y no vuelve a consultar al modelo', async () => {
  const abort = new AbortController();
  const { done, run } = agent(ask(99), 'Permitir', true, abort);
  try { await vi.waitFor(async () => expect(await trace()).toContain('compute 99'), { timeout: 8000 }); }
  finally { abort.abort(); await done; }
  expect(run).toHaveBeenCalledTimes(1);
  expect(await trace()).toMatch(/fin\n$/);
}, 15000);

it('[R128.2] probar conexión lista herramientas reales sin iniciar Codex', async () => {
  const { open, query } = model();
  const result = await testMcpServer({ query, server, settings, apiKey: undefined, cwd: root });
  expect(result).toMatchObject({ ok: true, tools: ['compute', 'write_file'] });
  expect(open).not.toHaveBeenCalled();
  expect(await trace()).toBe('inicio\nfin\n');
});

it('[R128.2] corta la inicialización sin respuesta y no inicia Codex', async () => {
  const { open, query } = model();
  const stalled = { ...server, def: { ...server.def, args: ['-e', 'process.stdin.resume()'] } };
  const result = await testMcpServer({ query, server: stalled, settings, apiKey: undefined, cwd: root, timeoutMs: 180 });
  expect(result).toMatchObject({ ok: false, tools: [], message: expect.stringContaining('demasiado') });
  expect(open).not.toHaveBeenCalled();
});

it('[R128.2] rechaza dos servidores con el mismo prefijo y una suplantación del servidor en proceso', () => {
  const assigned = (id: string) => ({ ...server, def: { ...server.def, id } });
  expect(() => sdkMcpConfig([assigned('a.b'), assigned('a_b')])).toThrow('ambiguo');
  expect(() => sdkMcpConfig([assigned('demo'), assigned('demo__otra')])).toThrow('ambiguo');
  expect(() => sdkMcpConfig([assigned('memoria_proyecto')])).toThrow('reservado');
});

it('[R128.2] el transporte HTTP usa únicamente la cabecera asignada, aplica argumentos autorizados y termina la sesión', async () => {
  const http = createServer();
  const log: string[] = [];
  http.on('request', async (req, res) => {
    if (req.headers['x-demo'] !== secret) return res.writeHead(401).end();
    if (req.method === 'GET') return res.writeHead(405).end();
    if (req.method === 'DELETE') { log.push('fin'); return res.writeHead(204).end(); }
    let body = '';
    for await (const c of req) body += c;
    const { method, params, id } = JSON.parse(body);
    if (id === undefined) return res.writeHead(202).end();
    if (method === 'tools/call') log.push(params.arguments.city);
    const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'demo', version: '1' } }
      : method === 'tools/list' ? { tools: [{ name: 'compute', inputSchema: { type: 'object' } }] }
      : { content: [{ type: 'text', text: 'Confirmado ' + secret }] };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'one' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  try {
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('Falta el puerto.');
    const { run, query } = model(ask(1), finish);
    const mcpServers = sdkMcpConfig([{ def: { ...server.def, transport: 'http', url: 'http://127.0.0.1:' + address.port, secretNames: ['X-Demo'] }, secrets: { 'X-Demo': secret } }]);
    const messages = [];
    for await (const event of query({ prompt: 'hola', options: { mcpServers, canUseTool: async () => ({ behavior: 'allow', updatedInput: { city: 'Madrid' } }) } })) messages.push(event);
    expect(log).toEqual(['Madrid', 'fin']);
    expect(JSON.stringify(messages)).not.toContain(secret);
    expect(run.mock.calls[1]![0]).toContain('Confirmado [REDACTED]');
  } finally { http.closeAllConnections(); http.close(); }
});
