// Optional offline audit of the development-set shortlist, using captured real
// embeddings. No new model inference and no held-out stories are needed here.
import fs from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readGold} from './v2-gold.mjs';
import {searchRules} from '../../rules-search.mjs';
const dir=new URL('./',import.meta.url);
const capture=new URL('semantic-dev-captures.json.gz',dir);
if(process.argv.length===4) {
  const reports=process.argv.slice(2).map(name=>JSON.parse(fs.readFileSync(name,'utf8')));
  fs.writeFileSync(capture,gzipSync(JSON.stringify(reports)));
}
const reports=JSON.parse(gunzipSync(fs.readFileSync(capture)));
const corpus=JSON.parse(fs.readFileSync(new URL('../../docs/rules/ai/corpus.json',import.meta.url)));
const cases=readGold('dev').map(c=>({id:c.id,turn:c.turns[0]})).filter(c=>c.turn.expected.some(e=>e.numbers.length));
function scores(ranked) {
  let rank1=0,top8=0,recip=0,found=0,required=0;
  for(const [i,c] of cases.entries()) {
    const ex=c.turn.expected.filter(e=>e.numbers.length);
    const hits=ex.map(e => ranked[i].slice(0,8).findIndex(n=>e.numbers.includes(n))).filter(j=>j>=0);
    required+=ex.length; found+=hits.length;
    if(hits.length){top8++;const rank=Math.min(...hits)+1;recip+=1/rank;if(rank===1)rank1++;}
  }
  return {rank1,top8,queries:cases.length,mrrAt8:Number((recip/cases.length).toFixed(4)),foundEpisodes:found,requiredEpisodes:required};
}
const result={corpus:corpus.revision,iterations:'All first turns in v2-gold-dev with at least one expected rule, no development acceptance grades or held-out data',
  lexicalAndFrames:scores(cases.map(c=>searchRules(c.turn.message,corpus).map(row=>row.rule.number))),encoders:{}};
for(const report of reports){
  if (report.rows.length!==cases.length || report.rows.some((r,i)=>r.id!==cases[i].id)) throw Error('Capture/gold mismatch');
  const raw=report.rows.map(r=>r.retrieved);
  const hybrid=cases.map((c,i)=>searchRules(c.turn.message,corpus,{semantic:raw[i].map(number=>({number}))}).map(r=>r.rule.number));
  result.encoders[report.model]={denseOnly:scores(raw),hybrid:scores(hybrid),measuredBrowser:report.browser,
    medianSeconds:report.medianSeconds,maximumSeconds:report.maximumSeconds,
    externalRequestsDuringInference:report.externalRequestsWhileQuerying};
}
console.log(JSON.stringify(result,null,2));
