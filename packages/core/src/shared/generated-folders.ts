/**
 * Carpetas que un motor de juego vuelve a crear solo, reconocidas por lo que hay a su lado [R107.1]. `Build` no está:
 * si un paso compila el juego, el resultado es trabajo suyo.
 */
const ENGINES: { is(names: ReadonlySet<string>): boolean; folders: readonly string[] }[] = [
  { is: (n) => n.has('Assets') && n.has('ProjectSettings'), folders: ['Library', 'Temp', 'Logs', 'obj', 'Obj', 'UserSettings', 'MemoryCaptures'] },
  { is: (n) => [...n].some((x) => x.toLowerCase().endsWith('.uproject')), folders: ['Binaries', 'Intermediate', 'Saved', 'DerivedDataCache'] },
  { is: (n) => n.has('project.godot'), folders: ['.godot', '.import'] },
];

/** De los nombres que contiene una carpeta, las subcarpetas generadas que no hay que copiar ni vigilar [R107.1]. */
export function generatedFolders(names: Iterable<string>): string[] {
  const set = new Set(names);
  return ENGINES.filter((e) => e.is(set)).flatMap((e) => e.folders.filter((f) => set.has(f)));
}
