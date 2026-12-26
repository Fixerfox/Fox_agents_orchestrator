// Actualiza solo los bloques generados de la wiki. No consulta motores ni servicios.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { verify } from './distributed.mjs';

const file = path => new URL('../'+path,import.meta.url);
const read = path => readFileSync(file(path),'utf8').replaceAll('\r\n','\n');
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export function synchronize(html) {
  const entries = [];
  const proposals = [];
  const proposalIds = ['220','221','222','223','224','225','226','227','228','229','230'];
  const seen = new Set();
  for (const line of read('specs/README.md').split('\n')) {
    if (!line.startsWith('| [')) continue;
    const [,link,title,milestone,status] = line.split('|').map(s=>s.trim());
    const [,id,path] = link.match(/^\[(\d{3})\]\(([-a-z0-9.]+\.md)\)$/) ?? [];
    if (proposalIds.includes(id)) {
      const body = read('specs/'+path);
      const clauses = [...body.matchAll(/^\*\*(R\d+\.\d+)\*\*\s*\[M2[45]\] (.+)$/gm)];
      assert.ok(clauses.length > 0, 'Faltan requisitos de '+link);
      const list = clauses.map(([,key,clause]) => {
        assert.ok(key.startsWith('R'+id+'.'));
        const text = clause.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
        return '<p><strong>'+key+'</strong> '+escape(text)+'</p>';
      });
      proposals.push('<details id="ux-'+id+'"><summary>SPEC-'+id+' · '+escape(title)+
        ' ('+list.length+')</summary>\n'+list.join('\n')+'\n</details>');
    }
    if (!/implementad|^Parcial/i.test(status)) continue;
    assert.ok(id && !seen.has(id), 'Revisar el índice '+link);
    seen.add(id);
    const body = read('specs/'+path);
    const requirements = new Set([...body.matchAll(/\*\*(R\d+\.\d+)\*\*\s*\[(M\d+[a-z]?)\]/g)].map(m=>m[1]));
    entries.push({id,path,title,milestone,status,count:requirements.size});
  }
  assert.equal(proposals.length, proposalIds.length);
  assert.ok(entries.length>190);
  const items = entries.sort((a,b)=>b.id.localeCompare(a.id)).map(({id,path,title,milestone,status,count})=>
    '<div class="spec" id="spec-'+id+'"><a href="#spec-'+id+'">SPEC-'+id+'</a><div>'+escape(title)+
    '<small>'+escape(status)+' · '+escape(milestone)+(count?' · '+count+' req.':'')+' · specs/'+escape(path)+'</small></div></div>');
  const rows = verify(JSON.parse(read('docs/mediciones-217.json')).rows);
  const samples = rows.map(r=>({
    mode:r.mode,variant:r.variant,ms:r.ms,gross:r.gross,cache:r.cache,output:r.output,
    calls:r.calls,rounds:r.rounds,fields:r.grade.fields.length,perfect:r.grade.perfect,
    planner:r.usage.planner ? r.usage.planner.inputTokens+r.usage.planner.outputTokens : 0,
    agents:r.usage.agents ? r.usage.agents.inputTokens+r.usage.agents.outputTokens : 0,
  }));
  function replace(pattern,text) {
    assert.ok(pattern.test(html),'Falta un bloque generado');
    html=html.replace(pattern,()=>text);
  }
  replace(/<!-- proposals:start -->[\s\S]*?<!-- proposals:end -->/,
    '<!-- proposals:start -->\n'+proposals.reverse().join('\n')+'\n<!-- proposals:end -->');
  replace(/<!-- catalog:start -->[\s\S]*?<!-- catalog:end -->/,'<!-- catalog:start -->\n'+items.join('\n')+'\n<!-- catalog:end -->');
  replace(/<script type="application\/json" id="samples">[\s\S]*?<\/script>/,
    '<script type="application/json" id="samples">'+JSON.stringify(samples).replaceAll('<','\\u003c')+'</script>');
  return html;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  writeFileSync(file('docs/wiki.html'),synchronize(read('docs/wiki.html')));
