import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const html = readFileSync(join(__dirname, '../../../docs/wiki.html'), 'utf8');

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
