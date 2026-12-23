import { join } from 'node:path';

/** Lo que comprueba la prueba de humo; todo se inyecta para probarla sin Electron [R91.14]. */
export interface SmokeDeps {
  dataDir: string;
  /** Espera a que la ventana cargue la interfaz. */
  windowLoaded(): Promise<void>;
  writeFile(file: string, text: string): Promise<void>;
  removeFile(file: string): Promise<void>;
  /** Ruta del binario de Claude que se ha encontrado, si hay. */
  claude: string | undefined;
  codex: string | undefined;
  exists(file: string): boolean;
  /** Ejecuta el binario con --version, sin abrir sesión. */
  version(file: string): Promise<string>;
  loadPty(): Promise<unknown>;
  timeoutMs?: number;
}

export interface SmokeResult {
  ok: boolean;
  window: boolean;
  data: boolean;
  claude: boolean;
  codex: boolean;
  codexVersion?: string;
  pty: boolean;
  claudePath?: string;
  claudeVersion?: string;
  errors: string[];
}

export const SMOKE_ARG = '--smoke';
export const isSmoke = (argv: readonly string[]): boolean => argv.includes(SMOKE_ARG);
/** La línea que busca la CI en la salida [R91.14]. */
export const smokeLine = (r: SmokeResult): string => `ORQ_SMOKE ${JSON.stringify(r)}`;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: sin respuesta en ${Math.round(ms / 1000)} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Arranque mínimo de lo empaquetado [R91.14] [R113.6]. */
export async function runSmoke(d: SmokeDeps): Promise<SmokeResult> {
  const errors: string[] = [];
  const ms = d.timeoutMs ?? 30_000;
  const check = async (what: string, fn: () => Promise<void>): Promise<boolean> => {
    try {
      await within(fn(), ms, what);
      return true;
    } catch (e) {
      errors.push(`${what}: ${message(e)}`);
      return false;
    }
  };
  const window = await check('ventana', () => d.windowLoaded());
  const data = await check('datos', async () => {
    const probe = join(d.dataDir, `.smoke-${process.pid}`);
    await d.writeFile(probe, 'ok');
    await d.removeFile(probe);
  });
  const versions: { claudeVersion?: string; codexVersion?: string } = {};
  const binary = (name: 'claude' | 'codex') => check(name, async () => {
    const file = d[name];
    if (!file) throw new Error('no se encuentra el binario');
    if (!d.exists(file)) throw new Error(`no existe ${file}`);
    const version = (await d.version(file)).trim();
    if (!version) throw new Error('no dice su versión');
    versions[`${name}Version`] = version;
  });
  const claude = await binary('claude');
  const codex = await binary('codex');
  const pty = await check('node-pty', async () => {
    await d.loadPty();
  });
  return { ok: window && data && claude && codex && pty, window, data, claude, codex, pty, ...(d.claude ? { claudePath: d.claude } : {}), ...versions, errors };
}
