// Data-only, same-origin requests. Conversation and selected dates never form a URL.
import {SEMANTIC_INFO,canUseSemantic,prepareSemantic,semanticReady,semanticCandidatesBatch,disposeSemantic} from './semantic-search.mjs?v=4821ff98b1e8';
import {splitDialogue} from './rules-dialog.mjs?v=4821ff98b1e8';
export {SEMANTIC_INFO,canUseSemantic,prepareSemantic,disposeSemantic};
import {analyzeLite} from './rules-lite.mjs?v=4821ff98b1e8';
import {hydrateArchive, selectArchive} from './rules-archive.js?v=4821ff98b1e8';
import {MODEL_INFO, canUseModel, prepareLocal, generateLocal, disposeLocal} from './local-model.mjs?v=4821ff98b1e8';
import {GPU_MODEL_INFO,canUseGPUModel,prepareGPU,generateGPU,disposeGPU} from './gpu-model.mjs?v=4821ff98b1e8';
export {MODEL_INFO, GPU_MODEL_INFO, canUseModel, canUseGPUModel};
let activeBackend=null, preparing=null;
export function disposeModel() {
 activeBackend=null;preparing=null;
 disposeLocal();disposeGPU();
}
export async function prepareModel(options={}) {
 const {backend='wasm',consent,signal}=options;
 if(!consent)throw failure('consent_required');
 if(!['webgpu','wasm'].includes(backend))throw failure('invalid_request');
 if(signal?.aborted)throw failure('cancelled');
 if(preparing)throw failure('busy');
 if(activeBackend!==backend)disposeModel();
 const operation=Symbol();preparing=operation;
 try{
  const info=await (backend==='webgpu'?prepareGPU:prepareLocal)(options);
  if(signal?.aborted||preparing!==operation)throw failure('cancelled');
  activeBackend=backend;
  return info;
 } catch(error){
  if(preparing===operation)disposeModel();
  throw error;
 } finally{if(preparing===operation)preparing=null;}
}
const failure = code => Object.assign(new Error(code),{code});
const assets = new URL('./',import.meta.url);
const revisions = new Map();
let lastManifest;
const knownStates = new Set(['violation','possible','insufficient','allowed','no_rule','information']);
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
export function dateInText(value) {
 const iso=value.match(/(?:^|[^\d])(20\d\d-[01]\d-[0-3]\d(?:T\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d))?)(?!\d)/u);
 if(iso)return iso[1];
 const numeric=value.match(/(?:^|[^\d])([0-3]?\d)[./]([01]?\d)[./](20\d\d)(?!\d)/u);
 if(numeric)return numeric[3]+'-'+numeric[2].padStart(2,'0')+'-'+numeric[1].padStart(2,'0');
 const named=value.toLocaleLowerCase('ru').match(/(?:^|[^\d])([0-3]?\d)\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+(20\d\d)/u);
 return named ? named[3]+'-'+String(months.indexOf(named[2])+1).padStart(2,'0')+'-'+named[1].padStart(2,'0') : '';
}
async function readStatic(path,signal) {
 if(!/^(?:ai\/(?:archive-manifest|corpus)|archive\/[\w.-]+\/corpus-patch)\.json$/u.test(path))throw failure('rules_unavailable');
 try {
  const response=await fetch(new URL(path,assets),{signal,cache:'no-cache',credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw failure('rules_unavailable');
  return await response.json();
 } catch(cause) {
  const err=failure(signal?.aborted?'cancelled':'rules_unavailable');
  err.offline=cause instanceof TypeError;
  throw err;
 }
}
export function validateResult(result,corpus,permittedSanctions) {
 const rules=new Map(corpus.rules.map(v=>[v.id,v])), sanctions=new Map(corpus.sanctions.map(v=>[v.id,v]));
 const usable=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max;
 const list=(v,max)=>Array.isArray(v)&&v.length<=max&&v.every(s=>usable(s,4096));
 const match=(a,b)=>b&&a.text===b.text&&a.url===b.url&&a.title===b.title&&a.number===b.number;
 if(!result||!usable(result.summary,1200)||!Array.isArray(result.episodes)||result.episodes.length>15||
    !list(result.questions,3)||!list(result.nextSteps,6)||!Array.isArray(result.sanctions))throw failure('invalid_response');
 const cited=new Set();
 for(const ep of result.episodes){
  if(!knownStates.has(ep.status)||!usable(ep.actor,170)||!usable(ep.action,4500)||!usable(ep.explanation,3000)||
     !list(ep.missing,12)||!Array.isArray(ep.sources)||(!ep.sources.length&&['violation','allowed','possible'].includes(ep.status)))throw failure('invalid_response');
  if(ep.quotation && (!ep.sources[0] || !ep.sources[0].text.includes(ep.quotation)))throw failure('invalid_response');
  for(const src of ep.sources) {
   const r=rules.get(src.id);if(!match(src,r))throw failure('invalid_response');
   if(['violation','possible','insufficient','information'].includes(ep.status))r.sanctionIds.forEach(id=>cited.add(id));
  }
 }
 for(const s of result.sanctions)if(!cited.has(s.id)||(permittedSanctions&&!permittedSanctions.has(s.id))||!match(s,sanctions.get(s.id))||JSON.stringify(s.ruleIds)!==JSON.stringify(sanctions.get(s.id)?.ruleIds))throw failure('invalid_response');
 return result;
}

export async function analyzeSituation({message,revision,history=[],eventDate,mode='lite',backend=activeBackend,signal}) {
 if(typeof message!=='string'||!message.trim()||message.length>4000||!Array.isArray(history)||!['lite','model'].includes(mode))throw failure('invalid_request');
 if(history.length>=12)throw failure('dialog_limit');
 if(signal?.aborted)throw failure('cancelled');
 let manifest,offline=false;
 try{manifest=await readStatic('ai/archive-manifest.json',signal);}
 catch(err){
  if(err.code!=='rules_unavailable'||!err.offline||lastManifest?.current.revision!==revision||!revisions.has(revision))throw err;
  manifest=lastManifest;offline=true;
 }
 if(!manifest.current?.revision)throw failure('rules_unavailable');
 if(manifest.current.revision!==revision)throw failure('revision_changed');
 if(!revisions.has(revision)){
  const fresh=await readStatic('ai/corpus.json',signal);
  if(fresh.revision!==revision)throw failure('revision_changed');
  if(!fresh.rules?.length||!fresh.sanctions?.length)throw failure('rules_unavailable');
  revisions.clear();revisions.set(revision,fresh);
 }
 lastManifest=manifest;
 const previous=history.at(-1);
 const date=eventDate||dateInText(message)||previous?.eventDate||'';
 let selection;
 try {selection=selectArchive(date,manifest);}catch {throw failure('invalid_request');}
 if(!date&&/(?:год|месяц|лет|недел[юи]) назад|в прошл(?:ом|ой) (?:году|месяце|сезоне)|по (?:старым|прежним) правилам|тогдашн.{0,8}редакц/iu.test(message)){
  selection={...selection,state:'ambiguous',note:'Уточните дату события и часовой пояс, чтобы выбрать опубликованную на тот момент редакцию. По одному относительному сроку сейчас нельзя установить применимые условия.'};
 }
 let corpus=revisions.get(revision);
 if(selection.state==='archive'){
  if(!revisions.has(selection.revision)){
   const patch=await readStatic(selection.corpusPath,signal);
   try {revisions.set(selection.revision,hydrateArchive(corpus,selection,patch));}catch{throw failure('rules_unavailable');}
  }
  corpus=revisions.get(selection.revision);
 }
 // If the user supplies a historical date on a later turn, rebuild earlier
 // interpretations from the user's words. Never import a finding from another edition.
 const switched=previous?.sourceRevision&&previous.sourceRevision!==corpus.revision;
 let turns=history;
 let input=message;
 if(switched){
  turns=[];
  for(const turn of history){
   const result=analyzeLite({message:turn.message,history:turns,corpus,note:selection.note,editionState:selection.state});
   turns.push({message:turn.message,result,sourceRevision:corpus.revision});
  }
  const dateOnly=/^(?:(?:это|тогда|событие|случай|бой|уточняю|произошло|произошел|произошёл|было|был|дат[ау]|время|состоялся|случилось|мы играли|по москве|в|года?|мск|utc|января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)|[\d\s.,:+/tZ–—-])+$/iu;
  if(dateOnly.test(message.trim())) input=turns.pop().message;
 }
 const semanticByPart=new Map();
 let searchDelayed=false;
 if(semanticReady() && !['unavailable','ambiguous'].includes(selection.state)) {
  const parts=[...new Set(splitDialogue({message:input,history:turns}).map(ep=>ep.part))].slice(0,8);
  if(parts.length)try{
   const lists=await semanticCandidatesBatch({messages:parts,corpus,signal});
   parts.forEach((part,i)=>semanticByPart.set(part,lists[i]));
  }catch(error){if(signal?.aborted)throw failure('cancelled');searchDelayed=true;}
 }
 const partial=analyzeLite({message:input,history:turns,corpus,note:selection.note,editionState:selection.state,eventDate:date,semanticByPart});
 let result=partial, modelFailure;
 if(mode==='model'&&!partial.pendingChannel&&partial.episodes.length&&!['unavailable','ambiguous'].includes(selection.state)){
  if(!activeBackend||activeBackend!==backend)throw failure('model_unavailable');
  try{
   result=await (backend==='webgpu'?generateGPU:generateLocal)({message:input,history:turns,corpus,evidence:partial,semanticByPart,signal});
   validateResult(result,corpus);
  }catch(error){
   const code=error.code||error.message;
   if(signal?.aborted||code==='cancelled')throw failure('cancelled');
   modelFailure=['timeout','invalid_response'].includes(code)?code:'model_unavailable';
   disposeModel();
   result=partial;
  }
 }
 if(signal?.aborted)throw failure('cancelled');
 return {result:validateResult(result,corpus),revision,sourceRevision:corpus.revision,edition:corpus.edition,
  modelFailure,semanticUsed:semanticByPart.size>0,searchDelayed,editionNote:(offline?'Связь с сайтом прервана. Разбор использует ранее загруженную редакцию. ':'')+(switched?'Разбор пересмотрен по другой редакции. ':'')+(selection.note||corpus.status),eventDate:date,modeUsed:result===partial?'lite':'model'};
}
