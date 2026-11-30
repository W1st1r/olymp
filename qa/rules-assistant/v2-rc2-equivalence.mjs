// Compare deterministic browser inputs and possible server-independent Qwen interpretations.
// This script does not run a model. Real RC1 answers supply the model-mode message history.
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readGold } from './v2-gold.mjs';
import {loadEvidence} from './v2-rc2-provenance.mjs';

const sha = input => createHash('sha256').update(input).digest('hex');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const fullJSON = (name,data) => writeFileSync(name,JSON.stringify(data,null,2)+'\n');
const read = path => readFileSync(path,'utf8');
const argv=Object.fromEntries(process.argv.slice(2).map((arg,i,args)=>arg.startsWith('--')?[arg.slice(2),args[i+1]]:[]).filter(x=>x.length));
const lab = fileURLToPath(new URL('.',import.meta.url));
const evidence=loadEvidence(lab,argv['prior-results']);
const historyRows=evidence.rows;
const key=(id,turn)=>id+':'+turn;
const remainingDevelopment=readGold('dev').filter(c=>!/^D00[1-9]$/.test(c.id));
const cases=[...readGold('dev').filter(c=>/^D00[1-9]$/.test(c.id)),...['audit','blind','reserve','holdout'].flatMap(readGold)];
if(cases.reduce((n,c)=>n+c.turns.length,0)!==219 || historyRows.size!==219)throw Error('Unexpected RC1 cohort');
const publicFollowup=argv['public-dialog']?json(argv['public-dialog']):{id:'SITE',messages:['Чел мою мать шлюхой назвал','Это было в общем игровом чате OLYMP.']};

// Only strip build-stamped URLs for local executable assets. User-visible text and other URL parameters stay intact.
const normalizeAsset=s=>s.replace(/((?:['"])\.\/[A-Za-z0-9./_-]+\.(?:mjs|js|wasm))\?v=[0-9a-f]{12}(?=['"])/gu,'$1');
const hashValue=value=>sha(JSON.stringify(value));
const plainAnswer=job=>({discoveries:job.entries.filter(e=>e.open).map(e=>({index:e.index,id:null})),
 selections:job.entries.filter(e=>e.options.length).map(e=>({index:e.index,choice:0,kind:0}))});
const uncertainEntries=job=>job.entries.filter(e=>e.open);

async function promptSpace(job,prompt) {
 const traces=new Map();
 const remember=(kind,dialog,choices,length)=>{const t={kind,dialog,choices,length};traces.set(hashValue(t),t);};
 const withOptions=job.entries.filter(e=>e.options.length);
 for(let offset=0;offset<withOptions.length;offset+=2){
  const group=withOptions.slice(offset,offset+2);
  remember('selection',prompt.selectionPrompt(job,group),group.flatMap(e=>[e.options.map((_,i)=>String(i+1)),['1','2','3','4']]),group.length*2);
 }
 const unknown=uncertainEntries(job);
 if(unknown.length){
  // discover groups in original order, with at most three events per call. Every possible second-stage prompt
  // consists of one chapter's menu plus one ordered subsequence of 1–3 open entries. Exercise each such group.
  const chapters=[...new Set(job.catalog.map(r=>r.sectionId))];
  const indexes=unknown.map((_,i)=>i), subsets=[[]];
  for(const i of indexes)for(const s of [...subsets])if(s.length<3)subsets.push([...s,i]);
  for(const [chapterIndex] of chapters.entries()){
   for(const subset of subsets.filter(s=>s.length)){
    let count=0;
    await prompt.discover(job,async (dialog,codes,n)=>{
     const first=count<unknown.length;
     remember(first?'chapter':'article',dialog,codes,n*2);
     if(!first)return '00'.repeat(n);
     const start=count;count+=n;
     return Array.from({length:n},(_,i)=>subset.includes(start+i)?String(chapterIndex+1).padStart(2,'0'):'00').join('');
    });
   }
  }
 }
 return [...traces.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,trace])=>trace);
}

function possibleEpisodeOutputs(job,evidence,corpus,helpers) {
 const checked=[];
 // The production merger processes each selection on its original episode, then each discovery on the same
 // original episode. It tests object identity on discoveries; retain that boolean as well as every output field.
 for(const entry of job.entries){
  const ep=evidence.episodes[entry.index];
  function output(selected,kind){
   try {const value=helpers.withModelCandidate(ep,selected,kind,corpus);return [value===ep,hashValue(value)];}
   catch(error){return ['throws',String(error.code||error.message)];}
  }
  const selections=entry.options.map(opt=>[0,1,2,3].map(kind=>output(opt,kind)));
  const discoveries=entry.open?job.catalog.map(r=>{
   const rule=corpus.rules.find(v=>v.id===r.id);
   const candidate={...helpers.asCandidate(rule,ep,true),discovery:true};
   return [r.id,output(candidate,0)];
  }):[];
  checked.push({index:entry.index,selections,discoveries});
 }
 return checked;
}

async function buildSnapshot(directory, side) {
 const dir=resolve(directory), html=read(join(dir,'index.html'));
 const bundle=html.match(/rules-assistant\.js\?v=([a-f0-9]{12})/u)?.[1];
 if(!bundle)throw Error('Missing static entrypoint fingerprint');
 const base=pathToFileURL(dir+sep), toURL=s=>new URL(s+'?v='+bundle,base).href;
 const rawPrompt=read(join(dir,'local-model-prompt.mjs'));
 // Expose two private pure functions only in a data: test copy. Every dependency remains the unmodified built module.
 const helperText=rawPrompt.replace(/(from\s+)(['"])(\.\/[^'"]+)\2/gu,(_,before,quote,url)=>before+quote+new URL(url,base).href+quote);
 const helpers=await import('data:text/javascript;base64,'+Buffer.from(helperText+'\nexport {withModelCandidate,asCandidate};').toString('base64'));
 const engine=await import(toURL('rules-engine.js'));
 const prompt=await import(toURL('local-model-prompt.mjs'));
 const lite=await import(toURL('rules-lite.mjs'));
 const files=Object.fromEntries(['local-model-worker.mjs','local-model.mjs','local-model-cache.mjs','local-model-files.mjs','ai/corpus.json','ai/archive-manifest.json',
 'runtime/ort-wasm-simd-threaded.jsep.mjs','runtime/ort-wasm-simd-threaded.jsep.wasm','runtime/transformers.min.js'].map(name=>{
  const bytes=readFileSync(join(dir,name));return [name,sha(name.endsWith('.mjs')?normalizeAsset(bytes.toString()):bytes)];
 }));
 // Compare generation, token restrictions and aggregation byte-for-byte. A change in the core engine or merge
 // contract triggers a fresh real suite. Candidate-return internals are compared by evaluating their full finite domain.
 const generation=rawPrompt.slice(rawPrompt.indexOf('function restrict('),rawPrompt.indexOf('function withModelCandidate('));
 if(!generation.includes('function generateAnswer')||!generation.includes('function retrievalPrompt'))throw Error('Unknown Qwen generator layout');
 const lit=read(join(dir,'rules-lite.mjs'));
 const constants=lit.match(/^const generalAdvice\s*=.*$/mu)?.[0];
 if(!constants || !lite.summarize.toString().includes('generalAdvice'))throw Error('Unknown result assembly');
 // The RC2 source adds one optional field to the formatter, whose rendered bytes are compared for every
 // reachable prompt, and one guard around inference, whose actual participation is observed by the worker.
 // Preserve both complete source hashes. Only these two precise operations may escape a mandatory full run.
 const optionalData="...(e.venue?{уточненная_площадка:e.venue}:{}),";
 const oldGate="if(mode==='model'&&partial.episodes.length&&!['unavailable','ambiguous'].includes(selection.state)){";
 const newGate="if(mode==='model'&&!partial.pendingChannel&&partial.episodes.length&&!['unavailable','ambiguous'].includes(selection.state)){";
 const engineCode=normalizeAsset(read(join(dir,'rules-engine.js')));
 if((engineCode.includes(oldGate)?1:0)+(engineCode.includes(newGate)?1:0)!==1)throw Error('Unknown model activation contract');
 const observedSources={fullGenerationAndTemplates:sha(generation),fullEngine:sha(engineCode)};
 Object.assign(files,{'generation-except-compared-optional-field':sha(generation.replace(optionalData,'')),'applyAnswer':sha(prompt.applyAnswer.toString()),'summarize-plus-constant':sha(lite.summarize.toString()+constants),'engine-except-observed-call-gate':sha(engineCode.replace(newGate,oldGate))});
 const manifest=json(join(dir,'ai/archive-manifest.json')), book=json(join(dir,'ai/corpus.json'));
 const observedBundleGraph=side==='old'?Object.fromEntries(Object.keys(evidence.baselineGraph).map(name=>[name,sha(readFileSync(join(dir,name)))])):null;
 if(side==='old' && (bundle!==evidence.baseline || Object.keys(observedBundleGraph).some(k=>observedBundleGraph[k]!==evidence.baselineGraph[k])))throw Error('The purported baseline is not the published RC1 language/model graph');
 const runtimeIndex=read(join(dir,'runtime/SHA256SUMS'));
 for(const name of ['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm']){
   if(!runtimeIndex.includes(sha(readFileSync(join(dir,'runtime',name)))))throw Error('Runtime receipt failed for '+name);
 }
 globalThis.isSecureContext=true;
 if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
 globalThis.fetch=async input=>{
  const u=new URL(input);const path=fileURLToPath(u);
  if(u.protocol!=='file:'||!path.startsWith(dir+sep))throw Error('Unexpected external request in replay');
  return new Response(readFileSync(path));
 };
 let intercepted=null;
 globalThis.Worker=class {
  constructor(src){if(!new URL(src).pathname.endsWith('/local-model-worker.mjs'))throw Error('Unexpected worker');}
  terminate(){}
  postMessage({id,task,job}){
   let result={sessionOnly:true};
   if(task==='generate'){if(intercepted)throw Error('Multiple generation jobs in a single turn');intercepted=structuredClone(job);result=plainAnswer(job);}
   else if(task!=='prepare')throw Error('Unexpected task');
   queueMicrotask(()=>this.onmessage({data:{id,ok:true,result}}));
  }
 };
 await engine.prepareModel({backend:'wasm',consent:true});
 const rows=[], details=[];
 for(const c of cases){
  const previousReal=[],previousFast=[];
  for(const [n,t] of c.turns.entries()){
   const rc1=historyRows.get(key(c.id,n+1));
   if(!rc1 || rc1.engine!=='local' || rc1.modelFailure || rc1.error)throw Error('Missing verified RC1 model outcome');
   const params={message:t.message,revision:manifest.current.revision};
   const fast=await engine.analyzeSituation({...params,mode:'lite',history:previousFast});
   const priorRealFast=await engine.analyzeSituation({...params,mode:'lite',history:previousReal});
   intercepted=null;
   const replay=await engine.analyzeSituation({...params,mode:'model',history:previousReal});
   const job=intercepted;
   const historyOK=rc1.revision===replay.sourceRevision && replay.sourceRevision===book.revision;
   if(side==='old'&&(!job||replay.modelFailure||!historyOK))throw Error('The recorded RC1 inference path cannot be recovered');
   const promptTraces=job?await promptSpace(job,prompt):[];
   const outputs=job&&historyOK?possibleEpisodeOutputs(job,priorRealFast.result,book,helpers):[];
   const fields={fast:hashValue(fast),onRealHistory:hashValue(priorRealFast),job:hashValue(job),promptTraces:hashValue(promptTraces),candidateReturns:hashValue(outputs),sampledFullMerger:hashValue(replay),historyOK};
   rows.push({id:c.id,turn:n+1,...fields,prompts:promptTraces.length,returnVariants:outputs.reduce((a,o)=>a+o.selections.reduce((b,e)=>b+e.length,0)+o.discoveries.length,0)});
   details.push({id:c.id,turn:n+1,fast,modelEvidence:priorRealFast,workerInput:job,reachablePrompts:promptTraces,possibleEpisodeOutputHashes:outputs});
   previousFast.push({message:t.message,result:fast.result,sourceRevision:fast.sourceRevision,eventDate:fast.eventDate});
   previousReal.push({message:t.message,result:rc1.result,sourceRevision:rc1.revision,eventDate:replay.eventDate});
  }
 }
 const extraFast=[];
 for(const c of remainingDevelopment){
  const prior=[];
  for(const [i,turn] of c.turns.entries()){
   const answer=await engine.analyzeSituation({mode:'lite',message:turn.message,history:prior,revision:manifest.current.revision});
   extraFast.push({id:c.id,turn:i+1,hash:hashValue(answer)});
   details.push({id:c.id,turn:i+1,fast:answer});
   prior.push({message:turn.message,result:answer.result,sourceRevision:answer.sourceRevision,eventDate:answer.eventDate});
  }
 }
 engine.disposeModel();
 return {receipt:{bundle,fingerprints:files,rows,extraFast,observedBundleGraph,observedSources},details};
}

// Dates in the frozen RC1 gold set are interpreted against its original November evaluation window.
Date.now=()=>Date.parse('2026-11-30T21:00:00Z');
const output=resolve(argv.out), oldRoot=resolve(argv.baseline),newRoot=resolve(argv.candidate);mkdirSync(output,{recursive:true});
if(oldRoot===newRoot)throw Error('Two separately pinned site roots are required');
const old=await buildSnapshot(oldRoot,'old'),next=await buildSnapshot(newRoot,'new');
const changedDependencies=Object.keys(old.receipt.fingerprints).filter(k=>old.receipt.fingerprints[k]!==next.receipt.fingerprints[k]);
const fields=['fast','onRealHistory','job','promptTraces','candidateReturns','sampledFullMerger','historyOK'];
const diff=old.receipt.rows.map((r,i)=>({id:r.id,turn:r.turn,different:fields.filter(f=>r[f]!==next.receipt.rows[i][f])})).filter(x=>x.different.length);
const extraFastDiff=old.receipt.extraFast.filter((r,i)=>r.hash!==next.receipt.extraFast[i].hash);
const changedCases=new Set(diff.map(x=>x.id));
const complete=changedDependencies.length>0 || changedCases.size>=42; // 20% of 210 conversations makes a new full run simpler to audit.
const otherChangedCases=new Set(extraFastDiff.map(r=>r.id));
const requestedRequired=argv['live-required']==='yes';
const replayMain=cases.filter(c=>complete||changedCases.has(c.id)||(requestedRequired&&c.id[0]==='D'));
const replayMainIds=new Set(replayMain.map(c=>c.id));
const replayCases=[publicFollowup,...[...replayMain,...remainingDevelopment.filter(c=>otherChangedCases.has(c.id))].map(c=>({id:c.id,messages:c.turns.map(t=>t.message)}))];
for(const [name,data] of [['before',old],['after',next]]){
 fullJSON(join(output,name+'-receipt.json'),data.receipt);
 writeFileSync(join(output,name+'-full-inputs.json.gz'),gzipSync(JSON.stringify(data.details),{level:5,mtime:0}));
}
fullJSON(join(output,'real-dialogs.json'),replayCases);
const inheritedByBundle={};
for(const c of cases.filter(c=>!replayMainIds.has(c.id)))for(const [i] of c.turns.entries()){const tag=evidence.originByKey.get(key(c.id,i+1));inheritedByBundle[tag]=(inheritedByBundle[tag]||0)+1;}
const result={referenceSHA256:evidence.original.captureSHA256,referenceLayers:evidence.receipts,baseline:old.receipt.bundle,candidate:next.receipt.bundle,turns:old.receipt.rows.length,cases:cases.length,allFastTurns:old.receipt.rows.length+old.receipt.extraFast.length,allFastChanged:diff.filter(r=>r.different.includes('fast')).length+extraFastDiff.length,extraFastChanges:extraFastDiff.map(({id,turn})=>({id,turn})),changedDependencies,changedTurns:diff.length,changedCases:changedCases.size,byCriterion:Object.fromEntries(fields.map(k=>[k,diff.filter(r=>r.different.includes(k)).length])),changes:diff,fullRealRerun:complete,requiredLiveRequested:requestedRequired,inheritedByBundle,attributedToHistoricalBaseline:Object.values(inheritedByBundle).reduce((a,b)=>a+b,0),attributedToRC1Only:inheritedByBundle[evidence.original.bundle]||0,freshTurnsIncludingPublic:replayCases.reduce((n,c)=>n+c.messages.length,0)};
fullJSON(join(output,'equivalence.json'),result);console.log(JSON.stringify({...result,changes:undefined}));
