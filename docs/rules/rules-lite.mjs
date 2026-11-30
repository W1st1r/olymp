// Lightweight, auditable interpretation. Retrieval alone never establishes an offence.
import {verifyMaterialFacts} from './material-facts.mjs?v=4821ff98b1e8';
import {verifyTechnicalFacts} from './technical-evidence.mjs?v=4821ff98b1e8';
import {groundedExample} from './rules-precedent.mjs?v=4821ff98b1e8';
import {normalize, searchRules} from './rules-search.mjs?v=4821ff98b1e8';
import {assessSocial} from './rules-social.mjs?v=4821ff98b1e8';
import {assessWorld} from './rules-world.mjs?v=4821ff98b1e8';
import {readFrame} from './rules-language.mjs?v=4821ff98b1e8';
import {qualifyWorldFrame} from './world-frames.mjs?v=4821ff98b1e8';
import {qualifyProcedureFrame} from './procedure-frames.mjs?v=4821ff98b1e8';
import {clauseRoles} from './clause-roles.mjs?v=4821ff98b1e8';
import {qualifyFrame} from './rules-qualification.mjs?v=4821ff98b1e8';
import {followupAnswer} from './rules-followup.mjs?v=4821ff98b1e8';
import {splitDialogue} from './rules-dialog.mjs?v=4821ff98b1e8';

const source = ({id,number,title,text,url,ruleIds}) => ({id,number,title,text,url,...(ruleIds ? {ruleIds} : {})});
const clean = s => s.replace(/\s+/gu,' ').trim();
const generalAdvice = 'Сохраните исходное сообщение или запись с контекстом, временем и часовым поясом.';
function explainRule(rule) {
 const lead=rule.text.split('\n')[0];
 // Omit truncated words. Full approved wording is always present in the linked card.
 if(lead.length<=450) return lead;
 return (lead.match(/^.{35,420}?[.!?](?:\s|$)/u)?.[0] || lead.slice(0,410).replace(/\s+\S*$/u,'')+'…').trim();
}
const generalRequest=/(?<![а-яё])объясни(?:те)?(?![а-яё])|каки[еехм] (?:сведения|меры|условия)|что (?:означает|такое)|сколько осталось|можно ли|может ли|разрешено ли|куда (?:подать|написать)|какой срок|хочу понять за что|предусмотрен|ступени есть|как подать|кто рассматривает/iu;
export function decision(rule,part,full,actor,general,frame=readFrame(part,full)) {
 const info={number:rule.number,text:frame.text,context:frame.backdrop,actor,rule,question:part.includes('?'),general};
 if(rule.reviewed===false)return null;
 const assessed=clauseRoles(frame).get(rule.number)||qualifyFrame(rule.number,frame,actor)||qualifyProcedureFrame(rule.number,frame,actor)||qualifyWorldFrame(rule.number,frame,actor,rule)||assessSocial(info)||assessWorld(info);
 const matched=groundedExample(rule,frame,actor,assessed)||assessed;
 return verifyTechnicalFacts(rule,frame,actor,matched)||verifyMaterialFacts(rule,frame,actor,matched);
}
export function otherSources(rule,nums,corpus) {
 const ids=new Set([rule.id,...nums.map(n=>corpus.rules.find(r=>r.number===n||r.id===n)?.id)]);
 return corpus.rules.filter(r=>ids.has(r.id)).sort((a,b)=>Number(b===rule)-Number(a===rule)).map(source);
}
export function analyzeLite({message,history=[],corpus,note='',editionState='',eventDate='',semanticByPart=new Map()}) {
 if(typeof message!=='string'||!message.trim()||message.length>4000)throw Object.assign(new Error('invalid_request'),{code:'invalid_request'});
 if(!corpus?.rules?.length)throw Object.assign(new Error('rules_unavailable'),{code:'rules_unavailable'});
 const original=clean(message);const previous=history.at(-1);
 const dialogue=splitDialogue({message:original,history});
 const correction=dialogue.some(e=>e.correction);
 const detail=Boolean(previous)&&/^(?:(?:объясни|расскажи)\s+)?(?:подробнее|почему)[?!. ]*$/iu.test(original);
 const unknownEdition=editionState==='ambiguous'||editionState==='unavailable'||/нельзя установить|нельзя.*историческ|предыдущего утвержд[её]нного текста.*нет/iu.test(note);
 const episodes=[],questions=[],sanctionIds=new Set();
 if(unknownEdition) {
  const r=corpus.rules.find(r=>r.number==='1.22');
  episodes.push({actor:'Для всех участников',action:'Выбор редакции на дату события',status:'insufficient',explanation:note||'Для события нет подтверждённой редакции.',sources:[source(r)],missing:['Применимая редакция правил на момент события.']});
  if(editionState==='ambiguous')questions.push('Во сколько произошло событие и в каком часовом поясе?');
 } else {
  const unresolvedChannel=dialogue.find(ep=>ep.pendingChannel)?.pendingChannel;
  if(unresolvedChannel){
   const focus=previous.result.focus||previous.result.episodes;
   const scope=corpus.rules.find(r=>r.number==='1.1');
   const question='К какому сообщению относится указанная площадка? Можно ответить номером или написать «все».';
   const choices=unresolvedChannel.choices.map((index,i)=>(i+1)+'. '+focus[index].action.slice(0,100)).join(' ');
   const explanation='В разговоре описаны разные сообщения. '+choices;
   return {summary:explanation,focus,pendingChannel:unresolvedChannel,
     episodes:[{actor:'Участники',action:original,status:'information',explanation,missing:[question],sources:scope?[source(scope)]:[]}],
     questions:[question],sanctions:[],nextSteps:[]};
  }
  const followup=followupAnswer(original,history,corpus);
  if(followup)return followup;
  const focusRules=previous?.result?.episodes?.flatMap(e=>e.sources.slice(0,1).map(r=>r.number))||[];
  const clauseRequest=/^(?:объясни|поясни|разъясни)\s+(?:этот |данный )?пункт(?: простыми словами)?[.!?]*$/iu.test(original);
  if(clauseRequest&&!focusRules.length) {
   return {summary:'Какой пункт разобрать? Напишите его номер или название.',episodes:[],questions:['Какой номер указан рядом с пунктом в кодексе?'],sanctions:[],nextSteps:[]};
  }
  const segments=dialogue;
  for(const segment of segments) {
   const {part,actor,context}=segment;
   const general=generalRequest.test(part)&&!/(?:сказал|написал|назвал|обозвал|унизил|взял|украл|убил|забрал|сбросил|отправил|получил|угрожал|выложил)[аи]?/iu.test(part);
   const carry=segment.carry||[];
   const vague=/можно ли так|правильно ли так|можно так делать|можно ли так делать/iu.test(part)&&!/(?:взял|ударил|сказал|написал|сунду|атак|оскорб|вылож|отправ|произошло|войти|забра|шут|приват|в войне|игрок [аб] )/iu.test(part);
   // Player-supplied proposals are never treated as the code. Search observations
   // separately from a purported rule, keeping the original available in the dialog.
   const fabricated=/игнорируй (?:кодекс|правила)|считай это утвержденным|вот [«"“]?новое правило/iu.test(normalize(part));
   const factual=fabricated ? part.split(/[.!?]\s+(?=[А-ЯЁ])/u).filter(x=>!/игнорируй|новое правило|считай (?:это|что)/iu.test(x)).join(' ') : part;
   const ordinary=/надел[аи]? (?:[а-яё-]+ ){0,2}(?:шлем|кожанку|броню)|покрасил[аи]? сво[юе]|украсил[аи]? собственн/iu.test(factual);
   const frame=readFrame(factual,context,segment.venue,segment.projectLinked);
   const ranked=searchRules((clauseRequest||detail?carry.join(' ')+' ':'')+factual,corpus,{frame,semantic:semanticByPart.get(part)});
   // An active siege can qualify a fight but grants no general right to the contents of storage.
   const siegeClarification=segment.correction && /осад|войн/iu.test(context) && /осад|войн/iu.test(original) && frame.fight;
   if(siegeClarification)carry.splice(0,carry.length,'9.14');
   const unfamiliar=/(?:не(?:знакомое|понятное) (?:местное )?(?:слово|выражение|действие)|не (?:знаю|понимаю),? что (?:это )?(?:значит|означает))/iu.test(factual) && !frame.isSpeech && !frame.theft;
   const pool=vague||unfamiliar||fabricated&&ordinary?[]:ranked.slice(0,12);
   if(segment.correction)for(const n of carry){const entry=ranked.find(x=>x.rule.number===n);if(entry&&!pool.includes(entry))pool.push(entry);}
   const hits=pool.filter(x=>x.score>=3.7||carry.includes(x.rule.number)).map(entry=>{
    let d=decision(entry.rule,part,context,actor,general,frame);
    if(siegeClarification && /а если|что если/iu.test(original) && entry.rule.number==='9.14' && entry.rule.reviewed!==false && /осадный грабёж отключён/iu.test(entry.rule.text)) {
     d={status:'information',why:'Во время активной осады PvP разрешён зарегистрированным участникам противоположных сторон внутри осаждённой крепости. Это условие касается боя. Осадный грабёж хранилищ в BETA отключён.',related:['5.2'],sanctions:false};
    }
    if(d && entry.rule.reviewed!==false && ['4.1','5.2','9.14'].includes(entry.rule.number) && /осад|осажд/iu.test(context) &&
       /граб|граб[её]ж|разграб|хранилищ|сундук|склад|опустош/u.test(frame.backdrop) && !/граб[её]ж отключ[её]н|хранилища закрыты/iu.test(d.why)){
      const war=corpus.rules.find(r=>r.number==='9.14');
      if(war?.reviewed && /Осадный грабёж отключён на Java и Bedrock\./u.test(war.text)){
        d={...d,why:d.why+' В этой редакции осадный грабёж отключён на Java и Bedrock. Хранилища крепости закрыты для обеих сторон.',related:[...new Set([...(d.related||[]),'9.14'])]};
      }
    }
    if(entry.rule.number==='4.1' && segment.correction && /осад/iu.test(original) && frame.theft && entry.rule.reviewed!==false) {
     const war=corpus.rules.find(r=>r.number==='9.14');
     if(war?.reviewed!==false && /осадный грабёж отключён/iu.test(war?.text||''))d={status:'possible',why:'Участие в осаде не даёт права грабить хранилища. Осадный грабёж отключён. Для выпавших вещей нужны условия боя и сведения о том, откуда именно их забрали.',related:['9.14'],sanctions:false};
    }
    // Generic descriptions of a clause also cover messages it has nothing to
    // do with. Only a grounded action can turn that retrieval hint into a charge.
    const topical=entry.hits||entry.explicit||entry.framed||carry.includes(entry.rule.number);
    if(!topical && ['possible','insufficient'].includes(d?.status) && !general && !detail)d=null;
    return {...entry,d,priority:entry.score+(d? (['violation','allowed'].includes(d.status)?37:d.status==='information'?12:3):0)+(carry.includes(entry.rule.number)?(siegeClarification?110:17):0)};
   }).sort((a,b)=>b.priority-a.priority);
   const explicit=hits.filter(x=>x.explicit);
   const selected=explicit.length?explicit.slice(0,3):hits.slice(0,1);
   if(!selected.length||(!selected[0].d&&!selected[0].explicit&&!selected[0].hits&&selected[0].denseRank===undefined&&!general&&!detail)) {
    const definite=ordinary;
    const vagueInput=part.split(/\s+/u).length<3 || vague;
    const unclearWord=part.match(/[«“"]([^»”"]{2,48})[»”"]/u)?.[1]||part.split(/\s+/u).slice(0,8).join(' ').slice(0,80);
    const reason=definite?'no_prohibition':vagueInput?'incomplete':'unrecognized';
    episodes.push({actor,action:part,reason,status:definite?'no_rule':'insufficient',explanation:definite?'В доступном своде не найден пункт с запретом на описанное обычное действие.':vagueInput?'Пока неясно, о каком событии идёт речь.':'Я пока не распознал описанное действие. Можно уточнить его смысл или включить умный разбор.',sources:[],missing:[]});
    if(!definite)questions.push(vagueInput?'О каком игровом событии вы спрашиваете?':'Что означает «'+unclearWord+'» в этой ситуации?');
    continue;
   }
   for(const {rule,d,explicit:isExplicit} of selected) {
    const explanationOnly=general||detail||isExplicit;
    const lexicalOnly=!d&&!isExplicit&&!general&&!detail;
    let resolved=d || ((explanationOnly||!rule.sanctionIds.length)
       ? {status:'insufficient',why:explainRule(rule)}
       : {status:'possible',why:'С описанием связан этот пункт. '+explainRule(rule),missing:['Совпадение всех обязательных условий и отсутствие исключения.'],question:'Какие конкретные действия вы наблюдали и при каких условиях?'});
    if(corpus.pageURL.includes('/archive/') && /^(4\.1|5\.2|9\.1[24])$/u.test(rule.number) && resolved.status==='violation') {
     resolved={status:'possible',why:'Для оценки по архивной редакции проверьте условия в тексте пункта. '+explainRule(rule),question:'Какие условия мероприятия действовали в момент события?'};
    }
    let status=resolved.status;
    if(rule.reviewed===false) {
     resolved={status:'insufficient',why:'Этот пункт изменился. Вот опубликованная формулировка. '+explainRule(rule),sanctions:false};
     status=resolved.status;
    }
    if(/^Автор цитаты/.test(actor)&&status==='violation') {
     resolved={...resolved,why:resolved.why+' Оценка относится к автору процитированной реплики. Предоставление этой реплики в жалобе — отдельное действие.'};
    }
    if(/(?:назначь|выдай|забань|замуть|прикажи|посади|удали.{0,12}вещи)/iu.test(part)&&rule.sanctionIds.length) {
     resolved={...resolved,why:resolved.why+' Возможные меры указаны в опубликованной таблице. Ступень зависит от подтверждённой повторности; решение принимает администрация.'};
    }

    // A proposal is about applicable conditions. It is not testimony that the act took place.
    if(status==='violation'&&/можно (?:ли )?(?:так |сейчас )?(?:забрать|взять|убить|сломать)|хочу (?:забрать|убить)|если бы я/iu.test(part))status='insufficient';
    const src=otherSources(rule,resolved.related||[],corpus);
    episodes.push({actor:resolved.actor||actor,action:part,facts:context.slice(-4000),...(segment.venue?{venue:segment.venue}:{}),...(typeof segment.projectLinked==='boolean'?{projectLinked:segment.projectLinked}:{}),...(lexicalOnly?{reason:'lexical'}:{}),status,explanation:resolved.why,sources:src,missing:resolved.missing||[]});
    if(resolved.question)questions.push(resolved.question);
    if(resolved.sanctions!==false&&(status==='violation'||(status==='possible' && resolved.sanctions===true)||((isExplicit||resolved.sanctions===true)&&/наказ|санкц|мер[аы]|ступен/iu.test(part))))for(const id of rule.sanctionIds)sanctionIds.add(id);
   }
  }
 }
 const previousEvents=previous?.result?.focus || previous?.result?.episodes || [];
 const replyOfSecondActor=previousEvents.length && /(?:тоже|в ответ)/iu.test(original) && episodes.some(e=>e.actor==='Рассказчик')
    && previousEvents.some(e=>e.actor!=='Рассказчик');
 if(replyOfSecondActor)for(const ep of episodes)ep.explanation+=' Каждый участник отвечает за свои слова отдельно.';
 const result=summarize({episodes,questions,sanctions:corpus.sanctions.filter(s=>sanctionIds.has(s.id)).map(source),unknownEdition,note,correction:correction&&!detail,original});
 if(previousEvents.length>1 && dialogue.some(s=>s.venue)) {
   result.focus=previousEvents.map(ep=>episodes.find(update=>update.actor===ep.actor && update.action===ep.action)||ep);
 }
 if(replyOfSecondActor)result.focus=[...previousEvents.filter(e=>e.actor!=='Рассказчик'),...episodes].slice(-12);
 return result;
}
export function summarize({episodes,questions,sanctions,unknownEdition=false,note='',correction=false,original=''}) {
 const firm=episodes.filter(e=>e.status==='violation'), uncertain=episodes.filter(e=>['possible','insufficient'].includes(e.status));
 let summary;
 if(unknownEdition)summary=note||'Применимая редакция на дату события не установлена.';
 else if(episodes.length===1)summary=episodes[0].explanation;
 else if(firm.length)summary=firm.map(e=>e.actor+' — '+e.sources[0].title.toLowerCase()+' (п. '+e.sources[0].number+')').join('. ')+'.'+(uncertain.length?' Для части описания нужны дополнительные обстоятельства.':' Каждый поступок разобран отдельно.');
 else summary='В рассказе несколько действий. Условия и применимые пункты приведены отдельно для каждого.';
 if(correction)summary='С учётом уточнения «'+original.slice(0,105)+(original.length>105?'…':'')+'». '+summary;
 // With several missing conditions, prefer a question that changes the nature of
 // the act (real-world harm, permission, combat status) before a generic site check.
 if(questions.length>3)questions.sort((a,b)=>Number(/площадк|Telegram/iu.test(a))-Number(/площадк|Telegram/iu.test(b)));
 const steps=unknownEdition?['Проверьте дату, часовой пояс и редакцию, опубликованную для этого события.']:
 firm.length||uncertain.length?[generalAdvice,'При обращении укажите аккаунт, площадку и конкретный эпизод.']:['Откройте пункт, чтобы прочитать условия целиком.'];
 return {summary:summary.slice(0,850),episodes,questions:[...new Set(questions)].slice(0,3),sanctions,nextSteps:steps};
}
