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

function integration(options: ClaudeQueryOptions) {
  return options.reportTurns && Array.isArray(options.tools) && options.tools.includes('Write');
}

export function localTools(options: ClaudeQueryOptions) {
  const enabled = Array.isArray(options.tools) ? options.tools : ['Read', 'Glob'];
  return Object.entries(descriptions).filter(([name]) => enabled.includes(name)).map(([name, description]) => ({
    name, description: name === 'Write' && integration(options)
      ? description + ' Para 2–4 archivos independientes ya preparados, usa una sola acción Write con {files:[{file_path,content},...],finish?}. Cada archivo se autoriza y coteja por separado. Sin reversión automática. Incluye finish solo si no faltan comprobaciones.'
      : name === 'Read' && integration(options)
      ? description + 'Para integrar, agrupa las fuentes necesarias en files sin limit. Aprovecha los contratos y cambios ya cotejados. Las relecturas pueden indicar tramos idénticos y el reemplazo exacto.'
      : name === 'Read' && options.compactRead
      ? description + 'Para auditar, pide las fuentes independientes juntas con files sin limit. Se reparte el espacio disponible. Contrasta los archivos reales, no solo el resumen previo.'
      : description,
  }));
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

export async function plannedWrites(options: ClaudeQueryOptions, args: Record<string,unknown>) {
  const files = args['files'];
  if (!integration(options) || !options.cwd || !Array.isArray(files) || files.length < 2 || files.length > 4 ||
      Object.keys(args).some(k => k !== 'files' && k !== 'finish') ||
      (args['finish'] !== undefined && typeof args['finish'] !== 'string')) throw Error('Lote de escritura inválido.');
  const root = await realpath(options.cwd);
  const unique = new Set<string>();
  for (const f of files) {
    if (!f || typeof f.file_path !== 'string' || typeof f.content !== 'string' ||
        Object.keys(f).some(k => k !== 'file_path' && k !== 'content') || !f.file_path.trim() ||
        path.isAbsolute(f.file_path) || f.file_path.length > 512 || f.file_path.split(/[\\/]/).some((p: string) => !p || p === '..' || /[. ]$/.test(p)))
      throw Error('Archivo del lote inválido.');
    const target = (await checkedPath(root, f.file_path)).toLowerCase();
    if ([...unique].some(p => target === p || target.startsWith(p + path.sep) || p.startsWith(target + path.sep)))
      throw Error('Archivos del lote solapados.');
    unique.add(target);
  }
  return files as { file_path: string; content: string }[];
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
  const history: [number,string][] = JSON.parse(pages.get(key) ?? '[]');
  pages.delete(key);
  const end = offset + body.length;
  const keep = history.filter(([start, text]) => start + text.length <= offset || start >= end);
  if (body.length >= 512) keep.unshift([offset,body.slice(0,16000)]);
  if (!keep.length) return;
  if (pages.size >= 24) pages.delete(pages.keys().next().value!);
  pages.set(key, JSON.stringify(keep.slice(0, 4)));
}

function compactPage(text: string, args: Record<string, unknown>, action: string, target: string, pages?: Map<string,string>) {
  return renderPage(pageParts(text, args), args, action, target, pages);
}

function renderPage(parts: ReturnType<typeof pageParts>, args: Record<string, unknown>, action: string, target: string, pages?: Map<string,string>) {
  const { body, offset, more, filters } = parts;
  if (!pages) return body + more;
  const key = JSON.stringify([action, target, filters]);
  const prior = pages.get(key);
  if (prior && !args['refresh']) {
    const history: [number,string][] = JSON.parse(prior);
    const priorBody = history.find(([start]) => start === offset)?.[1];
    if (action === 'Read' && priorBody && priorBody !== body && body.length >= 1024) {
      const limit = Math.min(body.length, priorBody.length);
      let head = 0, tail = 0;
      while (head < limit && body[head] === priorBody[head]) head++;
      while (tail < limit - head && body[body.length - tail - 1] === priorBody[priorBody.length - tail - 1]) tail++;
      // No partir pares UTF-16 en los dos extremos del cambio.
      if (head && /[\uD800-\uDBFF]/.test(body[head - 1]!)) head--;
      if (tail && /[\uDC00-\uDFFF]/.test(body[body.length - tail]!)) tail--;
      if (tail >= 512 && head + tail >= 1024) {
        const from = offset + head, until = offset + priorBody.length - tail;
        const change = JSON.stringify(body.slice(head, body.length - tail));
        const note = '[Página anterior [' + offset + ',' + (offset + priorBody.length) + '): sustituye [' +
          from + ',' + until + ') por ' + change + '. Prefijo y sufijo idénticos. refresh:true repite el texto.]';
        if (note.length + 256 < body.length) {
          remember(pages, key, offset, body);
          return note + (more || ' [Fin en ' + (offset + body.length) + ']');
        }
      }
    }
    let overlap = 0;
    for (const [start, previous] of history.sort((a,b) => a[0] - b[0])) {
      const cursor = offset + overlap;
      if (start > cursor || start + previous.length <= cursor) continue;
      const length = Math.min(start + previous.length - cursor, body.length - overlap);
      if (previous.slice(cursor - start, cursor - start + length) !== body.slice(overlap, overlap + length)) break;
      overlap += length;
    }
    if (overlap >= 512) {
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

type Page = ReturnType<typeof pageParts>;
type Prepared = { file: string; args: Record<string, unknown>; target: string; parts: Page };

/** Se conserva como máximo una página por archivo. El permiso se consulta antes de leer cada uno. */
async function prepareRead(options: ClaudeQueryOptions, args: Record<string, unknown>, id: string): Promise<Prepared> {
  const root = await realpath(options.cwd!);
  const file = String(args['file_path'] ?? '');
  const target = await checkedPath(root, file);
  const decision = await options.canUseTool?.('Read', { file_path: target }, { toolUseID: id });
  if (decision?.behavior !== 'allow') throw new Error(decision?.message ?? 'Permiso denegado.');
  options.abortController?.signal.throwIfAborted();
  await checkedPath(root, target);
  if ((await lstat(target)).size > 8_000_000) throw new Error('Archivo demasiado grande.');
  const parts = pageParts(await readFile(target, 'utf8'), args);
  return { file, args, target, parts };
}

async function auditPages(options: ClaudeQueryOptions, files: Record<string,unknown>[], id: string, seen?: Map<string,string>) {
  const rows: (Prepared | { file: string; error: string })[] = [];
  for (const [i, args] of files.entries()) {
    options.abortController?.signal.throwIfAborted();
    if (typeof args?.['file_path'] !== 'string' || args['file_path'].length > 512 || args['files'] !== undefined)
      throw new Error('Se requiere file_path por archivo, sin anidar consultas.');
    try {
      rows.push(await prepareRead(options, { ...args, limit: args['limit'] ?? 16000 }, id + '-' + i));
    } catch {
      options.abortController?.signal.throwIfAborted();
      rows.push({ file: args['file_path'], error: 'Lectura no disponible o denegada.' });
    }
  }
  options.abortController?.signal.throwIfAborted();
  // Reservar primero las páginas pequeñas y repartir el resto sin dejar archivos fuera.
  const sorted = rows.filter((r): r is Prepared => 'parts' in r).sort((a,b) => a.parts.body.length - b.parts.body.length);
  let left = 24000;
  for (const [i, { parts }] of sorted.entries()) {
    const size = Math.floor(left / (sorted.length - i));
    if (parts.body.length + parts.more.length > size) {
      parts.body = parts.body.slice(0, size - 80);
      parts.more = '\n[Continúa con los mismos filtros y offset=' + (parts.offset + parts.body.length) + ']';
    }
    left -= parts.body.length + parts.more.length;
  }
  return JSON.stringify(rows.map(r => 'parts' in r
    ? { file: r.file, page: renderPage(r.parts, r.args, 'Read', r.target, seen) } : r));
}

export async function runLocal(options: ClaudeQueryOptions, action: string, args: Record<string, unknown>, id: string, seenPages?: Map<string, string>, verifyWrite = false): Promise<string> {
  if (!options.cwd || !localTools(options).some(t => t.name === action)) throw new Error('Herramienta no disponible.');
  const signal = options.abortController?.signal;
  if (action === 'Read' && args['files'] !== undefined) {
    const files = args['files'];
    if (!Array.isArray(files) || !files.length || files.length > 12) throw new Error('Agrupa de 1 a 12 lecturas.');
    if ((options.compactRead || integration(options)) && files.length > 1) return auditPages(options, files, id, seenPages);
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
  if (action === 'Read') {
    const { parts, target } = await prepareRead(options, args, id);
    return renderPage(parts, args, action, target, seenPages);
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
