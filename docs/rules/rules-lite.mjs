// Lightweight, auditable interpretation. Retrieval alone never establishes an offence.
import {normalize, searchRules} from './rules-search.mjs?v=9e1cd780d48a';
import {assessSocial} from './rules-social.mjs?v=9e1cd780d48a';
import {assessWorld} from './rules-world.mjs?v=9e1cd780d48a';
import {splitDialogue} from './rules-dialog.mjs?v=9e1cd780d48a';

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
function decision(rule,part,full,actor,general) {
 const info={number:rule.number,text:normalize(part),context:normalize(full),actor,rule,question:part.includes('?'),general};
 return rule.reviewed===false ? null : assessSocial(info)||assessWorld(info);
}
function otherSources(rule,nums,corpus) {
 const ids=new Set([rule.id,...nums.map(n=>corpus.rules.find(r=>r.number===n||r.id===n)?.id)]);
 return corpus.rules.filter(r=>ids.has(r.id)).sort((a,b)=>Number(b===rule)-Number(a===rule)).map(source);
}
export function analyzeLite({message,history=[],corpus,note='',editionState='',eventDate=''}) {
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
   const ranked=searchRules((clauseRequest||detail?carry.join(' ')+' ':'')+factual,corpus);
   const pool=vague||fabricated&&ordinary?[]:ranked.slice(0,12);
   if(segment.correction)for(const n of carry){const entry=ranked.find(x=>x.rule.number===n);if(entry&&!pool.includes(entry))pool.push(entry);}
   const hits=pool.filter(x=>x.score>=3.7||carry.includes(x.rule.number)).map(entry=>{
    const d=decision(entry.rule,part,context,actor,general);
    return {...entry,d,priority:entry.score+(d? (d.status==='possible'||d.status==='insufficient'?3:15):0)+(carry.includes(entry.rule.number)?17:0)};
   }).sort((a,b)=>b.priority-a.priority);
   const explicit=hits.filter(x=>x.explicit);
   const selected=explicit.length?explicit.slice(0,3):hits.slice(0,1);
   if(!selected.length||(!selected[0].d&&!selected[0].explicit&&!selected[0].hits&&selected[0].score<7)) {
    const definite=ordinary;
    episodes.push({actor,action:part,status:definite?'no_rule':'insufficient',explanation:definite?'В доступном своде не найден пункт с запретом на описанное обычное действие.':'Не удалось уверенно связать описание с конкретным пунктом.',sources:[],missing:definite?[]:['Само действие и обстоятельства.']});
    if(!definite)questions.push('Что именно сделал участник, где это произошло и что вы наблюдали лично?');
    continue;
   }
   for(const {rule,d,explicit:isExplicit} of selected) {
    const explanationOnly=general||detail||isExplicit;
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
    episodes.push({actor,action:part,status,explanation:resolved.why,sources:src,missing:resolved.missing||[]});
    if(resolved.question)questions.push(resolved.question);
    if(resolved.sanctions!==false&&(status==='violation'||((isExplicit||resolved.sanctions===true)&&/наказ|санкц|мер[аы]|ступен/iu.test(part))))for(const id of rule.sanctionIds)sanctionIds.add(id);
   }
  }
 }
 const firm=episodes.filter(e=>e.status==='violation'), uncertain=episodes.filter(e=>['possible','insufficient'].includes(e.status));
 let summary;
 if(unknownEdition)summary=note||'Применимая редакция на дату события не установлена.';
 else if(episodes.length===1)summary=episodes[0].explanation;
 else if(firm.length)summary=firm.map(e=>e.actor+' — '+e.sources[0].title.toLowerCase()+' (п. '+e.sources[0].number+')').join('. ')+'.'+(uncertain.length?' Для части описания нужны дополнительные обстоятельства.':' Каждый поступок разобран отдельно.');
 else summary=episodes.slice(0,2).map(e=>e.explanation).join(' ');
 if(correction&&!detail)summary='С учётом уточнения «'+original.slice(0,105)+(original.length>105?'…':'')+'». '+summary;
 const steps=unknownEdition?['Проверьте дату, часовой пояс и редакцию, опубликованную для этого события.']:
 firm.length||uncertain.length?[generalAdvice,'При обращении укажите аккаунт, площадку и конкретный эпизод.']:['Откройте пункт, чтобы прочитать условия целиком.'];
 return {summary:summary.slice(0,850),episodes,questions:[...new Set(questions)].slice(0,3),sanctions:corpus.sanctions.filter(s=>sanctionIds.has(s.id)).map(source),nextSteps:steps};
}
