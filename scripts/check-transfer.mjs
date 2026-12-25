// Arrancar con Electron. Solo el worker del renderer aislado evalúa las funciones entregadas.
import { app, BrowserWindow } from 'electron';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

app.whenReady().then(async () => {
  const { casesFor, schedule, telemetry } = await import('./transfer-cases.mjs');
  const [domain, dir] = process.argv.slice(2);
  const tests = casesFor(domain);
  // Sonda adicional tras el hallazgo del auditor. La referencia numérica ordinaria también redondearía.
  const baseline = tests.length;
  if (domain === 'schedule') tests.push({ slots: 2, jobs: [Number.MAX_SAFE_INTEGER, 2].map((score, i) =>
    ({ id: i ? 'B' : 'A', windows: [i], duration: 1, score, requires: [] })) });
  const sources = ['normalize.js','compute.js','solve.js'].map(file => {
    const path = join(dir, file);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 100000) throw Error(file);
    return readFileSync(path, 'utf8');
  });
  const window = new BrowserWindow({ show:false, webPreferences:{
    nodeIntegration:false, nodeIntegrationInWorker:false, sandbox:true, contextIsolation:true, partition:'transfer',
  } });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  window.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
  const csp = "default-src 'none'; worker-src blob:; connect-src 'none'";
  await window.loadURL('data:text/html,' + encodeURIComponent('<meta http-equiv="Content-Security-Policy" content="'+csp+'">'));
  const worker = sources.join('\n;\n') + `
    onmessage = ({ data }) => postMessage(data.map(input => {
      try {
        const before = JSON.stringify(input);
        const value = solve(input);
        return { value, mutated: before !== JSON.stringify(input) };
      } catch (e) { return {error: String(e)}; }
    }));
  `;
  const answers = await window.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
    const task = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})));
    task.onmessage = e => { task.terminate();resolve(e.data) };
    task.onerror = e => reject(Error(e.message));
    setTimeout(()=>{ task.terminate();reject(Error('Tiempo agotado')) },15000);
    task.postMessage(${JSON.stringify(tests)});
  })`);
  if (!Array.isArray(answers) || answers.length !== tests.length) throw Error('Resultado incompleto');
  const failures = [];
  for (const [i, input] of tests.slice(0, baseline).entries()) {
    const expected = (domain === 'schedule' ? schedule : telemetry)(input);
    const actual = answers[i];
    if (actual.mutated !== false || !isDeepStrictEqual(expected, actual.value))
      failures.push({ i, expected, actual });
  }
  const score = answers[baseline]?.value?.score;
  const precision = domain === 'schedule' ? { expected:'9007199254740993', actual:String(score) } : undefined;
  if (precision && precision.expected !== precision.actual) failures.push({ precision });
  console.log(JSON.stringify({ domain, cases: tests.length, failed: failures.length, first: failures[0] },
    (_, value) => typeof value === 'bigint' ? String(value) : value));
  app.exit(failures.length ? 1 : 0);
}).catch(error => { console.error(error); app.exit(1); });
