/* global require, process, document, Event, getComputedStyle, innerWidth, Response, console */
/* eslint-disable @typescript-eslint/no-require-imports -- Entrada CommonJS del proceso Electron */
const { app, BrowserWindow, session } = require('electron');
const { readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const dir = process.argv[2];

function verify() {
  const check = (v, msg) => { if (!v) throw Error(msg); };
  const get = selector => document.querySelector(selector);
  const card = id => get('[data-taller="' + id + '"]');
  const field = id => card(id).querySelector('input');
  const input = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const total = cents => {
    const out = get('#total');
    check(visible(out) && out.dataset.cents === String(cents), 'Total esperado ' + cents);
    check(out.innerText.replace(/\s/g,'').replace(',','.').includes((cents / 100).toFixed(2)), 'Importe visible incorrecto');
  };
  check(document.documentElement.scrollWidth <= innerWidth, 'Desbordamiento horizontal');
  check(document.querySelectorAll('[data-taller]').length === 3, 'Fichas');
  for (const [id,max] of [['barro',3],['tinta',5],['luz',2]]) {
    const el = field(id);
    check(visible(el) && el.labels.length && el.min === '0' && el.max === String(max), id);
  }
  total(0);
  input(field('barro'), 1);
  input(field('tinta'), 2);
  total(4495);
  input(field('tinta'), 3);
  total(5170);
  input(get('#buscar'), 'TiNtA');
  check(!visible(card('barro')) && visible(card('tinta')) && !visible(card('luz')), 'Filtro');
  total(5170);
  input(field('tinta'), 99);
  check(field('tinta').value === '5', 'Cupo');
  total(7420);
  get('#reiniciar').click();
  total(0);
  check(!get('#buscar').value && ['barro','luz','tinta'].every(id => visible(card(id)) && field(id).value === '0'), 'Reinicio');
}

async function main() {
  const isolated = session.fromPartition('web-test');
  isolated.setPermissionRequestHandler((_w,_p,cb) => cb(false));
  isolated.on('will-download', e => e.preventDefault());
  const origin = 'https://oficio.invalid/';
  const files = new Map([['index.html','text/html'],['estilos.css','text/css'],['app.js','text/javascript'],['motor.js','text/javascript']]);
  isolated.protocol.handle('https', async req => {
    const name = req.url.slice(origin.length);
    if (!req.url.startsWith(origin) || !files.has(name)) return new Response('', { status: 404 });
    return new Response(await readFile(join(dir,name)), { headers: {
      'Content-Type': files.get(name) + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'; base-uri 'none'",
    } });
  });
  isolated.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !details.url.startsWith(origin) && !details.url.startsWith('data:') }));
  for (const width of [1440,390]) {
    const win = new BrowserWindow({ show: false, width, height: 900, useContentSize: true,
      webPreferences: { session: isolated, nodeIntegration: false, contextIsolation: true, sandbox: true } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    const ready = new Promise(resolve => win.once('ready-to-show', resolve));
    await win.loadURL(origin + 'index.html');
    await ready;
    await writeFile(join(dir, width + '.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScriptInIsolatedWorld(42, [{ code: '(' + verify.toString() + ')()' }]);
    win.destroy();
  }
}
app.on('window-all-closed', () => {});
app.whenReady().then(main).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
