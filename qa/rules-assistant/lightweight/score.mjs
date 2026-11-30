import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {morphologyOf,lemmas,lightCandidates,defaultLightRevision} from '../../../light-russian.mjs';
const repo=process.env.OLYMP_SITE_ROOT || process.cwd();
const {searchRules}=await import(pathToFileURL(repo+'/rules-search.mjs'));
const {readGold}=await import(pathToFileURL(repo+'/qa/rules-assistant/v2-gold.mjs'));
const corpus=JSON.parse(fs.readFileSync(repo+'/docs/rules/ai/corpus.json'));
const custom=fs.readFileSync(new URL('./natural-variants.tsv',import.meta.url),'utf8').trim().split('\n').map((line,i)=>{const [label,message]=line.split('\t');return {id:'R'+i,expected:[label],message}});
const dev=readGold('dev').map(c=>({id:c.id,message:c.turns[0].message,expected:c.turns[0].expected.flatMap(e=>e.numbers)})).filter(c=>c.expected.length);
function grade(rows,key){
  const ranks=rows.map(x=>x[key].findIndex(n=>x.expected.includes(n))+1);
  return {count:rows.length,at1:ranks.filter(x=>x===1).length,at3:ranks.filter(x=>x&&x<=3).length,at8:ranks.filter(x=>x&&x<=8).length,
          mrr8:+(ranks.reduce((s,x)=>s+(x&&x<=8?1/x:0),0)/rows.length).toFixed(4)};
}
const samples={development:dev,priorFrozen:custom};
const report={revision:corpus.revision,tag:defaultLightRevision,metrics:{},examples:[]};
const times=[];
for(const [kind,set] of Object.entries(samples)){
  const rows=[];
  for(const x of set){
    const before=searchRules(x.message,corpus,{ignoreLight:true});
    const clock=performance.now();const light=lightCandidates(x.message,corpus.revision,40);times.push(performance.now()-clock);
    const ranks=new Map(light.map((v,i)=>[v.number,{...v,rank:i}]));
    const mixed=before.map(b=>{
       const e=ranks.get(b.rule.number);
       // Bounded supporting rank; a literal article request is never displaced.
       const bonus=e?(e.shared?11:5)/(1+.4*e.rank):0;
       return {number:b.rule.number,score:b.score+bonus};
    }).sort((a,b)=>b.score-a.score);
    rows.push({...x,before:before.slice(0,8).map(s=>s.rule.number),standalone:light.slice(0,8).map(s=>s.number),hybrid:mixed.slice(0,8).map(s=>s.number)});
  }
  report.metrics[kind]=Object.fromEntries(['before','standalone','hybrid'].map(k=>[k,grade(rows,k)]));
  if(kind==='priorFrozen')report.examples=rows;
}
report.elapsed={firstMs:+times[0].toFixed(1),medianMs:+times.sort((a,b)=>a-b)[Math.floor(times.length/2)].toFixed(1)};
report.morphology=['мерзавцами','бинтовали','избили','сундуками','жалобах','убьёт','украли','соседям','обзывались','семьям','оскорблениями','твоих','угрожавшие','палками','уволила','выклянчивает','прибежавшая','защищённости','раскритиковал','матерей'].map(morphologyOf);
fs.writeFileSync(new URL('./score.json',import.meta.url),JSON.stringify(report,null,2));
console.log(report.metrics,report.elapsed,report.morphology.map(x=>[x.word,x.lemma,x.source]));
