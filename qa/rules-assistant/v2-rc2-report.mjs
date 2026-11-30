// Attribute genuine replays and historical measurements separately. Never promote an equivalent past timing to a fresh one.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,copyFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';
import {readGold,measure,summarize} from './v2-gold.mjs';
import {loadEvidence} from './v2-rc2-provenance.mjs';
const args=Object.fromEntries(process.argv.slice(2).map((s,i,a)=>s.startsWith('--')?[s.slice(2),a[i+1]]:[]).filter(x=>x.length));
const root=fileURLToPath(new URL('./',import.meta.url));
const read=path=>JSON.parse(readFileSync(path));
const zipped=path=>JSON.parse(gunzipSync(readFileSync(path)));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const store=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n');
const gz=(path,value)=>writeFileSync(path,gzipSync(JSON.stringify(value),{level:8,mtime:0}));
const input=resolve(args.comparison), output=resolve(args.out), staticDir=resolve(args.candidate), baseline=resolve(args.baseline);
mkdirSync(output,{recursive:true});
const comparison=read(join(input,'equivalence.json')),jobs=read(join(input,'real-dialogs.json'));
const live=zipped(args.captures),meta=read(args.meta),referencePath=join(root,'v2-gold-qualification-smart-captures.json.gz');
const lineage=loadEvidence(root,args['prior-results']);
const key=(id,turn)=>`${id}:${turn}`;
const asMap=rows=>new Map(rows.map(r=>[key(r.id,r.turn),r]));
const before=asMap(zipped(join(input,'before-full-inputs.json.gz'))), after=asMap(zipped(join(input,'after-full-inputs.json.gz')));
const ref=lineage.rows,fresh=asMap(live);
if(fresh.size!==live.length||!meta||meta.bundle!==comparison.candidate||meta.attempted!==jobs.reduce((n,c)=>n+c.messages.length,0)||meta.attempted!==live.length||meta.captureSHA256!==sha(readFileSync(args.captures))||comparison.referenceSHA256!==sha(readFileSync(referencePath)))throw Error('Capture provenance mismatch');
if(meta.changedDuringMeasurement.length||Object.entries(meta.servedModuleHashes).some(([name,hash])=>sha(readFileSync(join(staticDir,name)))!==hash))throw Error('Measured site is not the selected immutable build');
if(jobs.some(c=>c.messages.some((_,i)=>!fresh.has(key(c.id,i+1)))))throw Error('Incomplete real conversation');
const suite=[...readGold('dev'),...['audit','blind','reserve','holdout'].flatMap(readGold)];
const sampledSuites=suite.filter(c=>ref.has(key(c.id,1)));const caseGroups={mandatory:sampledSuites.filter(c=>c.id[0]==='D'),firstExternalAudit:readGold('audit'),allControl:sampledSuites.filter(c=>c.id[0]!=='D'),fullModeSample:sampledSuites};
const scope=(rows,cases)=>{const ids=new Set(cases.map(c=>c.id));return summarize(rows.filter(r=>ids.has(r.id)));};
const brief=summary=>Object.fromEntries(['allTurns','typicalAssessments','unambiguousClauses','detection','citations','quotations','sanctions','unfoundedFirmFindings','turnsAskingForKnownFacts'].map(k=>[k,summary[k]]));
const qc=(record,mode)=>record&&record.result&&!record.error&&(mode==='visible'||record.engine==='local'&&!record.modelFailure)?record:{engine:record?.engine||'missing',result:null,error:record?.error||record?.modelFailure||'no_actual_inference',elapsedMs:record?.elapsedMs};
const quick=async data=>await measure(suite,({id,turn})=>data.get(key(id,turn)).fast.result);
const fastRC1=await quick(before),fastRC2=await quick(after);
async function combined(mode){return await measure(sampledSuites,({id,turn})=>qc(fresh.get(key(id,turn))||ref.get(key(id,turn)),mode));}
const checkAll=await combined('strict');const visible=await combined('visible');
const oldStrict=await measure(sampledSuites,({id,turn})=>qc(ref.get(key(id,turn)),'strict'));
const changedIds=new Set(jobs.filter(r=>r.id!=='SITE').map(r=>r.id));
const freshCases=suite.filter(c=>changedIds.has(c.id));
const freshScored=await measure(freshCases,({id,turn})=>qc(fresh.get(key(id,turn)),'strict'));
const newStrict=Object.fromEntries(Object.entries(caseGroups).map(([name,cases])=>[name,brief(scope(checkAll,cases))]));
const oldMode=Object.fromEntries(Object.entries(caseGroups).map(([name,cases])=>[name,brief(scope(oldStrict,cases))]));
const practical=Object.fromEntries(Object.entries(caseGroups).map(([name,cases])=>[name,brief(scope(visible,cases))]));
const quickSummary=rows=>({all:brief(summarize(rows)),...Object.fromEntries(Object.entries(caseGroups).map(([name,cases])=>[name,brief(scope(rows,cases))]))});
const changed=new Set([...comparison.changes,...comparison.extraFastChanges].map(r=>key(r.id,r.turn)));
const changedTrace=[...before.entries()].filter(([k])=>changed.has(k)).map(([k,v])=>({id:v.id,turn:v.turn,rc1:v,rc2:after.get(k)}));
const publicCase=jobs.find(c=>c.id==='SITE');
async function quickPublic(directory){
 const dir=resolve(directory),base=pathToFileURL(dir+'/'),page=readFileSync(join(dir,'index.html'),'utf8'),version=page.match(/rules-assistant\.js\?v=([0-9a-f]{12})/u)[1];
 const m=read(join(dir,'ai/archive-manifest.json'));
 globalThis.fetch=async u=>{const path=fileURLToPath(new URL(u));if(!path.startsWith(dir+'/'))throw Error('Unexpected asset path');return new Response(readFileSync(path));};
 const engine=await import(new URL('rules-engine.js?v='+version,base));const history=[],result=[];
 for(const message of publicCase.messages){const answer=await engine.analyzeSituation({message,history,revision:m.current.revision,mode:'lite'});result.push(answer.result);history.push({message,result:answer.result,sourceRevision:answer.sourceRevision,eventDate:answer.eventDate});}
 return result;
}
function regression(results){
 const [first,second]=results;const e=second?.episodes?.[0],schema=second?.episodes.length===1&&e?.sources[0]?.number==='2.1';
 const unnecessary=second?.questions?.some(q=>/адресат|кому|какие (?:именно )?слова|что именно|где|площадк|каком.{0,14}чат|кто сказал/iu.test(q));
 const required={sameRuleAndSingleEpisode:Boolean(schema&&first?.episodes[0]?.sources[0]?.number==='2.1'),sameActor:Boolean(e?.actor&&first?.episodes[0]?.actor===e.actor),conductRetained:Boolean(/мат[ье]/iu.test(e?.action||'')&&/шлюх/iu.test(e?.action||'')),scopedDecision:e?.status==='violation',noRepeatedFactQuestion:unnecessary===false};
 return {pass:Object.values(required).every(Boolean),...required,status:e?.status,actor:e?.actor,questions:second?.questions,conclusion:second?.summary,article:e?.sources[0]?.number,venue:e?.venue};
}
const observedPublic=live.filter(r=>r.id==='SITE').sort((a,b)=>a.turn-b.turn);
const previousPublic=await quickPublic(baseline),newPublic=await quickPublic(staticDir),realPublic=observedPublic.map(r=>r.result);
const pub={prompts:publicCase.messages,baselineQuick:regression(previousPublic),currentQuick:regression(newPublic),currentModel:regression(realPublic),currentActualInferences:observedPublic.filter(r=>r.engine==='local'&&!r.modelFailure&&!r.error).length};
function scopeCorrection(turns){
 const first=turns[0]?.episodes[0],third=turns[2],fourth=turns[3],ep=fourth?.episodes[0];const text=[fourth?.summary,ep?.explanation].filter(Boolean).join(' ');
 const checks={originalActor:ep?.actor===first?.actor,originalWords:ep?.action===first?.action,originalPrimaryRule:ep?.sources?.[0]?.number==='2.1',explicitRelative:/матер|мать|мам/iu.test(text),officialScopeRule:ep?.sources?.some(s=>s.number==='1.1')===true,appliesOutsideStatus:ep?.status==='allowed',noAdditionalQuestion:fourth?.questions?.length===0,noSanction:fourth?.sanctions?.length===0,confidentialMessageQualifiedBeforeCorrection:third?.episodes?.some(e=>e.sources.some(s=>s.number==='2.1')&&e.status==='possible')===true};
 return {...checks,pass:Object.values(checks).every(Boolean),actual:{status:ep?.status,actor:ep?.actor,sourceNumbers:ep?.sources?.map(s=>s.number),summary:fourth?.summary,openQuestions:fourth?.questions,sanctionCount:fourth?.sanctions?.length,thirdStatus:third?.episodes?.[0]?.status}};
}
if(publicCase.messages.length===4)pub.fullCrossPlatformCorrection={baselineQuick:scopeCorrection(previousPublic),currentQuick:scopeCorrection(newPublic),currentModel:scopeCorrection(realPublic)};
const originByGroup=Object.fromEntries(Object.entries(caseGroups).map(([group,cases])=>{const counts={};for(const c of cases)for(const [i] of c.turns.entries()){const k=key(c.id,i+1),source=fresh.has(k)?meta.bundle:lineage.originByKey.get(k);counts[source]=(counts[source]||0)+1;}return [group,counts];}));
const models=live.reduce((acc,r)=>{const label=r.error?'error':r.modelFailure?'fallback-'+r.modelFailure:r.engine;acc[label]=(acc[label]||0)+1;return acc;},{});
function checkDisplayedSources(rows){
 const book=read(join(staticDir,'ai/corpus.json')),rules=new Map(book.rules.map(r=>[r.id,r])),sanctions=new Map(book.sanctions.map(r=>[r.id,r]));
 const count=()=>({correct:0,total:0});const out={sources:count(),quotations:count(),sanctions:count()};
 for(const {result} of rows){if(!result)continue;
  const citedIds=new Set();
  for(const ep of result.episodes){
   for(const source of ep.sources){const original=rules.get(source.id);citedIds.add(source.id);out.sources.total++;
    if(original&&['title','number','text','url'].every(k=>original[k]===source[k])&&source.url.endsWith('#'+source.id))out.sources.correct++;
   }
   if(ep.quotation){out.quotations.total++;if(ep.sources.some(s=>rules.get(s.id)?.text.includes(ep.quotation)))out.quotations.correct++;}
  }
  for(const s of result.sanctions){const original=sanctions.get(s.id);out.sanctions.total++;
   if(original&&['title','number','text','url'].every(k=>original[k]===s[k])&&JSON.stringify(s.ruleIds)===JSON.stringify(original.ruleIds)&&s.ruleIds.some(id=>citedIds.has(id)))out.sanctions.correct++;
  }
 }
 return out;
}
const millis=live.filter(r=>r.engine==='local'&&!r.modelFailure&&!r.error).map(r=>r.elapsedMs).sort((a,b)=>a-b);const pct=p=>millis.length?millis[Math.ceil(millis.length*p)-1]:null;
const rc1Receipt=read(join(input,'before-receipt.json')),rc2Receipt=read(join(input,'after-receipt.json'));
const summaries={baselineCommit:args['baseline-sha'],historicalBundleSources:lineage.receipts,candidateCommit:args['candidate-sha'],baselineBundle:comparison.baseline,candidateBundle:comparison.candidate,rc1ReferenceSHA256:comparison.referenceSHA256,rawCaptureSHA256:meta.captureSHA256,
 qualification:'Every frozen fast turn was evaluated on this candidate. The aggregate for smart mode attributes each archived answer to its actual run and includes fresh inferences where required.',
 equivalence:{...comparison,baselineReachablePrompts:rc1Receipt.rows.reduce((n,r)=>n+r.prompts,0),candidateReachablePrompts:rc2Receipt.rows.reduce((n,r)=>n+r.prompts,0),baselineCandidateOutcomes:rc1Receipt.rows.reduce((n,r)=>n+r.returnVariants,0),candidateCandidateOutcomes:rc2Receipt.rows.reduce((n,r)=>n+r.returnVariants,0)},
 modeSampleOrigin:{byGroupAndActualBundle:originByGroup,historicalBaselineCount:comparison.attributedToHistoricalBaseline??comparison.attributedToRC1Only,freshTurnsFromOriginalCohort:live.filter(r=>ref.has(key(r.id,r.turn))).length,additionalFresh:live.filter(r=>!ref.has(key(r.id,r.turn))).length},
 allFast:{published:quickSummary(fastRC1),candidate:quickSummary(fastRC2)},smartCombinedWithHistoricalEvidence:{previousBaseline:oldMode,candidateStrict:newStrict,candidateIncludingAnyFallback:practical},freshActualChecks:{turns:live.length,cases:jobs.length,modes:models,goldOnly:brief(summarize(freshScored)),allNewDisplayedEvidence:checkDisplayedSources(live),medianInferenceMs:pct(.5),p95InferenceMs:pct(.95),timingScope:'Only newly observed RC2 inferences on this laboratory Chromium',blockedRequestsDuringAnalysis:meta.blockedRequestsDuringAnalysis,changedDuringMeasurement:meta.changedDuringMeasurement,memoryEvents:meta.memoryEvents},publicSiteDialog:pub};
store(join(output,'report.json'),summaries);gz(join(output,'changed-inputs.json.gz'),changedTrace);gz(join(output,'complete-fingerprints.json.gz'),{before:rc1Receipt,after:rc2Receipt});
store(join(output,'browser-receipt.json'),meta);copyFileSync(args.captures,join(output,'real-captures.json.gz'));console.log(JSON.stringify({origins:summaries.modeSampleOrigin,fresh:summaries.freshActualChecks,public:pub,newControl:newStrict.allControl}));
