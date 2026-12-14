// Node 22.18+ / 24+. 只调用本地检索；不访问服务器或模型，不改动知识库。
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';

const base = pathToFileURL(resolve(process.argv[2] ?? '.', 'lib/kb') + '/');
const { answerQuery } = await import(new URL('answer.ts', base));
const { rank } = await import(new URL('text.ts', base));
const { seedSources } = await import(new URL('seed.ts', base));
const data = readFileSync(new URL('./retrieval-dev.json', import.meta.url));
const { cases, extra, origin } = JSON.parse(data);
const source = (id,title,text) => ({
  id, title, text, kind:'text', summary:'', tags:[], createdAt:0, openedAt:0
});
const corpora = {seed:seedSources(), extra:extra.map(row=>source(...row))};
const key = (xs) => xs.map(x=>x.sourceId);
const count = (set, xs) => xs.filter(x=>set.has(x)).length;
const details = cases.map(({group,corpus,q,required,optional,anyOf=[]},i)=>{
  const docs = corpora[corpus];
  const allowed = new Set([...required,...optional,...anyOf]);
  for (const id of allowed) assert.ok(docs.some(d=>d.id===id),id);
  const getHits = xs => count(new Set(xs),required) + Number(anyOf.some(x=>xs.includes(x)));
  const need = required.length + Number(anyOf.length>0);
  const ranked = key(rank(q,docs)).slice(0,3);
  const result = answerQuery(q,docs);
  const cited = key(result.citations);
  assert.equal(new Set(cited).size,cited.length);
  assert.ok(cited.length <= 4 && (!!result.empty === !cited.length));
  return {id:i+1,group,corpus,q,required,optional,anyOf,need,ranked,cited,
    rankFound:getHits(ranked),found:getHits(cited),extra:cited.filter(x=>!allowed.has(x))};
});

function metrics(rows){
  const sum = k=>rows.reduce((n,r)=>n+r[k],0);
  const answerable=rows.filter(r=>r.need);
  const unsupported=rows.filter(r=>!r.need);
  const returned=rows.flatMap(r=>r.cited).length;
  const wrong=rows.flatMap(r=>r.extra).length;
  return {questions:rows.length,answerable:answerable.length,needs:sum('need'),
    rankRecallAt3:[sum('rankFound'),sum('need')],citationRecall:[sum('found'),sum('need')],
    citationPrecision:[returned-wrong,returned],wrongCitations:wrong,
    completeCoverage:[answerable.filter(r=>r.found===r.need).length,answerable.length],
    correctAbstentions:[unsupported.filter(r=>!r.cited.length).length,unsupported.length],
    exactAcceptable:[rows.filter(r=>r.found===r.need && !r.extra.length).length,rows.length]};
}
const groups=Object.fromEntries([...new Set(details.map(r=>r.group))].map(group=>[group,metrics(details.filter(r=>r.group===group))]));
const output={origin,node:process.version,fixtureSHA256:createHash('sha256').update(data).digest('hex'),
  all:metrics(details),groups,details};
if (process.argv.includes('--timing')){
  // 对同一批 10 个问题循环预热与计时；100 条由迁移语料复制，不代表生产数据分布。
  const questions=cases.filter((_,i)=>i%6===0).slice(0,10).map(c=>c.q);
  const larger=Array.from({length:92},(_,i)=>{
    const s=corpora.extra[i%corpora.extra.length];
    return {...s,id:'sample-'+i,text:s.text.repeat(12)};
  });
  output.timings=[];
  for (const docs of [corpora.seed, [...corpora.seed,...larger]]){
    for(let i=0;i<40;i++)answerQuery(questions[i%10],docs);
    const times=[];
    for(let i=0;i<200;i++){
      const start=performance.now(); answerQuery(questions[i%10],docs);
      times.push(performance.now()-start);
    }
    times.sort((a,b)=>a-b);
    output.timings.push({docs:docs.length,characters:docs.reduce((n,s)=>n+s.text.length,0),runs:times.length,
      medianMs:+times[99].toFixed(3),p95Ms:+times[189].toFixed(3)});
  }
}
console.log(JSON.stringify(output,null,2));
