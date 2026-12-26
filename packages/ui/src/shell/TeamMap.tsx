import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Bot, CheckCircle2, CircleAlert, CircleDashed, Clock3, GitBranch, ListTree, MessageCircleQuestion } from 'lucide-react';
import { AgentAvatar } from '../common';
import { activeStage, failedStage, progressText, stages, waitReason, type TaskProgress, type TaskLink } from './teamProgress';
import './team-map.css';

type Props = {
  rows: TaskProgress[]; selected: TaskProgress; choose(id:string): void;
  list: boolean; setList(list:boolean): void;
};

// Las tandas tienen a lo sumo ocho pasos. Cada columna empieza después de su último requisito local.
const width = 196, height = 110, column = width + 60, line = height + 20;
function layout(steps: TaskProgress[]) {
  const depths = new Map<TaskProgress,number>();
  const levels: TaskProgress[][] = [];
  for (const step of steps) {
    const depth = Math.max(0,...step.incoming.map(l=>(depths.get(l.source) ?? -1)+1));
    depths.set(step,depth);
    (levels[depth] ??= []).push(step);
  }
  const positions = new Map<TaskProgress,{ x:number; y:number }>();
  const count = Math.max(...levels.map(group=>group.length));
  levels.forEach((group,i)=>group.forEach((row,j)=>{
    positions.set(row,{x:column*i+10,y:line*(j+(count-group.length)/2)+20});
  }));
  const path = (link:TaskLink) => {
    const from = positions.get(link.source)!, to = positions.get(link.target)!;
    const x = from.x+width, end = to.x-3;
    const offset = link.resource === undefined ? 0 : 14;
    const y = from.y + height/2 + offset, bottom = to.y + height/2 + offset;
    // Los saltos largos usan el pasillo superior, nunca el interior de otra ficha.
    if (to.x-from.x > column) {
      const top = 7+offset/2;
      return 'M'+x+' '+y+' H'+(x+17)+' V'+top+' H'+(end-17)+' V'+bottom+' H'+end;
    }
    return 'M'+x+' '+y+' C'+(x+40)+' '+y+' '+(end-40)+' '+bottom+' '+end+' '+bottom;
  };
  return { positions, path, width:column*levels.length-40, height:count*line+10,
    links:steps.flatMap(row=>row.incoming.filter(l=>positions.has(l.source))) };
}

export function TeamMap({rows,selected,choose,list,setList}:Props) {
  const marker = useId();
  const current = useRef<HTMLButtonElement>(null);
  const steps = rows.filter(r=>r.round===selected.round);
  const graph = layout(steps);
  const rounds = new Map(rows.map(r=>[r.number,r.task.id]));
  const waiting = rows.find(r=>r.questions.length && r!==selected);
  useLayoutEffect(()=>{
    current.current?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    if (document.activeElement === document.body) current.current?.focus({preventScroll:true});
  },[selected.task.id,list]);
  function node(row: TaskProgress) {
    const { task:t,stage,name,round,result } = row;
    const Icon = stage==='succeeded' ? CheckCircle2 : failedStage(stage) ? CircleAlert : stage==='question'
      ? MessageCircleQuestion : activeStage(stage) ? CircleDashed : Clock3;
    const description = waitReason(row) || row.questions[0]?.text || result?.summary || round.activity?.[t.id]?.recent.at(-1) || t.task;
    const position = graph.positions.get(row);
    return <button type="button" className="tw-step" key={t.id} ref={selected===row ? current : undefined}
      style={!list && graph.links.length && position ? {left:position.x,top:position.y,width,height} : undefined}
      aria-pressed={selected===row} onClick={()=>choose(t.id)}>
      <span className="tw-name"><AgentAvatar name={name} icon={t.profile?.icon} tone={t.profile?.tone}/>
        <b className="tw-ellipsis">{name}</b><small>{t.id}</small></span>
      <span className="tw-phase" data-phase={stage}><Icon size={14}/>{stages[stage]}{list && ' · Tanda '+row.number}</span>
      <span className="tw-description">{description}</span>
    </button>;
  }
  const branch = (parent?:string, depth=0): ReactNode=>{
    const children = rows.filter(r=>(r.task.parent && rows.some(p=>p.task.id===r.task.parent) ? r.task.parent : undefined)===parent);
    if (!children.length || depth>6) return null;
    return <ul>{children.map(row=><li key={row.task.id}>{node(row)}{branch(row.task.id,depth+1)}</li>)}</ul>;
  };
  return <section className="tw-plan" aria-label="Equipo del chat">
    <header>
      <div className="tw-mode">
        {list ? <strong><Bot size={17}/>Orquestador</strong> : rounds.size===1 ? <strong>Tanda {selected.number}</strong> :
          <select aria-label="Tanda del mapa" value={selected.number} onChange={e=>choose(rounds.get(Number(e.target.value))!)}>
            {[...rounds.keys()].map(n=><option key={n} value={n}>Tanda {n}</option>)}
          </select>}
        <div role="group" aria-label="Vista de tareas">
          <button type="button" onClick={()=>setList(false)} aria-pressed={!list}><GitBranch size={15}/>Mapa</button>
          <button type="button" onClick={()=>setList(true)} aria-pressed={list}><ListTree size={15}/>Lista</button>
        </div>
      </div>
      <small aria-live="polite" aria-atomic="true">{progressText(list ? rows : steps)}</small>
      {waiting && <button className="orq-btn orq-btn--small" onClick={()=>choose(waiting.task.id)}>
        <MessageCircleQuestion size={15}/>Pregunta de {waiting.name} · {waiting.task.id}
      </button>}
    </header>
    {list ? <section className="tw-tree" aria-label="Árbol de delegación">{branch()}</section> :
      <section className="tw-graph" aria-label={'Grafo de la tanda '+selected.number}>
        {graph.links.length ? <div className="tw-plot" style={{width:graph.width,height:graph.height}}>
          <svg width={graph.width} height={graph.height} aria-hidden="true">
            <defs><marker id={marker} markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">
              <path d="M0 0 L5 2.5 L0 5Z" fill="context-stroke"/>
            </marker></defs>
            {graph.links.map(link=><path key={[link.source.task.id,link.target.task.id,link.relation].join('/')}
              d={graph.path(link)} markerEnd={'url(#'+marker+')'} data-link={link.relation} data-wait={link.waiting}
              data-error={failedStage(link.source.stage)} data-active={link.source===selected || link.target===selected}/>)}
          </svg>
          {steps.map(node)}
        </div> : <div className="tw-independent">{steps.map(node)}</div>}
      </section>}
    {!list && graph.links.length>0 && <footer>
      {graph.links.some(l=>l.resource===undefined) && <span>Dependencia</span>}
      {graph.links.some(l=>l.waiting) && <span className="tw-waiting">En espera</span>}
      {graph.links.some(l=>l.resource!==undefined) && <span className="tw-resource">Recurso compartido</span>}
    </footer>}
  </section>;
}
