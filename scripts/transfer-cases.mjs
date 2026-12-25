// Referencias independientes del código generado. No se envían al proyecto MCP.
export function schedule({ slots, jobs }) {
  // Enumera soluciones en orden cronológico, sin suponer orden topológico.
  let best;
  const ids = jobs.map(j => j.id).sort();
  const starts = {};
  function visit(score, end) {
    const rank = [-score, end, ...ids.map(id => starts[id] ?? slots)];
    const difference = best && rank.findIndex((n, i) => n !== best.rank[i]);
    if (!best || rank[difference] < best.rank[difference])
      best = { rank, result: { score, end, starts: { ...starts } } };
    for (const job of jobs) {
      if (job.id in starts || !job.requires.every(id => id in starts)) continue;
      for (const t of new Set(job.windows)) {
        if (t < end || t + job.duration > slots) continue;
        starts[job.id] = t;
        visit(score + job.score, t + job.duration);
        delete starts[job.id];
      }
    }
  }
  visit(0, 0);
  return best.result;
}

export function telemetry(events) {
  const latest = new Map();
  for (const e of events) if (!latest.has(e.id) || latest.get(e.id).rev <= e.rev) latest.set(e.id, e);
  const rows = [...latest.values()].filter(e => !e.deleted);
  const incidents = [];
  for (const device of [...new Set(rows.map(r => r.device))].sort()) {
    const data = rows.filter(r => r.device === device).sort((a,b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    for (let i = 1; i < data.length; i++) {
      const first = data[i-1];
      if (first.value < 80 || data[i].value < 80 || data[i].t - first.t > 5) continue;
      const start = first.t;
      let peak = Math.max(first.value, data[i].value);
      while (i+1 < data.length && data[i+1].t - data[i].t <= 10 && data[i+1].value >= 60)
        peak = Math.max(peak, data[++i].value);
      const next = data[i+1];
      const end = !next ? null : next.t - data[i].t > 10 ? data[i].t : next.t;
      incidents.push({ device, start, end, peak });
      i++;
    }
  }
  return incidents;
}

export function casesFor(domain) {
  if (!['telemetry', 'schedule'].includes(domain)) throw new Error('Dominio desconocido');
  let seed = 206;
  const random = n => (seed = seed * 16807 % 2147483647) % n;
  const letter = n => String.fromCharCode(65+n);
  const list = (n, fn) => Array.from({ length:n }, (_, i) => fn(i));
  if (domain === 'schedule') {
    const job = (id, windows, duration = 1, score = 1, requires = []) => ({id, windows, duration, score, requires});
    return [
      {slots:2, jobs:[]},
      {slots:1, jobs:[job('B',[0]),job('A',[0])]},
      {slots:2, jobs:[job('A',[1],1,1,['B']),job('B',[0],1,1,['A'])]},
      {slots:4, jobs:[job('A',[0],4,8),job('B',[0,0,-1]),job('C',[1,4],2,10,['B'])]},
      ...list(300, i => {
        const slots = 4+random(7), n = 3+random(5);
        return {slots,jobs:list(n, k => job(letter(n-k-1),list(2+random(4),()=>random(slots+2)-1),
          1+random(3),1+random(6),i%4 && random(2) ? [letter(random(n))] : []))};
      }),
    ];
  }
  const event = (id, t, value, rev=0, device='A', deleted=false) => ({ id,t,value,rev,device,deleted });
  return [
    [],
    [event('A',0,80),event('B',5,80),event('C',15,60),event('D',26,95),event('E',26,99)],
    [event('B',1,90),event('A',0,90),event('A',1,10,1),event('A',0,90,1,'B')],
    [event('A',1,90,2,'A',true),event('A',1,90),event('B',2,90)],
    ...list(500, () => list(10+random(60), () => event(letter(random(25)),random(32),
      [59,60,79,80,81,101][random(6)],random(4),letter(random(2)),random(10)===0))),
  ];
}
