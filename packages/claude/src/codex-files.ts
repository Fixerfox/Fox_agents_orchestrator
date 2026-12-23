import path from 'node:path';
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { isSensitivePath } from './assistant-read';
import type { ClaudeQueryOptions } from './sdk-types';

const descriptions = {
  Read: 'Leer texto {file_path, offset?: número de caracteres desde 0}.',
  Glob: 'Listar una carpeta {path}, sin recursión. Usa "." para la raíz.',
  Write: 'Crear o sustituir un archivo de texto {file_path, content}.',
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

export async function runLocal(options: ClaudeQueryOptions, action: string, args: Record<string, unknown>, id: string) {
  if (!options.cwd || !localTools(options).some(t => t.name === action)) throw new Error('Herramienta no disponible.');
  const signal = options.abortController?.signal;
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
  if (action === 'Glob') return (await readdir(target, { withFileTypes: true })).filter(e => !blocked(e.name) && !e.isSymbolicLink()).map(e => e.name + (e.isDirectory() ? '/' : '')).slice(0, 1000).join('\n');
  if (action === 'Read') {
    if ((await lstat(target)).size > 8_000_000) throw new Error('Archivo demasiado grande.');
    const offset = Math.max(0, Number(args['offset']) || 0);
    return (await readFile(target, 'utf8')).slice(offset, offset + 60000);
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, args['content'] as string, 'utf8');
  return 'Archivo guardado.';
}
