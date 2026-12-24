import path from 'node:path';
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { isSensitivePath } from './assistant-read';
import type { ClaudeQueryOptions } from './sdk-types';

const descriptions = {
  Read: 'Leer texto {file_path, find?: literal o lista de hasta 12 literales alternativos para filtrar líneas en una pasada, offset?: caracteres desde 0, limit?: hasta 16000, por defecto 3500}. Para varias fuentes usa UNA llamada {files:[{file_path, find?, offset?, limit?}, ...]} hasta 12 archivos y 24000 caracteres totales. Usa find para localizar fragmentos. Reutiliza páginas sin cambios o pide refresh:true para repetir el texto. ',
  Glob: 'Listar una carpeta {path, find?: parte del nombre, offset?: caracteres}, sin recursión. refresh:true repite el listado. Usa "." para la raíz.',
  Write: 'Crear o sustituir un archivo de texto {file_path, content}. Se coteja con el disco automáticamente, no releas solo para confirmar el guardado. Si es la última acción y ya verificaste tu trabajo, incluye finish (texto final completo con entrega y handoff) para terminar al comprobarse el guardado. Si faltan pruebas, omítelo.',
  AskUserQuestion: 'Preguntar {questions:[{question,header,options:[{label,description}],multiSelect:false}]}.',
};

export function localTools(options: ClaudeQueryOptions) {
  const enabled = Array.isArray(options.tools) ? options.tools : ['Read', 'Glob'];
  return Object.entries(descriptions).filter(([name]) => enabled.includes(name)).map(([name, description]) => ({ name, description }));
}

const blocked = (file: string) => isSensitivePath(file) || /(^|[\\/])\.(git|codex|claude)([\\/]|$)/i.test(file);

async function checkedPath(root: string, file: string) {
  const rel = path.relative(root, path.resolve(root, file));
  if (rel.startsWith('..') || path.isAbsolute(rel) || blocked(rel) || /[:\0]/.test(rel)) throw new Error('Ruta no permitida.');
  let current = root;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    const stat = await lstat(current).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
      return undefined;
    });
    if (stat && (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink > 1)))) throw new Error('Enlace o archivo especial no permitido.');
  }
  return current;
}

function pageParts(text: string, args: Record<string, unknown>) {
  const offset = Math.max(0, Math.floor(Number(args['offset']) || 0));
  const size = Math.min(16000, Math.max(1, Math.floor(Number(args['limit']) || 3500)));
  const find = typeof args['find'] === 'string' ? args['find'].trim().toLowerCase() : '';
  const list = args['find'];
  const filters = find ? [find] : [];
  if (Array.isArray(list)) {
    if (!list.length || list.length > 12 || list.some(v => typeof v !== 'string' || !v.trim() || v.length > 512))
      throw new Error('Indica de 1 a 12 literales no vacíos de hasta 512 caracteres.');
    for (const value of list) filters.push(value.trim().toLowerCase());
  }
  const content = filters.length ? text.split('\n').filter(line => {
    const lower = line.toLowerCase();
    return filters.some(term => lower.includes(term));
  }).join('\n') : text;
  const end = offset + size;
  const more = end < content.length ? '\n[Continúa con los mismos filtros y offset=' + end + ']' : '';
  return { body: content.slice(offset, end), more, offset, filters };
}

export function readPage(text: string, args: Record<string, unknown>) {
  const { body, more } = pageParts(text, args);
  return body + more;
}

function remember(pages: Map<string, string>, key: string, offset: number, body: string) {
  pages.delete(key);
  if (body.length < 512) return;
  if (pages.size >= 24) pages.delete(pages.keys().next().value!);
  pages.set(key, JSON.stringify([offset, body.slice(0, 16000)]));
}

function compactPage(text: string, args: Record<string, unknown>, action: string, target: string, pages?: Map<string,string>) {
  const { body, offset, more, filters } = pageParts(text, args);
  if (!pages) return body + more;
  const key = JSON.stringify([action, target, filters]);
  const prior = pages.get(key);
  if (prior && !args['refresh']) {
    const [start, previous]: [number, string] = JSON.parse(prior);
    const overlap = Math.min(start + previous.length - offset, body.length);
    if (offset >= start && overlap >= 512 &&
        previous.slice(offset - start, offset - start + overlap) === body.slice(0, overlap)) {
      const end = offset + overlap;
      const note = '[Coincide el tramo [' + offset + ',' + end + '). refresh:true repite el texto.]';
      if (overlap === body.length) return note + (more || ' [Fin en ' + end + ']');
      remember(pages, key, offset, body);
      return note + '\n' + body.slice(overlap) + more;
    }
  }
  remember(pages, key, offset, body);
  return body + more;
}

export async function runLocal(options: ClaudeQueryOptions, action: string, args: Record<string, unknown>, id: string, seenPages?: Map<string, string>, verifyWrite = false): Promise<string> {
  if (!options.cwd || !localTools(options).some(t => t.name === action)) throw new Error('Herramienta no disponible.');
  const signal = options.abortController?.signal;
  if (action === 'Read' && args['files'] !== undefined) {
    const files = args['files'];
    if (!Array.isArray(files) || !files.length || files.length > 12) throw new Error('Agrupa de 1 a 12 lecturas.');
    let remaining = 24000;
    const pages = [];
    for (const [index, item] of files.entries()) {
      signal?.throwIfAborted();
      if (typeof item?.file_path !== 'string' || item.file_path.length > 512 || item.files !== undefined)
        throw new Error('Se requiere file_path por archivo, sin anidar consultas.');
      if (remaining < 100) {
        pages.push('Límite del lote. Quedan ' + (files.length - index) + ' archivos sin consultar.');
        break;
      }
      const limit = Math.max(1, Math.min(remaining - 80, Number(item.limit) || 3500));
      try {
        const page = await runLocal(options, 'Read', { ...item, limit }, id + '-' + index, seenPages);
        remaining -= page.length;
        pages.push({ file: item.file_path, page });
      } catch {
        signal?.throwIfAborted();
        pages.push({ file: item.file_path, error: 'Lectura no disponible o denegada.' });
      }
    }
    return JSON.stringify(pages);
  }
  const root = await realpath(options.cwd);
  const file = action === 'Glob' ? args['path'] ?? '.' : args['file_path'];
  const target = await checkedPath(root, action === 'AskUserQuestion' ? '.' : String(file ?? ''));
  if (action === 'Write' && typeof args['content'] !== 'string') throw new Error('Falta el contenido.');
  const input = action === 'Glob' ? { path: target } : action === 'AskUserQuestion' ? args : { file_path: target, ...(action === 'Write' ? { content: args['content'] } : {}) };
  const decision = await options.canUseTool?.(action, input, { toolUseID: id });
  if (decision?.behavior !== 'allow') throw new Error(decision?.message ?? 'Permiso denegado.');
  signal?.throwIfAborted();
  if (action === 'AskUserQuestion') return JSON.stringify(decision.updatedInput);
  await checkedPath(root, target);
  if (action === 'Glob') return compactPage((await readdir(target, { withFileTypes: true })).filter(e => !blocked(e.name) && !e.isSymbolicLink()).map(e => e.name + (e.isDirectory() ? '/' : '')).sort().join('\n'), args, action, target, seenPages);
  if (action === 'Read') {
    if ((await lstat(target)).size > 8_000_000) throw new Error('Archivo demasiado grande.');
    return compactPage(await readFile(target, 'utf8'), args, action, target, seenPages);
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, args['content'] as string, 'utf8');
  if (verifyWrite || seenPages) {
    signal?.throwIfAborted();
    await checkedPath(root, target);
    if (await readFile(target, 'utf8') !== args['content']) throw new Error('El archivo guardado no coincide con lo enviado.');
    if (seenPages) remember(seenPages, JSON.stringify(['Read', target, []]), 0, args['content'] as string);
    return 'Guardado y cotejado con el texto enviado. No implica pruebas funcionales.';
  }
  return 'Archivo guardado.';
}
