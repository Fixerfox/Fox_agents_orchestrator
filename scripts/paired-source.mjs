// Copia únicamente archivos de los dos commits revisados. No ejecuta los verificadores.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const arena = '1232e957728e45adb3d2e7d2c45768950cd68333';
const bench = '5c3738c19d99cbe9aa152b0ea9b7d903ea4f93db';
const relocation = process.argv.includes('--relocation');
const task = relocation ? 'WFA-OPS-013' : 'WFA-OPS-015';
async function copy(repo, revision, path, root) {
  const blob = execFileSync('git',['-C',repo,'cat-file','blob',revision+':'+path],{maxBuffer: 2000000});
  const dest = join(root,path);
  await mkdir(dirname(dest),{recursive:true});
  try { await writeFile(dest,blob,{flag:'wx'}); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const actual = await readFile(dest);
    if (path.endsWith('.db')) assert.ok(blob.equals(actual),path);
    else assert.ok(actual.toString().replaceAll('\r\n','\n') === blob.toString().replaceAll('\r\n','\n'),path);
  }
  console.log(revision.slice(0,8),path);
}
const [wfa,ob] = process.argv.slice(2);
await copy(ob,bench,'src/orchestratebench/real_run.py','out/bench-ob');
for (const name of ['verify.py','ref_truth.py','field_contract.py','field_aliases.json','ooo_npc.py'])
  await copy(wfa,arena,'evaluation/tasks/'+task+'/'+name,'out/arena-data');
for (const path of ['instruction.md','environment/workspace/state.db',
  ...(relocation ? ['asset-disposal','counterparty-engagement','decommissioning-2019','handover-pack-standard','hybrid-working-standard','visitor-management'] : ['business-continuity','change-freeze','counterparty-engagement','handover-pack-standard',
    'major-incident-2017','supplier-relationship']).map(p=>'environment/workspace/policies/'+p+'.md')])
  await copy(wfa,arena,'benchmark/tasks/'+task+'/'+path,'out/arena-data');
