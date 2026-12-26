import assert from 'node:assert/strict';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { model,solo,stopInfo,totals } from './paired.mjs';
import { grade,optimum,scenario,series,traceTask } from './distributed-case.mjs';

async function chatRun(call,goal,skills) {
  const api = async (method,payload) => {
    const response = await call('call_api',{method,payload});
    assert.ok(response.ok,method+' '+JSON.stringify(response.error));
    return response.value;
  };
  const allowed = [];
  for (const {id,name,description,body} of skills) {
    await api('saveSkill',{id,name,description,body});
    const member = await call('create_agent',{name,description,model,
      instructions:'Aplica tu parte a la tarea recibida. Incluye la referencia del parte en los resultados. No uses archivos ni herramientas.'});
    const agent = (await api('listAgents')).find(a=>a.id===member.id);
    assert.ok(agent);
    await api('saveAgent',{...agent,permissions:'readonly',skillIds:[id],required:{skillIds:[id]}});
    allowed.push(member.id);
  }
  const start = Date.now();
  let state = await call('team_start',{goal,allowed,mode:'auto',profile:'custom',simpleModel:model,complexModel:model,parallel:2,rounds:5});
  while (['planning','running'].includes(state.status) && !state.pending?.length && Date.now()-start < 900000)
    state = await call('team_wait',{timeoutMs:20000});
  const ms = Date.now()-start;
  const {chat} = await api('studio',{action:'team'});
  if (['approval','planning','running','question'].includes(state.status)) await call('team_control',{action:'cancel'});
  const trace = [];
  const decisions = chat.coordination?.decisions ?? 0;
  let calls = decisions;
  for (const [index,round] of chat.rounds.entries()) {
    const events = round.runId ? await api('subscribeRun',{runId:round.runId,fromSeq:1}) : [];
    if (round.runId) await api('unsubscribeRun',{value:round.runId});
    calls += events.filter(e=>e.type==='agent.usage').reduce((n,e)=>n+(e.turns??1),0);
    calls += Math.max(0,...events.filter(e=>e.type==='observer.usage').map(e=>e.consults));
    for (const task of round.tasks) {
      assert.equal(task.profile?.model,model);
      trace.push({round:index+1,...traceTask(task,round,events,skills)});
    }
  }
  assert.equal(totals(chat.usage).gross,chat.tokens);
  return {text:chat.messages.at(-1)?.text??'',ms,...stopInfo(state,chat),calls,decisions,trace,coordination:chat.coordination,rounds:chat.rounds.length,usage:chat.usage};
}

const filename = (dir,variant,mode) => join(dir,'distributed-'+variant+'-'+mode+'.json');
export async function runDistributed(call,cwd,dir,variant,mode) {
  assert.ok(series.some(s=>s.variant===variant && s.mode===mode));
  const {goal,skills,full,goalHash,sourceHash} = scenario(variant);
  const {text,...result} = mode === 'solo' ? await solo(cwd,full) : await chatRun(call,mode==='shared'?full:goal,skills);
  const row = {variant,mode,model,goalHash,sourceHash,...result,...totals(result.usage),grade:grade(variant,result.status,text)};
  await writeFile(filename(dir,variant,mode),JSON.stringify(row,null,2),{flag:'wx'});
  console.log('distributed',variant,mode,result.status,row.grade.fields.length,row.ms,row.gross,row.net,row.calls);
}

export function verify(rows) {
  assert.equal(rows.length,series.length);
  for (const {variant,mode} of series) {
    const row = rows.find(r=>r.variant===variant && r.mode===mode);
    const sample = scenario(variant);
    assert.ok(row);
    assert.equal(row.model,model);
    assert.equal(row.goalHash,sample.goalHash);
    assert.equal(row.sourceHash,sample.sourceHash);
    assert.ok(Number.isFinite(row.ms) && row.ms>=0);
    assert.ok([row.calls,row.rounds,row.decisions].every(n=>Number.isSafeInteger(n) && n>=0));
    assert.ok(row.calls>=row.decisions && typeof row.status==='string' && row.status.length);
    if (mode==='solo') {
      assert.deepEqual(Object.keys(row.usage),['solo']);
      assert.ok(row.calls===1 && !row.rounds && !row.decisions);
    } else {
      assert.ok(row.usage.planner && !row.usage.solo && Array.isArray(row.trace));
      if (row.coordination) {
        const {turns,decisions,resumed} = row.coordination;
        assert.equal(decisions,row.decisions);
        assert.equal(turns.length,decisions);
        assert.equal(turns.filter(t=>t.resumed).length,resumed);
        for (const t of turns) {
          assert.ok([t.promptChars,t.systemChars,t.ms,t.inputTokens,t.cachedTokens,t.outputTokens].every(n=>Number.isSafeInteger(n) && n>=0));
          assert.ok(t.cachedTokens<=t.inputTokens && typeof t.resumed==='boolean');
        }
        for(const k of ['inputTokens','cachedTokens','outputTokens'])
          assert.equal(turns.reduce((sum,t)=>sum+t[k],0),row.usage.planner[k]);
      }
    }
    const {fields,perfect,format,clean} = row.grade;
    assert.ok(Array.isArray(fields) && fields.length===new Set(fields).size);
    assert.ok(fields.every(k=>Object.hasOwn(optimum(variant),k)));
    assert.ok(typeof format==='boolean' && typeof clean==='boolean');
    assert.equal(perfect,format && clean && fields.length===6);
    if (row.status!=='completed') assert.ok(!fields.length && !format);
    for (const usage of Object.values(row.usage)) {
      assert.ok([usage.inputTokens,usage.outputTokens,usage.cachedTokens??0].every(n=>Number.isSafeInteger(n) && n>=0));
      assert.ok((usage.cachedTokens??0)<=usage.inputTokens);
    }
    for (const [key,value] of Object.entries(totals(row.usage))) assert.equal(row[key],value);
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  await mkdir(dir,{recursive:true});
  const rows = [];
  for (const {variant,mode} of series) {
    const file = filename(dir,variant,mode);
    const prior = await readFile(file,'utf8').catch(e=>{ if(e.code!=='ENOENT') throw e; });
    if (prior===undefined) {
      const child = spawnSync(process.execPath,['scripts/test-studio-mcp.mjs','--paired',dir,'distributed',String(variant),mode],
        {stdio:'inherit',windowsHide:true});
      if (child.status!==0) process.exit(1);
    }
    rows.push(JSON.parse(prior??await readFile(file,'utf8')));
  }
  console.table(verify(rows).map(r=>({variant:r.variant,mode:r.mode,status:r.status,ms:r.ms,gross:r.gross,cache:r.cache,
    net:r.net,calls:r.calls,rounds:r.rounds,fields:r.grade.fields.length,perfect:r.grade.perfect})));
}
