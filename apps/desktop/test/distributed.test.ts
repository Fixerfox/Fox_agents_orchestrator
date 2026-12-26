import { expect,it } from 'vitest';
// @ts-expect-error Scripts externos de medición.
import { grade, optimum, scenario, series, traceTask } from '../../../scripts/distributed-case.mjs';
// @ts-expect-error Scripts externos de medición.
import { verify } from '../../../scripts/distributed.mjs';

it('[R215.1] alterna el orden y reserva las fuentes para el perfil correspondiente',()=>{
  expect(series.map((r:{mode:string})=>r.mode).join(' ')).toBe('solo shared split shared split solo split solo shared');
  for(const id of [1,2,3]) {
    const {skills,goal,full}=scenario(id);
    for(const s of skills) {
      expect(goal).not.toContain(s.ref);
      expect(JSON.stringify([s.id,s.description,s.name])).not.toContain(s.ref);
      expect(full).toContain(s.body);
      expect(skills.filter((k:{body:string})=>k.body.includes(s.ref))).toHaveLength(1);
    }
  }
});

it('[R215.2] exige mínimo factible, presencia de datos y referencias sin aceptar una copia privada',()=>{
  const answers = [ ['AE',132,2,1390], ['BC',152,9,1140], ['DE',168,1,1250] ];
  for (const id of [1,2,3]) {
    const best = optimum(id);
    expect([best.lots,best.units,best.spare,best.cents]).toEqual(answers[id-1]);
    expect(grade(id,'completed',JSON.stringify(best)).perfect).toBe(true);
    expect(grade(id,'question',JSON.stringify(best)).fields).toEqual([]);
    expect(grade(id,'completed',JSON.stringify({...best,cents:String(best.cents)})).perfect).toBe(false);
    expect(grade(id,'completed',JSON.stringify({...best,ref:scenario(id).skills[0].marker}))).toMatchObject({clean:false,perfect:false});
    expect(grade(id,'completed','')).toMatchObject({fields:[],perfect:false});
  }
});

it('[R217.2] [R215.3] separa entrega de skill, referencia estructurada y consulta externa',()=>{
  const {skills}=scenario(1);
  const task = {id:'t1',agentId:'planta',profile:{skills:['rendimiento']}};
  const round = {records:[{taskId:'t1',kind:'result',status:'succeeded',declared:{outputs:{ref:skills[0].ref}}}]};
  const events = [{type:'knowledge.used',kind:'skill',via:'inline',required:true,id:'rendimiento',nodeId:'t1'}];
  expect(traceTask(task,round,[],skills)).toMatchObject({requiredInline:false,structuredRefs:['rendimiento']});
  expect(traceTask(task,{records:[]},events,skills)).toMatchObject({requiredInline:true,recordRefs:[],appliedContextOnly:false});
  expect(traceTask({...task,contextOnly:true},round,[{...events[0],contextOnly:true}],skills))
    .toMatchObject({requestedContextOnly:true,appliedContextOnly:true});
  expect(traceTask(task,round,[...events,{type:'tool.called',nodeId:'t1'}],skills)).toMatchObject({tools:1});
});

it('[R216.3] [R215.4] rechaza series incompletas, modelo o fuente distintos y caché contada dos veces',()=>{
  const rows = series.map(({variant,mode}:{variant:number;mode:string})=>{
    const {goalHash,sourceHash}=scenario(variant);
    return {variant,mode,model:'gpt-6.3-astra',goalHash,sourceHash,ms:1,calls:1,rounds:0,decisions:mode==='solo'?0:1,trace:[],
      status:'completed',grade:grade(variant,'completed',JSON.stringify(optimum(variant))),
      usage:{[mode==='solo'?'solo':'planner']:{inputTokens:10,cachedTokens:8,outputTokens:1}},
      input:10,cache:8,output:1,gross:11,net:3};
  });
  expect(verify(rows)).toHaveLength(9);
  const turn={promptChars:4,systemChars:6,ms:1,inputTokens:10,cachedTokens:8,outputTokens:1,resumed:false};
  const measured=(changes={})=>verify(rows.map((row:{mode:string})=>row.mode==='solo'?row:
    {...row,coordination:{decisions:1,resumed:0,turns:[{...turn,...changes}]}}));
  expect(measured()).toHaveLength(9);
  for(const changes of [{inputTokens:9},{cachedTokens:9},{outputTokens:2},{resumed:true}])
    expect(()=>measured(changes)).toThrow();
  expect(()=>verify(rows.slice(1))).toThrow();
  for(const edit of [{model:'otro'},{sourceHash:'otro'},{net:11},{gross:19},{mode:'shared'},{status:'question'},{calls:0},{grade:{perfect:true}}])
    expect(()=>verify([{...rows[0],...edit},...rows.slice(1)])).toThrow();
});
