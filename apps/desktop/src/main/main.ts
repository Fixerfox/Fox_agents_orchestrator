import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, safeStorage, session, shell, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { ASSISTANT_EVENTS_CHANNEL, CHANNELS, OPEN_RUN_CHANNEL, RUN_EVENTS_CHANNEL, TERMINAL_EVENTS_CHANNEL, TEST_ARG, TEST_CALL_CHANNEL, TEST_READY_CHANNEL, TEST_REPLY_CHANNEL } from '@orquestador/editor';
import { createCodexQuery, resolveCodexExecutable, resolveClaudeExecutable, sdkCreateAppServer, sdkQuery, setClaudeExecutable } from '@orquestador/claude';
import { ApiKeyVault, McpSecretVault, ProjectTrustStore, RecentStore, SettingsStore } from '@orquestador/store';
import { crashLine } from './crash';
import { Background } from './background';
import { cleanupSpaces, composeStudio, composeOrchestrator } from './composition';
import { openOutside, previewResponse, viewerFile } from './preview-protocol';
import { secureStorageAvailable } from './secure-storage';
import { IPC_FRAME_DENY, fromMainFrame } from './ipc-guard';
import { DesktopHandlers } from './handlers';
import { TerminalService, withClaudeOnPath, type SpawnPty } from './terminal';
import { isViewerUrl, parseWindowTone, secureWebContents, titleBarOverlay, windowOptions, TITLEBAR, WINDOW_TONE_CHANNEL } from './window';
import { APP_USER_MODEL_ID, appIdRegistration } from './windows-app-id';
import { ConsoleLog, DialogQueue, RendererBridge, consoleEntry } from './test-mcp/bridge';
import { TEST_DATA_FOLDER, testMode, testProfile } from './test-mcp/mode';
import { APP_NAME, migrateDataFolder } from './data-folder';
import { isSmoke, runSmoke, smokeLine } from './smoke';

/** `false` en la compilación de release: el servidor del modo prueba no entra en el paquete [R91.8]. */
declare const __ORQ_TEST_MCP__: boolean;

// Modo prueba: con sus propios datos, antes de pedir la instancia única, para convivir con la app normal [R82.1][R82.2].
const test = testMode(process.argv, app.isPackaged);
const smoke = isSmoke(process.argv);
const profile = test && testProfile(process.argv);
if (profile) app.setPath('userData', join(app.getPath('temp'), profile));
else if (test) app.setPath('userData', join(app.getPath('appData'), TEST_DATA_FOLDER));
else {
  // El nombre de la app es el de su carpeta de datos; lo de antes se copia una vez [R91.1][R91.2].
  app.setName(APP_NAME);
  app.setPath('userData', join(app.getPath('appData'), APP_NAME));
  try {
    migrateDataFolder(app.getPath('appData'));
  } catch (e) {
    console.error(`No se pudieron copiar los datos de la versión anterior: ${e instanceof Error ? e.message : String(e)}`);
  }
}
// El binario de Claude del paquete (fuera del asar) o el del PATH [R91.6][R91.7].
const claudeExecutable = resolveClaudeExecutable({ platform: process.platform, arch: process.arch, resolve: (id) => require.resolve(id), exists: existsSync, packaged: app.isPackaged, envPath: process.env.PATH, pathExt: process.env.PATHEXT });
if (claudeExecutable) setClaudeExecutable(claudeExecutable);
const codexExecutable = resolveCodexExecutable({ platform: process.platform, arch: process.arch, resolve: id => require.resolve(id), exists: existsSync, packaged: app.isPackaged });
const codexQuery = createCodexQuery(undefined, app.isPackaged ? codexExecutable : undefined);
/** Respuestas para los diálogos de archivos; solo se llena en modo prueba [R82.11]. */
const dialogs = new DialogQueue();
/** Errores y avisos de la interfaz, para el modo prueba [R82.15]. */
const consoleLog = new ConsoleLog();

// Una sola instancia: abrir la app otra vez enseña la ventana que ya existe [R61.6].
// La prueba de humo no cede ante otra instancia: daría por buena una app que no ha arrancado [R91.14].
if (!smoke && !app.requestSingleInstanceLock()) app.exit(0);
let mainWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let trayBase: { open(): void; quit(): void } | undefined;
/** Electron suelta el aviso si nadie lo guarda, y entonces pulsarlo no hace nada [R61.11]. */
const notices = new Set<Notification>();
// Empaquetada, el icono está en los recursos, fuera del asar: Windows lo lee del disco para los avisos [R91.13].
const ICON = app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, 'icon.png');

/** Deja constancia de lo que no se ve: si la interfaz se cae, nadie llega a leer su consola [R19.11]. */
const noteCrash = (what: string): void => {
  const dir = join(app.getPath('userData'), 'logs');
  void mkdir(dir, { recursive: true }).then(() => appendFile(join(dir, 'crash.log'), `${new Date().toISOString()} ${what}\n`)).catch(() => undefined);
};

// Sin identidad registrada, Windows descarta los avisos sin decir nada [R61.14].
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
  for (const args of appIdRegistration(ICON)) execFile('reg', args, () => {});
}

const dataDir = (): string => app.getPath('userData');
const cipher = {
  // En Linux sin llavero no cuenta como cifrado [R90.8].
  available: () => secureStorageAvailable(safeStorage),
  encrypt: (plain: string) => safeStorage.encryptString(plain),
  decrypt: (data: Buffer) => safeStorage.decryptString(data),
};
// node-pty se carga en tiempo de ejecución (módulo nativo, fuera del paquete) [R30.13]
const nativeImport = new Function('specifier', 'return import(specifier)') as (s: string) => Promise<{ spawn: SpawnPty; default?: { spawn: SpawnPty } }>;
const loadPty = async (): Promise<SpawnPty> => {
  const mod = await nativeImport('@lydell/node-pty');
  return (mod.spawn ?? mod.default!.spawn) as SpawnPty;
};
const terminals = new TerminalService({
  loadPty,
  // Sin Claude instalado, la terminal usa el del paquete [R91.17].
  env: withClaudeOnPath(process.env, claudeExecutable ? dirname(claudeExecutable) : undefined, process.platform),
  // si no hay pseudoterminal, la terminal del sistema [R30.14]
  openExternal: ({ file, args, cwd, env, verbatim }) =>
    new Promise((resolve, reject) => {
      const child = spawn(file, args, { cwd, env, detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim === true });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    }),
  push: (id, event) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(TERMINAL_EVENTS_CHANNEL, { id, event });
  },
});

// Vistas previas de las webs que hacen los pasos: protocolo propio de solo lectura [R54.4]. Se registra antes de «ready».
protocol.registerSchemesAsPrivileged([{ scheme: 'orq-preview', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const handlers = new DesktopHandlers({
  studio: composeStudio(dataDir()),
  terminals,
  // Solo documentos e imágenes con su programa; lo demás, en su carpeta [R89.10].
  openFile: (abs) => openOutside(abs, shell),
  claudeQuery: sdkQuery,
  codexQuery,
  codexVault: new ApiKeyVault(join(dataDir(), 'config', 'openai'), cipher),
  // Los espacios de las ramas en paralelo, en los datos de la app [R73.6].
  createOrchestrator: (ctx) => composeOrchestrator({ ...ctx, spacesRoot: join(dataDir(), 'spaces'), appDataDir: dataDir(), createAppServer: sdkCreateAppServer }, sdkQuery, codexQuery),
  preinstallSpecKit: true,
  appInfo: { version: app.getVersion(), platform: process.platform, arch: process.arch },
  settings: new SettingsStore(join(dataDir(), 'config')),
  recents: new RecentStore(join(dataDir(), 'config')),
  vault: new ApiKeyVault(join(dataDir(), 'config'), cipher),
  mcpVault: new McpSecretVault(join(dataDir(), 'config'), cipher),
  appMcpDir: join(dataDir(), 'config', 'mcp'),
  createAppServer: sdkCreateAppServer,
  assistantProtectedDirs: [dataDir()],
  assistantTabsDir: join(dataDir(), 'assistant'),
  trust: new ProjectTrustStore(join(dataDir(), 'trust.json')),
  trustDir: join(dataDir(), 'trust'),
  pushAssistant: (turnId, event) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(ASSISTANT_EVENTS_CHANNEL, { turnId, event });
  },
  push: (runId, events) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(RUN_EVENTS_CHANNEL, { runId, events });
  },
  watchRun: (event, diagram) => background.onRunEvent(event, diagram),
  offerInterrupted: (runs, act) => background.offerInterrupted(runs, act),
  memoryProposals: (n) => background.memoryProposals(n),
  pickSkillFiles: (kind) => dialogs.many(async () => {
    const res = await dialog.showOpenDialog({
      title: kind === 'folder' ? 'Elige la carpeta de referencia' : 'Elige los archivos de referencia',
      properties: kind === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths;
  }),
  pickInputFiles: (defaultPath) => dialogs.many(async () => {
    const res = await dialog.showOpenDialog({
      title: defaultPath ? 'Elige archivos del proyecto para la entrada' : 'Adjunta archivos a la entrada',
      properties: ['openFile', 'multiSelections'],
      ...(defaultPath ? { defaultPath } : {}),
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths;
  }),
  pickSaveFile: (name) => dialogs.one(async () => {
    const res = await dialog.showSaveDialog({ title: 'Guardar una copia', defaultPath: name, filters: [{ name: 'Markdown', extensions: ['md'] }] });
    return res.canceled ? null : (res.filePath ?? null);
  }),
  pickImport: (kind) => dialogs.one(async () => {
    const res = await dialog.showOpenDialog({
      title: kind === 'zip' ? 'Elige el archivo Zip con agentes o skills' : 'Elige la carpeta con agentes o skills',
      properties: kind === 'zip' ? ['openFile'] : ['openDirectory'],
      ...(kind === 'zip' ? { filters: [{ name: 'Zip', extensions: ['zip'] }] } : {}),
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  }),
  pickFolder: (purpose) => dialogs.one(async () => {
    const res = await dialog.showOpenDialog({
      title: purpose === 'create' ? 'Elige o crea la carpeta del proyecto' : 'Abre la carpeta de un proyecto',
      properties: purpose === 'create' ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  }),
});

const background = new Background({
  window: () => mainWindow,
  createWindow,
  createTray({ open, quit }) {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: process.platform === 'win32' ? 16 : 24 }));
    tray.setToolTip('Orquestador');
    trayBase = { open, quit };
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir Orquestador', click: open }, { type: 'separator' }, { label: 'Salir', click: quit }]));
    tray.on('click', open);
  },
  // Las interrumpidas, con «Reanudar» y «Descartar» [R74.12].
  setTrayRuns(items) {
    if (!tray || !trayBase) return;
    const runs = items.map((i) => ({ label: i.label, submenu: [{ label: 'Reanudar', click: i.resume }, { label: 'Descartar', click: i.dismiss }] }));
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir Orquestador', click: trayBase.open }, ...(runs.length > 0 ? [{ type: 'separator' as const }, ...runs] : []), { type: 'separator' }, { label: 'Salir', click: trayBase.quit }]));
  },
  notify({ title, body }, onClick) {
    if (!Notification.isSupported()) return;
    const notice = new Notification({ title, body, icon: ICON });
    const forget = () => void notices.delete(notice);
    notices.add(notice);
    notice.on('click', () => {
      forget();
      onClick();
    });
    notice.on('close', forget);
    notice.on('failed', forget);
    notice.show();
  },
  openRun(target) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(OPEN_RUN_CHANNEL, target);
  },
  activeRuns: () => handlers.activeRuns(),
  async confirmQuit(active) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Salir de Orquestador',
      message: active === 1 ? 'Hay 1 ejecución en marcha o en cola.' : `Hay ${active} ejecuciones en marcha o en cola.`,
      detail: 'Si sales ahora se interrumpirán.',
      buttons: ['Salir', 'Seguir trabajando'],
      defaultId: 1,
      cancelId: 1,
    });
    return response === 0;
  },
  quit: () => app.quit(),
});

function createWindow(): void {
  const win = new BrowserWindow(windowOptions(join(__dirname, 'preload.cjs'), process.platform, ICON, test ? { title: 'Orquestador · modo prueba', args: [TEST_ARG] } : undefined, !app.isPackaged));
  mainWindow = win;
  // El título del modo prueba no lo cambia la página [R82.3].
  if (test) win.on('page-title-updated', (e) => e.preventDefault());
  win.on('close', (e) => background.onClose(e));
  // Al apagar o cerrar sesión, Windows no espera a una ventana que se niega a cerrarse [R61.5].
  win.on('session-end', () => background.onQuitting());
  const indexUrl = pathToFileURL(join(__dirname, 'renderer', 'index.html')).toString();
  secureWebContents(win.webContents, win.webContents.session, indexUrl, (url) => void shell.openExternal(url));
  win.once('ready-to-show', () => win.show());
  // Una interfaz caída deja la ventana vacía: se recarga y vuelve al proyecto [R19.11][R19.12].
  win.webContents.on('render-process-gone', (_e, details) => {
    noteCrash(`interfaz caída: ${details.reason} (${details.exitCode})`);
    consoleLog.add(`[caída] ${details.reason} (${details.exitCode})`);
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) win.reload();
  });
  win.on('unresponsive', () => noteCrash('la interfaz no responde'));
  // Un error al pintar también se apunta, con su traza [R19.12].
  win.webContents.on('console-message', (...args: unknown[]) => {
    const message = crashLine(args);
    if (message) noteCrash(message);
    const entry = consoleEntry(args);
    if (entry && (entry.level === 'warning' || entry.level === 'error')) consoleLog.add(`[${entry.level}] ${entry.message}`);
  });
  // Sin menú del sistema (File, Edit…) en Windows y Linux [R19.8].
  if (process.platform !== 'darwin') win.removeMenu();
  void win.loadURL(indexUrl);
}

/**
 * Servidor MCP del modo prueba: las acciones de la app y las de prueba [R82.4]–[R82.17]. En release no existe, y sus
 * módulos, que se cargan aquí dentro, no entran en el paquete [R91.8].
 */
const startTestMcp = __ORQ_TEST_MCP__ ? async (port: number): Promise<void> => {
  const { loadToken, startTestServer } = await import('./test-mcp/server');
  const { testTools } = await import('./test-mcp/tools');
  const fromWindow = (sender: Electron.WebContents) => mainWindow !== undefined && !mainWindow.isDestroyed() && sender === mainWindow.webContents;
  const bridge = new RendererBridge((call) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    mainWindow.webContents.send(TEST_CALL_CHANNEL, call);
    return true;
  });
  ipcMain.on(TEST_REPLY_CHANNEL, (e, raw: unknown) => fromWindow(e.sender) && bridge.reply(raw));
  ipcMain.on(TEST_READY_CHANNEL, (e) => fromWindow(e.sender) && bridge.ready());
  const url = `http://127.0.0.1:${port}/mcp`;
  const file = join(dataDir(), 'test-mcp.json');
  const tools = testTools({
    invoke: (channel, payload) => handlers.invoke(channel, payload),
    renderer: (tool, args, ms) => bridge.call(tool, args, ms),
    screenshot: async () => {
      if (!mainWindow || mainWindow.isDestroyed()) throw new Error('No hay ventana de la app.');
      return (await mainWindow.webContents.capturePage()).toPNG().toString('base64');
    },
    queueDialog: (paths) => dialogs.push(paths),
    logs: (n) => consoleLog.last(n),
    reload: async () => {
      if (!mainWindow || mainWindow.isDestroyed()) throw new Error('No hay ventana de la app.');
      const ready = bridge.nextReady(30_000);
      mainWindow.webContents.reload();
      await ready;
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  try {
    await bridge.nextReady(60_000);
    const token = await loadToken(file, url);
    await startTestServer(port, token, () => tools);
    console.log(`[modo prueba] MCP en ${url} · token en ${file}`);
  } catch (e) {
    // Con el puerto ocupado la app sigue, sin servidor [R82.6].
    console.error(`[modo prueba] No se pudo abrir el MCP en ${url}: ${e instanceof Error ? e.message : String(e)}`);
  }
} : undefined;

/** Comprueba lo empaquetado, lo escribe y sale [R91.14]. */
async function smokeTest(win: BrowserWindow | undefined): Promise<void> {
  const result = await runSmoke({
    dataDir: dataDir(),
    windowLoaded: () => (!win ? Promise.reject(new Error('sin ventana')) : win.webContents.isLoading() ? new Promise<void>((resolve, reject) => {
      win.webContents.once('did-finish-load', () => resolve());
      win.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`${desc} (${code})`)));
    }) : Promise.resolve()),
    writeFile: async (file, text) => {
      await mkdir(dataDir(), { recursive: true });
      await writeFile(file, text);
    },
    removeFile: (file) => rm(file, { force: true }),
    claude: claudeExecutable,
    codex: codexExecutable,
    exists: existsSync,
    version: (file) => new Promise((resolve, reject) => {
      execFile(file, ['--version'], { timeout: 30_000, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    }),
    loadPty,
  });
  const line = smokeLine(result);
  console.log(line);
  if (process.env.ORQ_SMOKE_OUT) await writeFile(process.env.ORQ_SMOKE_OUT, `${line}\n`).catch(() => undefined);
  app.exit(result.ok ? 0 : 1);
}

// Los botones de ventana siguen el tema de la app [R19.8].
ipcMain.on(WINDOW_TONE_CHANNEL, (e, value: unknown) => {
  const tone = parseWindowTone(value);
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!tone || !win || win.isDestroyed()) return;
  win.setBackgroundColor(TITLEBAR[tone].color);
  if (process.platform !== 'darwin') win.setTitleBarOverlay(titleBarOverlay(tone));
});

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  for (const channel of Object.values(CHANNELS)) {
    // Solo el marco principal de la ventana [R90.11].
    ipcMain.handle(channel, (event, payload: unknown) => (fromMainFrame(event) ? handlers.invoke(channel, payload) : { ok: false, error: { code: 'forbidden', message: IPC_FRAME_DENY } }));
  }
  void session; // la política de contenido se fija por ventana en secureWebContents
  // La CSP va en la propia respuesta [R89.9].
  // El visor 3D sale de los archivos de la app; lo demás, de las ejecuciones [R100.3].
  const viewerDir = join(__dirname, 'viewer');
  protocol.handle('orq-preview', async (req) => previewResponse(isViewerUrl(req.url) ? viewerFile(req.url, viewerDir) : await handlers.previewAsset(req.url), (url) => net.fetch(url), req.url));
  createWindow();
  if (smoke) {
    void smokeTest(mainWindow);
    return;
  }
  if (test && startTestMcp) void startTestMcp(test.port);
  // Espacios de ramas que quedaron de un cierre inesperado [R73.18].
  void new RecentStore(join(dataDir(), 'config')).list().then((recent) => cleanupSpaces(join(dataDir(), 'spaces'), recent.map((r) => r.root)));
  // La bandeja es para Windows y Linux, los sistemas de la app.
  if (process.platform !== 'darwin') background.start();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => background.open());
app.on('before-quit', () => background.onQuitting());

app.on('window-all-closed', () => {
  handlers.dispose();
  if (process.platform !== 'darwin') app.quit();
});
