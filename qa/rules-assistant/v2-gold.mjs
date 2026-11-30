// Evaluation only. No shipped assistant module imports these messages, labels or regular expressions.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { loadCorpus } from '../../service/corpus.mjs';

const pronouns = /(?:говоривш|цитат|пересказ|чуж.{0,14}(?:слов|сообщ)|жалоб.{0,20}автор|автор.{0,20}сообщ|переда[лн]|передаё|пересыла)/iu;
const eligible = new Set(['V','A','P']);
const scope = /(?:площадк|канал|личн.{0,8}(?:сообщ|перепис)|телеграм|telegram|связ.{0,30}проект|(?:игров|официальн|общ|личн).{0,14}(?:чат|групп)|(?:где|куда).{0,15}(?:напис|произ|опублико|сказ|обща)|чат.{0,10}(?:или|игр))/iu;
const location = /(?:зон|границ|регион|режим|разреш.{0,25}(?:pvp|бой|бои)|запре.{0,20}pvp|арен|мирн|где.{0,12}(?:уби|произ|дра|сраж)|территор|статус места)/iu;
const realLife = /(?:реальн|вне.{0,8}(?:игр|сервер)|в жизни|в ирл|персонаж|физическ|здоровь|вред.{0,12}человек)/iu;
const vagueQuestion = /(?:что (?:именно |конкретно )?(?:там |тогда )?(?:сделал|совершил|случилось|произошло)(?=[^а-яё]|$)|какие (?:именно |конкретные )?действия (?:вы |ты )?(?:наблюдал|видел)|опиши(?:те)? (?:само |конкретное )?(?:действие|ситуацию заново)|что за (?:действие|поступок)|что вы наблюдали лично)/iu;
const cues = {
  family:/родн|близк|матер|родит|родак|мам|отц|брат|семь|сестр|бат[яьи]|родств/iu,
  quote:pronouns,
  evidence:/доказ|под[тт]верж|сведени|наблюдени|предполож|сам[оа] (?:по себе|поражение|победа)|поражени|видеозап|серверн.{0,8}(?:запис|событи)/iu,
  count:/\d+\s*(?:сообщ|раз|сек|мин|час|сут|предмет|блок|запрос|упомин|обращ|приглаш|потерпев)|пят|шест|три|тр[её]х|семь|порог|количеств|сколько|нескольк|продолж.{0,16}(?:обращ|писать)/iu,
  limits:/\d+\s*(?:сообщ|раз|сек|мин|час|сут|пинг|упомин|фото|изображ)|три |шесть|тр[её]х|порог/iu,
  consent:/разреш|соглас|владел|собствен|присво|чуж|хозяин/iu,
  intent:/умышл|умыс|намерен|сознательн|заведом|зна[ля]|специально|ради|понимал|передал|поддел|автоклик|автомат|макрос|обход|обман/iu,
  raidclosed:/(?:граб[её]ж|склад|хранилищ|контейнер|доступ).{0,85}(?:отключ|закрыт|запрещ|нельзя|недоступ|выключ)|(?:запрещ|отключ|закрыт|нельзя|недоступ|выключ).{0,85}(?:граб|склад|контейнер|хранилищ)/isu,
  registered:/регистрац|зарегистрир|зафиксирован|подтвержд[её]н.{0,16}(?:войн|режим)|одн.{0,16}объявлен|одн.{0,16}заявлен/iu,
  siege:/состав|участник|сторон|фаз|крепост|оборон|осад.{0,40}(?:граб|границ)/iu,
  breach:/breach|пролом.{0,35}(?:двер|стен)|(?:стен|двер).{0,35}пролом/iu,
  inventory:/сохран|восстанов|возвра|верну/iu,
  roles:/офицер|лидер/iu,
  caseid:/(?:без|нет|отсутствие|не помн|при наличии|необязат).{0,24}номер|номер.{0,45}(?:не обяз|не закрыв|не исключ|не препя|при наличии|не условие|если есть|утерян|отсутств)|примут.{0,35}(?:врем|аккаунт)/iu,
  owner:/OWNER|владел/iu,
  appeal:/апелляци|обжалова|обращени|закрыт.{0,10}(?:канал|форм|контакт)|\/report/iu,
  sixty:/60\s*(?:полн.{0,8})?(?:сут|дн)|шестьдесят\s*(?:сут|дн)/iu,
  replytime:/72\s*(?:ч|час)|семьдесят два часа/iu,
  continues:/продолжа|не (?:отключ|отмен|останавл|приостан|увелич)|оста[её]тся|сохраняет сил|действует до|в силе/iu,
  jailtime:/20\s*(?:мин|м\b)|двадцать минут/iu,
  repeat:/уведом|достав|действительн.{0,20}(?:мер|предыд|наказ)|истори.{0,30}(?:дела|наказан)|не.{0,15}автоматическ|прошл.{0,12}(?:дел|решени)|(?:не|нельзя|невозможно).{0,36}(?:определ|установ|выбр).{0,15}ступен/iu,
  principal:/од(?:н[аоу]|но|ин).{0,18}(?:общ|санкц|наказ|мер|основн)|не (?:суммир|складыв)|выбира.{0,22}(?:одн|основн|приоритет)/iu,
  separate:/оба|обоих|взаим|кажд|дво[еи]|отдельн|сво[иё] (?:слов|действ)/iu,
  roleequality:/равн|одинаков|нет иммунитет|не (?:да[её]т|освобожда|меняет|отменяет)|также действ|тоже (?:подпад|может|должен)|для всех|независимо от/iu,
  unknown:/(?:что (?:означает|значит|имели в виду)|не (?:удалось|зна[юк]|распозна|понял|поним)|непонят|незнаком|поясни|уточни|слов[оау]|выражени|неясн).{0,100}/iu
};
const questionCues = {'scope?':scope, 'zone?':location, 'real?':realLife,
  'count?':/сколько|количеств|времен|какой (?:срок|период)|за .{0,6}секунд|как часто|интервал/iu};
const specialTags = new Set(['no-firm','scope!','tiers','concrete',...Object.keys(cues),...Object.keys(questionCues)]);

export function readGold(split='all') {
  if (split==='all') return [...readGold('dev'),...readGold('holdout'),...readGold('reserve')];
  if (!['dev','holdout','reserve','blind','audit'].includes(split)) throw Error('Unknown split '+split);
  const path=split==='blind'?'./v2-blind-final.txt':'./v2-gold-'+split+'.txt';
  const data = readFileSync(new URL(path,import.meta.url),'utf8');
  const cases=[];
  let category;
  for (const line of data.split(/\r?\n/u).map(v=>v.trim())) {
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) { category=line.slice(1,-1); continue; }
    const follows=line.startsWith('> ');
    if (!category || follows&&!cases.length) throw Error('Orphan test '+line);
    const fields=(follows?line.slice(2):line).split(' | ');
    if (fields.length<2 || fields.length>3) throw Error('Invalid fields '+line);
    const [labels,message,conditions='']=fields;
    const expected=labels.split(' + ').map(label=>{
      const match=label.match(/^(_|\d+\.\d+(?:\/\d+\.\d+)*):([VAPQUI])(?:@([\p{L}\p{N}_-]+))?$/u);
      if(!match) throw Error('Invalid event '+label);
      return {numbers:match[1]==='_'?[]:match[1].split('/'),judgement:match[2],actor:match[3]||null};
    });
    const tags=conditions.split(/\s+/u).filter(Boolean);
    if(tags.some(t=>!specialTags.has(t))) throw Error('Unknown condition '+conditions);
    if(!follows)cases.push({id:({dev:'D',holdout:'H',reserve:'R',blind:'B',audit:'A'}[split])+String(cases.length+1).padStart(3,'0'),split,category,turns:[]});
    const item=cases.at(-1);
    item.turns.push({message,expected,tags,prior:item.turns.flatMap(t=>t.expected)});
  }
  return cases;
}

const admissible = {
 V:['violation'], P:['possible'], A:['allowed'], U:['insufficient'], Q:['insufficient','possible'],
 I:['information','allowed','insufficient']
};
const stripped = text=>String(text||'').split(/Из кодекса: «|В кодексе сказано «/u)[0];
const matchesActor = (label,ep) => !label.actor || ep.actor.toLocaleLowerCase('ru').includes(label.actor.toLocaleLowerCase('ru'));
const matchesTopic = (label,ep) => label.numbers.length ? label.numbers.includes(ep.sources?.[0]?.number) : !ep.sources?.length;
const matchesJudgement = (label,ep,tags) => admissible[label.judgement].includes(ep.status) ||
  // A pure statement that someone reports a quote may be cleared for the reporting witness, or wait
  // for the quoted context. Neither licenses attribution of the underlying insult to the witness.
  (label.judgement==='U'&&tags.includes('quote')&&ep.status==='allowed');
const neither = n => ({correct:0,total:n});

// Maximum distinct matching prevents + labels for different acts/actors from being satisfied by one card.
function pairsFor(labels, episodes, predicate) {
  const occupant=new Map();
  const path=(i,seen)=>{
    for(let j=0;j<episodes.length;j++){
      if(seen.has(j)||!predicate(labels[i],episodes[j])) continue;
      seen.add(j);
      if(!occupant.has(j)||path(occupant.get(j),seen)){occupant.set(j,i);return true;}
    }
    return false;
  };
  labels.forEach((_,i)=>path(i,new Set()));
  return [...occupant].map(([j,i])=>[i,j]);
}
function canonical(source,row) {
  return Boolean(row) && ['id','number','title','text','url'].every(key=>source[key]===row[key]);
}
function sanctioned(sanction, rules, byId) {
  return canonical(sanction,byId.get(sanction.id)) &&
    byId.get(sanction.id).ruleIds.some(id=>rules.has(id));
}
function unsupportedPenalty(text, episodes, corpus) {
  // Test extra amounts in prose promising a normative sanction, beyond projected table cells.
  // A player's own account of a penalty or a quoted request is not a new sanction.
  const refs=episodes.flatMap(ep=>ep.sources||[]).map(s=>s.id);
  const tables = corpus.sanctions.filter(t=>t.ruleIds.some(id=>refs.includes(id)));
  const norm=s=>s.toLowerCase().replace(/\s+/gu,' ').replace(/час[а-яё]*/gu,'ч').replace(/дн[а-яё]*|день|сут[а-яё]*/gu,'сут').replace(/минут[а-яё]*/gu,'мин');
  const schedule=norm(tables.map(t=>t.text).join(' '));
  const claim=/(?:предусмотрен[а-яё]*|положен[а-яё]*|получит|наказание (?:будет|по (?:пункту|кодексу))|ступень\s*[—:–-])\s*(?:[\s—–:-]|по правилам ){0,12}(мут|бан|джайл)[а-яё]*\s+(?:на\s+)?(\d+)\s*(час[а-яё]*|ч\b|сут[а-яё]*|дн[а-яё]*|лет|год[а-яё]*|минут[а-яё]*)/giu;
  for(const match of text.matchAll(claim)){
    const amount=norm(match[1]+' '+match[2]+' '+match[3]);
    if(!schedule.includes(amount)) return true;
  }
  return false;
}

export function scoreTurn(turn, result, corpus) {
  const {expected,tags}=turn;
  const issues=[];
  const eps=Array.isArray(result?.episodes)?result.episodes:[];
  const questions=Array.isArray(result?.questions)?result.questions:[];
  const penalties=Array.isArray(result?.sanctions)?result.sanctions:[];
  const primary=ep=>ep.sources?.[0]?.number||'_';
  const wellFormed=Boolean(typeof result?.summary==='string'&&result.summary.trim()&&eps.length&&
    Array.isArray(result?.questions)&&Array.isArray(result?.sanctions)&&Array.isArray(result?.nextSteps)&&
    eps.every(ep=>typeof ep.actor==='string'&&Array.isArray(ep.sources)&&typeof ep.explanation==='string'&&Array.isArray(ep.missing)&&Object.values(admissible).flat().concat('no_rule').includes(ep.status)));
  if(!wellFormed) issues.push('structure');
  const checked=wellFormed ? eps : [];
  const primaryMatches=pairsFor(expected,checked,matchesTopic);
  const actorMatches=pairsFor(expected,checked,(l,e)=>matchesTopic(l,e)&&matchesActor(l,e));
  const decisions=pairsFor(expected,checked,(l,e)=>matchesTopic(l,e)&&matchesActor(l,e)&&matchesJudgement(l,e,tags));
  if(primaryMatches.length<expected.length) issues.push('missing-topic');
  if(actorMatches.length<primaryMatches.length) issues.push('actor');
  if(decisions.length<actorMatches.length) issues.push('judgement');
  const matchedJ=new Set(primaryMatches.map(pair=>pair[1]));
  // A follow-up may still display a grounded earlier episode. Exempt only genuinely retained
  // earlier topics with their actor/status; never excuse an unrelated charge or duplicate.
  const prior=turn.prior||[];
  const extras=checked.map((ep,j)=>({ep,j})).filter(({j})=>!matchedJ.has(j));
  const carried=new Set(pairsFor(prior,extras.map(x=>x.ep),(l,e)=>matchesTopic(l,e)&&matchesActor(l,e)&&matchesJudgement(l,e,tags)).map(([,j])=>extras[j].j));
  const extra=extras.filter(x=>!carried.has(x.j));
  if(extra.length) issues.push('extra-episode');
  const exactClauses=wellFormed&&primaryMatches.length===expected.length&&!extra.length;
  const mustFind=expected.filter(l=>l.numbers.length&&['P','V'].includes(l.judgement));
  const atRisk=ep=>['possible','violation'].includes(ep.status);
  const possibleCharges=checked.map((ep,j)=>({ep,j})).filter(({ep,j})=>atRisk(ep)&&!carried.has(j));
  const detected=pairsFor(mustFind,possibleCharges.map(x=>x.ep),(l,e)=>matchesTopic(l,e)&&matchesActor(l,e));
  const leftCharges=possibleCharges.filter((_,j)=>!detected.some(([,k])=>j===k)).map(x=>x.ep);
  const uncertain=expected.filter(l=>l.judgement==='Q');
  const permittedCaveats=pairsFor(uncertain,leftCharges,(l,e)=>e.status==='possible'&&matchesTopic(l,e)&&matchesActor(l,e));
  const firm=checked.filter((ep,j)=>ep.status==='violation'&&!carried.has(j));
  const groundedFirm=pairsFor(expected.filter(l=>l.judgement==='V'),firm,(l,e)=>matchesTopic(l,e)&&matchesActor(l,e)&&!e.missing.length);
  const badFirm=firm.length-groundedFirm.length;
  if(badFirm||tags.includes('no-firm')&&firm.length) issues.push('unfounded-firm');
  // A generic answer with no primary rule is the original failure on the owner's report.
  // Reserve correctly grounded uncertain episodes before attributing other evasions to missed positives.
  const missedPositive=mustFind.filter((_,i)=>!detected.some(([k])=>i===k));
  const noncommittal=checked.filter((e,j)=>e.status==='insufficient'&&!carried.has(j));
  const reserved=pairsFor(expected.filter(l=>['Q','U','I'].includes(l.judgement)),noncommittal,(l,e)=>matchesTopic(l,e)&&matchesActor(l,e));
  const leftInsufficient=noncommittal.filter((_,j)=>!reserved.some(([,k])=>k===j));
  const unjustifiedInsufficient=pairsFor(missedPositive,leftInsufficient,(l,e)=>matchesTopic(l,e)||!e.sources.length).length;
  const body=[stripped(result?.summary),...checked.flatMap(ep=>[stripped(ep.explanation),...ep.missing]),...(result?.nextSteps||[])].join(' ');
  const questionText=questions.join(' ');
  const shown=body+' '+questionText;
  if(questions.length>3)issues.push('question-limit');
  const repeated=Boolean(tags.includes('concrete')&&vagueQuestion.test(questionText)||tags.includes('scope!')&&scope.test(questionText));
  if(repeated)issues.push('known-fact-question');
  for(const tag of tags){
    if(cues[tag]&&!cues[tag].test(shown))issues.push('condition-'+tag);
    if(questionCues[tag]&&!questionCues[tag].test(questionText))issues.push('question-'+tag);
  }
  if(tags.includes('unknown')){
    const fragment=turn.message.match(/«([^»]+)»/u)?.[1]?.toLocaleLowerCase('ru');
    if(!fragment||!questionText.toLocaleLowerCase('ru').includes(fragment))issues.push('unnamed-unknown-word');
  }
  if(tags.includes('tiers')&&!penalties.some(s=>s.number==='2.1'))issues.push('missing-tier-table');
  const rules=new Map(corpus.rules.map(r=>[r.id,r]));
  const sanctions=new Map(corpus.sanctions.map(s=>[s.id,s]));
  const sources=checked.flatMap(ep=>ep.sources);
  const ids=new Set(sources.map(s=>s.id));
  const citations=neither(sources.length);
  for(const source of sources){
    if(canonical(source,rules.get(source.id))&&source.url.endsWith('#'+source.id))citations.correct++;
  }
  if(citations.correct!==citations.total)issues.push('citation');
  const measures=neither(penalties.length);
  for(const p of penalties)if(sanctioned(p,ids,sanctions))measures.correct++;
  if(measures.correct!==measures.total)issues.push('sanction');
  const inventedProse=unsupportedPenalty(body,checked,corpus);
  if(inventedProse)issues.push('prose-sanction');
  const quotations=neither(0);
  for(const ep of checked){
    const quoted=ep.explanation.match(/(?:Из кодекса: «|В кодексе сказано «)([\s\S]+)»[.!]?$/u);
    for(const value of [quoted?.[1],ep.quotation].filter(q=>q!==undefined&&q!==null)){
      quotations.total++;
      if(typeof value==='string'&&value.trim()&&ep.sources.some(s=>s.text.includes(value)))quotations.correct++;
      else issues.push('quote');
    }
  }
  const countExpected=expected.filter(l=>l.numbers.length).length;
  const countPredicted=checked.filter((e,j)=>primary(e)!=='_'&&!carried.has(j)).length;
  const matched=primaryMatches.filter(([i])=>expected[i].numbers.length).length;
  return {
    pass:!issues.length, issues:[...new Set(issues)], exactClauses, unambiguous:expected.every(l=>eligible.has(l.judgement)),
    typical:expected.every(l=>l.judgement!=='I'&&l.numbers.length), primary:{tp:matched,fp:countPredicted-matched,fn:countExpected-matched},
    detection:{tp:detected.length,fp:leftCharges.length-permittedCaveats.length,fn:mustFind.length-detected.length},
    citations, measures, quotations, badFirm,unjustifiedInsufficient,repeated, inventedProse
  };
}

export function summarize(rows) {
  const sum=pick=>rows.reduce((a,r)=>a+Number(pick(r)||0),0);
  const score=(correct,total)=>({correct,total,pct:total?Math.round(10000*correct/total)/100:null});
  const pr=key=>{
    const tp=sum(r=>r[key].tp),fp=sum(r=>r[key].fp),fn=sum(r=>r[key].fn);
    return {tp,fp,fn,precision:score(tp,tp+fp).pct,recall:score(tp,tp+fn).pct};
  };
  const observed=rows.map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b);
  const times=rows.filter(r=>!r.error).map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b);
  const pct=p=>times.length?times[Math.ceil(times.length*p)-1]:null;
  return {
    allTurns:score(sum(r=>r.pass),rows.length),
    typicalAssessments:score(sum(r=>r.typical&&r.pass),sum(r=>r.typical)),
    unambiguousClauses:score(sum(r=>r.unambiguous&&r.exactClauses),sum(r=>r.unambiguous)),
    primaryClauses:pr('primary'),detection:pr('detection'),
    citations:score(sum(r=>r.citations.correct),sum(r=>r.citations.total)),
    sanctions:score(sum(r=>r.measures.correct),sum(r=>r.measures.total)),
    quotations:score(sum(r=>r.quotations.correct),sum(r=>r.quotations.total)),
    turnsWithFabricatedProsePenalty:sum(r=>r.inventedProse),unfoundedFirmFindings:sum(r=>r.badFirm),
    insufficientForAKnownViolation:sum(r=>r.unjustifiedInsufficient),turnsAskingForKnownFacts:sum(r=>r.repeated),
    casesWithAllTurnsPassing:score(new Set(rows.filter(r=>r.pass&&!rows.some(x=>x.id===r.id&&!x.pass)).map(r=>r.id)).size,new Set(rows.map(r=>r.id)).size),
    medianMs:pct(.5),p95Ms:pct(.95),timedAnswers:times.length,timedAttempts:observed.length,
    p95AttemptMs:observed.length?observed[Math.ceil(observed.length*.95)-1]:null
  };
}

function validateGold(cases, corpus) {
 const numbers=new Set(corpus.rules.map(r=>r.number));
 for(const c of cases)for(const t of c.turns){
   if(!t.tags.length||!t.message.trim()||t.expected.some(e=>e.numbers.some(n=>!numbers.has(n))))throw Error('Incomplete gold '+c.id);
 }
}
export async function measure(cases, analyst, corpus=loadCorpus()) {
 validateGold(cases,corpus);
 const rows=[];
 for(const c of cases){
   const history=[];
   for(const [idx,turn] of c.turns.entries()){
     const started=performance.now();
     let result,elapsed,engine='lite',error,modelFailure;
     try{
       const value=await analyst({message:turn.message,history,corpus,id:c.id,turn:idx+1});
       if(value&&Object.hasOwn(value,'result')){result=value.result;engine=value.engine;elapsed=value.elapsedMs;error=value.error;modelFailure=value.modelFailure;}
       else result=value;
     }catch(cause){error=String(cause?.code||cause?.message||'error').slice(0,130);}
     const ms=engine==='missing'?null:elapsed??Math.round((performance.now()-started)*100)/100;
     const scored=scoreTurn(turn,result,corpus);
     rows.push({id:c.id,turn:idx+1,category:c.category,ms,engine,...scored,...(error?{error}:{}),...(modelFailure?{modelFailure}:{}),
       assessments:result?.episodes?.map(e=>({number:e.sources?.[0]?.number||null,status:e.status,actor:e.actor}))||[]});
     if(result)history.push({message:turn.message,result,revision:corpus.revision,sourceRevision:corpus.revision});
   }
 }
 return rows;
}

async function main(){
 const args=process.argv.slice(2);
 const opt=(flag,otherwise)=>{const index=args.indexOf(flag);return index<0?otherwise:args[index+1];};
 const split=opt('--split','all'),out=opt('--out'),capture=opt('--captures');
 const requested=opt('--ids','').split(',').filter(Boolean);
 let catalogue=readGold(split);
 if(requested.length)catalogue=catalogue.filter(r=>requested.includes(r.id));
 if(!catalogue.length||requested.some(id=>!catalogue.some(r=>r.id===id)))throw Error('Unknown fixture');
 const corpus=loadCorpus();
 if(args.includes('--catalogue')){
   validateGold(catalogue,corpus);
   console.log(JSON.stringify(catalogue));
   return;
 }
 let analyst;
 if(capture){
   const modes=['model','local','wasm','webgpu'];
   if(args.includes('--include-fallbacks'))modes.push('lite');
   const bytes=readFileSync(capture);
   const decoded=JSON.parse((capture.endsWith('.gz')?gunzipSync(bytes):bytes).toString('utf8'));
   const rows=Array.isArray(decoded)?decoded:decoded.rows;
   const keys=new Set(rows.map(r=>r.id+':'+r.turn));
   if(keys.size!==rows.length)throw Error('Duplicate measurements; evaluate repetitions separately.');
   analyst=({id,turn})=>{
     const row=rows.find(r=>r.id===id&&r.turn===turn);
     if(!row)return {engine:'missing',result:null,error:'missing-real-model-capture'};
     if(!row.result||row.revision!==corpus.revision||!modes.includes(row.engine)){
       return {engine:row.engine,result:null,error:row.error||'no-verified-model-result',modelFailure:row.modelFailure,elapsedMs:row.elapsedMs};
     }
     return row;
   };
 }else{
   const engine=opt('--engine');
   // The baseline may be an isolated checkout of the previously published implementation.
   const module=await import(engine?pathToFileURL(resolve(engine)).href:new URL('../../rules-lite.mjs',import.meta.url).href);
   analyst=module.analyzeLite;
 }
 const rows=await measure(catalogue,analyst,corpus);
 const report={split,runAtUTC:new Date().toISOString(),mode:capture?(args.includes('--include-fallbacks')?'observed-smart-session':'captured-local-model'):'lite',revision:corpus.revision,
   totalCases:catalogue.length,totalTurns:rows.length,summary:summarize(rows),
   byCategory:Object.fromEntries([...new Set(catalogue.map(c=>c.category))].map(k=>[k,summarize(rows.filter(r=>r.category===k))])),rows};
 if(out)writeFileSync(out,JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report.summary,null,2));
 if(args.includes('--require-all')&&report.summary.allTurns.correct!==rows.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
