import path from 'node:path';

/** Tramo de tiempo; sin `to`, sigue abierto. */
interface Span {
  who: symbol;
  from: number;
  to?: number;
}

/** Lo que se sabe de un archivo que cambió mientras corría un comando: de otro paso, o no se sabe de quién. */
export type ForeignChange = 'other' | 'uncertain' | undefined;

/** Pasado este tiempo, lo anotado ya no sirve para ningún comando en marcha y se olvida. */
const KEEP_MS = 60 * 60_000;
const key = (root: string) => (process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root));

/**
 * Quién escribe y quién ejecuta comandos en cada carpeta, entre todos los pasos que trabajan a la vez [R107.5]. Las
 * fotos de `CommandWatch` dicen qué ha cambiado, pero no quién: con dos pasos en la misma carpeta lo dice esto.
 */
export class FolderJournal {
  private readonly writes = new Map<string, (Span & { rel: string })[]>();
  private readonly commands = new Map<string, Span[]>();

  constructor(private readonly now: () => number = Date.now) {}

  /** El paso va a escribir `rel` con una herramienta; queda abierto hasta `wrote`. */
  writing(root: string, who: symbol, rel: string): void {
    this.add(this.writes, root, { who, rel, from: this.now() });
  }

  /** Han acabado las escrituras abiertas del paso. */
  wrote(root: string, who: symbol): void {
    this.end(this.writes, root, who);
  }

  /** El paso tiene algún comando en marcha, o ya ninguno. */
  running(root: string, who: symbol, on: boolean): void {
    if (!on) return this.end(this.commands, root, who);
    if (!(this.commands.get(key(root)) ?? []).some((s) => s.who === who && s.to === undefined)) this.add(this.commands, root, { who, from: this.now() });
  }

  /** ¿De quién puede ser lo que cambió en `rel` desde `since`, además de `who`? [R107.5][R107.6] */
  foreign(root: string, who: symbol, rel: string, since: number): ForeignChange {
    const overlaps = (s: Span) => s.who !== who && (s.to === undefined || s.to >= since);
    if ((this.writes.get(key(root)) ?? []).some((s) => s.rel === rel && overlaps(s))) return 'other';
    return (this.commands.get(key(root)) ?? []).some(overlaps) ? 'uncertain' : undefined;
  }

  private add<S extends Span>(map: Map<string, S[]>, root: string, span: S): void {
    const old = this.now() - KEEP_MS;
    map.set(key(root), [...(map.get(key(root)) ?? []).filter((s) => s.to === undefined || s.to >= old), span]);
  }

  private end(map: Map<string, Span[]>, root: string, who: symbol): void {
    for (const s of map.get(key(root)) ?? []) if (s.who === who && s.to === undefined) s.to = this.now();
  }
}
