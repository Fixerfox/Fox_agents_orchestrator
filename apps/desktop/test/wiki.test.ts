import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const html = readFileSync(join(__dirname, '../../../docs/wiki.html'), 'utf8').replaceAll('\r\n', '\n');

it('[R205.1] enlaza capítulos únicos y funciona sin recursos externos', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  const links = [...html.matchAll(/href="([^"]+)"/g)];
  expect(links.length).toBeGreaterThan(4);
  for (const [, href] of links) {
    expect(href).toMatch(/^#/);
    expect(ids).toContain(href!.slice(1));
  }
  expect(html).toContain("default-src 'none'");
  expect(html).not.toMatch(/\bsrc=|@import|\bfetch\(/i);
});

it('[R205.1] muestra esquemas, búsqueda, evaluación, métricas y referencia técnica', () => {
  for (const term of ['chatMap', 'graphMap', 'Buscar en la wiki', 'Revisión profesional',
    'Oficio', 'Logística', 'Caché', 'Tandas', 'SPEC-204', 'SPEC-205']) {
    expect(html.includes(term), term).toBe(true);
  }
  expect(html.match(/<article /g)?.length).toBeGreaterThanOrEqual(10);
});

it('[R219.1] preserva las rutas e incorpora las mejoras de experiencia publicadas',()=>{
  for (const id of ['inicio','proyectos','chat','equipo','diagramas','registros','memoria','ejecucion','archivos','ajustes',
    'diagnostico','revision','indice','traza','arquitectura','eventos','datos','integraciones','pruebas','experiencia'])
    expect(html).toContain('<article id="'+id+'"');
  expect(html).toContain('SPEC-219');
  for(let n=220;n<=230;n++) {
    expect(html).toContain('SPEC-'+n);
    expect(html).toContain('id="spec-'+n+'"');
    expect(html).toContain('id="ux-'+n+'"');
  }
});

it('[R219.2] identifica las capas, los datos, los ocho nodos y los contratos de ejemplo',()=>{
  for(const term of ['RunService','TeamSession','AgentAdapter','window.orquestador','events.jsonl','projectKey',
    'Supervisor','Verificador','Delegado','Observador','knowledge.used','reviewOf','outputTypes','after','waitFor','contextOnly','Contexto del proyecto',
    'entry','output','agent','router','loop','subdiagram','review','transform']) expect(html).toContain(term);
  const blocks = [...html.matchAll(/<pre data-json>([^<]+)<\/pre>/g)];
  expect(blocks.length).toBeGreaterThanOrEqual(3);
  for(const block of blocks) expect(JSON.parse(block[1]!.replaceAll('&lt;','<').replaceAll('&gt;','>'))).toBeTruthy();
});

it('[R219.3] reproduce las nueve muestras, sin incluir mensajes ni instrucciones del proyecto',()=>{
  const data = JSON.parse(html.match(/<script type="application\/json" id="samples">([^<]+)<\/script>/)![1]!);
  expect(data).toHaveLength(9);
  expect(data.map((r:{fields:number})=>r.fields)).toEqual(Array(9).fill(6));
  expect(JSON.stringify(data)).not.toMatch(/prompt|marker|instruction|token.stream/i);
  expect(html).toContain('15 % de 240');
});

it('[R219.4] mantiene catálogo, mediciones, lectura sin conexión e impresión sincronizados',async()=>{
  // @ts-expect-error Herramienta de documentación externa a la app.
  const {synchronize}=await import('../../../scripts/wiki-data.mjs');
  expect(synchronize(html)).toBe(html);
  expect(readFileSync(join(__dirname,'../../../README.md'),'utf8')).toContain('(docs/wiki.html)');
  expect(html).toContain('@media print');
});

it('[R219.1] [R219.3] navega con teclado, filtra fichas y cambia el recorrido y la medición', async () => {
  // @ts-expect-error jsdom se usa sin declaraciones de tipos en este repositorio.
  const { JSDOM } = await import('jsdom');
  const { window: win } = new JSDOM(html, {
    url: 'https://wiki.test/#inicio',
    runScripts: 'dangerously',
    beforeParse(w: Window & typeof globalThis) {
      Object.assign(w, {
        scrollTo: () => {},
        matchMedia: () => ({ matches: true, addEventListener: () => {} }),
      });
      w.Element.prototype.scrollIntoView = () => {};
    },
  }) as { window: Window & typeof globalThis };
  const doc = win.document;
  const get = (selector: string) => doc.querySelector<HTMLElement>(selector)!;
  const type = (selector: string, value: string) => {
    const input = doc.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new win.Event('input'));
  };
  const navigate = (id: string) => {
    win.history.replaceState(null, '', '#' + id);
    win.dispatchEvent(new win.Event('hashchange'));
  };
  try {
    expect(doc.querySelectorAll('article:not([hidden])')).toHaveLength(1);
    get('[data-mode=graph]').click();
    expect(get('#chatMap').hidden).toBe(true);
    expect(get('#graphMap').hidden).toBe(false);
    expect(get('#exampleLink').getAttribute('href')).toBe('#diagramas');
    get('#inicio').dispatchEvent(new win.KeyboardEvent('keydown', { key: '/', bubbles: true }));
    expect(doc.activeElement).toBe(get('#q'));
    expect(get('#menu').getAttribute('aria-expanded')).toBe('true');
    type('#q', 'DIAGNOSTICO');
    expect(get('#results a').getAttribute('href')).toBe('#diagnostico');
    type('#q', 'spec-217');
    expect(get('#results a').getAttribute('href')).toBe('#spec-217');
    navigate('indice');
    expect(get('#menu').getAttribute('aria-expanded')).toBe('false');
    type('#filter', 'parcial');
    expect(get('#spec-031').hidden).toBe(false);
    expect(get('#spec-219').hidden).toBe(true);
    expect(get('#spec-008').textContent).toContain('M4 pendiente');
    expect(get('#spec-070').textContent).toContain('21 req.');
    type('#filter', '219');
    expect(get('#spec-217').hidden).toBe(true);
    navigate('spec-217');
    expect(doc.activeElement).toBe(get('#spec-217 a'));
    expect(get('#spec-217').hidden).toBe(false);
    expect(doc.querySelectorAll('#experiencia details strong').length).toBeGreaterThanOrEqual(45);
    for (let n=220;n<=230;n++) {
      const id = 'ux-'+n;
      navigate(id);
      expect(get('#experiencia').hidden).toBe(false);
      expect(get('#' + id).hasAttribute('open')).toBe(true);
      expect(doc.activeElement).toBe(get('#' + id + ' summary'));
    }
    navigate('traza');
    for (const step of ['work', 'finish', 'plan']) {
      get('[data-step=' + step + ']').click();
      expect(get('[data-stage]:not([hidden])').dataset.stage).toBe(step);
      expect(get('[data-step][aria-pressed=true]').dataset.step).toBe(step);
    }
    navigate('mediciones');
    const select = doc.querySelector<HTMLSelectElement>('#variant')!;
    for (const variant of ['1','2','3']) {
      select.value = variant;
      select.dispatchEvent(new win.Event('change'));
      expect(get('#metrics').textContent).toContain('Variante ' + variant);
      expect(doc.querySelectorAll('#bars i')).toHaveLength(9);
      expect(doc.querySelectorAll('#figures tr')).toHaveLength(3);
      for (const tr of doc.querySelectorAll<HTMLTableRowElement>('#figures tr')) {
        const numbers = Array.from(tr.cells, c => Number(c.textContent.replaceAll('.', '')));
        expect(numbers[2]).toBe(numbers[3]! + numbers[4]! + numbers[5]!);
        expect(numbers[6]).toBe(numbers[4]! + numbers[5]!);
        expect(tr.cells[9]?.textContent).toBe('6/6');
      }
    }
    const closed = doc.querySelectorAll('details:not([open])').length;
    expect(closed).toBeGreaterThan(0);
    win.dispatchEvent(new win.Event('beforeprint'));
    expect(doc.querySelectorAll('details:not([open])')).toHaveLength(0);
    win.dispatchEvent(new win.Event('afterprint'));
    expect(doc.querySelectorAll('details:not([open])')).toHaveLength(closed);
  } finally {
    win.close();
  }
});
