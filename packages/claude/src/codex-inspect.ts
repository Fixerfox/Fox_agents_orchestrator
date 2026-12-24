import { randomUUID } from 'node:crypto';
import { runLocal } from './codex-files';
import type { ClaudeQueryOptions, SdkMessage } from './sdk-types';

export const INSPECT = 'Para explorar carpetas y archivos independientes en un turno usa action=Inspect con value serializado {"queries":[{"path":"."},{"file_path":"a.ts","find":["uno","dos"]}]}. Hasta 12 consultas simples Glob (path) o Read (file_path), sin anidar. Resultados en orden.';

export function toolPayload(action: string, failed: boolean, text: string) {
  const part = text.slice(0, 60000);
  // Conservar los literales del servidor, incluso números mayores que MAX_SAFE_INTEGER.
  if (/^\s*[{[]/.test(part)) {
    try {
      JSON.parse(part);
      return '{"action":' + JSON.stringify(action) + ',"failed":' + failed + ',"result":' + part + '}';
    } catch { /* Texto libre o recortado. */ }
  }
  return JSON.stringify({ action, failed, result: part });
}

export async function* inspect(options: ClaudeQueryOptions, queries: unknown, pages: Map<string,string>): AsyncGenerator<SdkMessage,string> {
  if (!Array.isArray(queries) || !queries.length || queries.length > 12 ||
      queries.some(q => !q || typeof q !== 'object' || Array.isArray(q) ||
        Object.keys(q).some(k => !['file_path','path','find','limit','offset','refresh'].includes(k)) ||
        ('file_path' in q) === ('path' in q) || typeof (q.file_path ?? q.path) !== 'string'))
    return 'Inspect requiere de 1 a 12 consultas simples de lectura.';
  const results: string[] = [];
  let left = 24000;
  for (const query of queries) {
    options.abortController?.signal.throwIfAborted();
    if (left < 120) {
      results.push(JSON.stringify({ pending: queries.length - results.length }));
      break;
    }
    const name = query.file_path !== undefined ? 'Read' : 'Glob';
    const input = { ...query, limit: Math.min(left - 100, Math.max(1, Number(query.limit) || 3500)) };
    const id = randomUUID();
    yield { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } };
    options.abortController?.signal.throwIfAborted();
    let content: string;
    let failed = false;
    try { content = await runLocal(options, name, input, id, pages); }
    catch {
      options.abortController?.signal.throwIfAborted();
      failed = true;
      content = 'Consulta no disponible, inválida o denegada.';
    }
    left -= content.length;
    yield { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: failed }] } };
    results.push(JSON.stringify({ failed, content }));
  }
  return '{"action":"Inspect","results":[' + results.join(',') + ']}';
}
