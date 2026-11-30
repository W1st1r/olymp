// Extract only attributions that can be linked to the user's account of an action.
// A role label or an inferred actor here never establishes that the action happened.
const generic = 'Участник по описанию';
const narrator = 'Рассказчик';
const other = 'Другой игрок';
const clean = s => s.replace(/\s+/gu,' ').trim();
const actionGroups = [
 ['speech', /оскорб|обозв|обзыва|назвал|назвала|называ|унижа|униз|подкол|написа|ругал|пошут|сказал|произн[её]с|ответил/u],
 ['personal', /вылож|выкладыв|опубликов|раскры|публику|разглас|рассыл|разосла|докс/u],
 ['property', /стащи|вломил|присвои|воруе|воров|укра|вз[яе]л|забра|разруши|сломал|снес|снёс|заприват/u],
 ['combat', /удар|победи|атаков|убил|убив|сброси|толкну/u],
 ['delivery', /отправ|присла|спам|заспами|повтори|приглас/u],
 ['deal', /заплати|оплати|продал|купил|обменя|обману/u],
 ['staff', /забан|замут|посади|наказа|поддел|подмени|выдал|снял/u],
 ['play', /автоматизи|включи|добыл|накопа|задюп|клониров|заспавн/u],
 ['threat', /шантаж|угрожа|пригрози/u]
];
const actionPattern = actionGroups.map(([,re]) => re.source).join('|');
const actionStart = '(?:' + actionPattern + ')[а-яё]*';
const actionRX = new RegExp('(?<![а-яё])' + actionStart, 'giu');
const evidence = /сохранил|приложил|цитир|процитир|пересказыва|я видел|я не видел|показал(?:а)? запись|прикрепил|сообщил.{0,20}(?:администрац|команд)|я только переслал/iu;
const correction = /^(?:а если|что если|поправка|исправлю|уточн|именно|я не так|на самом деле|наоборот|да(?:[, !]|$)|нет(?:[, !]|$)|это был|у нас был|мы оба|там был|место было|разрешение (?:было|был)|оказалось)/iu;
const detail = /^(?:(?:объясни|расскажи|поясни)\s+)?(?:подробнее|почему|этот пункт(?: простыми словами)?)[?!. ]*$/iu;
const titleWord = '[А-ЯЁA-Z][а-яёa-z_0-9-]{0,30}';
const handle = '(?:[._][\\p{L}\\p{N}_-]{1,32}|[A-Za-z][A-Za-z_0-9-]{0,31}|' + titleWord + ')';
const roleWords = '(?:[Ии]грок|[Уу]частник|[Мм]одератор|[Сс]отрудник|[Аа]дминистратор|[Сс]оперник|[Зз]ритель|[Пп]ригласивший)';
const roleAt = new RegExp('(?<![\\p{L}\\p{N}])('+roleWords+'(?:\\s+'+handle+')?)(?![\\p{L}\\p{N}])','gu');
const titleAt = new RegExp('(?<![\\p{L}\\p{N}])('+titleWord+')(?![\\p{L}\\p{N}])','gu');
const pronoun = /(?<![\p{L}\p{N}])(я|он|она|они)(?![\p{L}\p{N}])/giu;
const ignoreName = /^(?:А|В|На|У|И|С|Это|Я|Он[аи]?|Мы|По|Вчера|Сегодня|Игрок|Меня|Мой|Моя|Мои|Мой|Сначала|Именно|Что|Нужно|До|Без|Никто|Один|Если|Они|Мы|Потом|Затем|Позже|После|Наоборот|Сейчас|Лично|Возможно|Нет|Да|Жалоба|Сообщение|Хотел|Почему|Можно|Уточнение|Поправка|Во|Эт|Возле|Поскольку|Ничего|Почему|Какое|Какой|Какая|Как|Точного|Вот|Что|Играю|Около|Перед|Идёт|Идет|Просто|Итого|Тогда|Всё|Если|Лично|Кого|При|Пока|Иначе|Creative|Survival|Spectator)$/u;
function narratorName(s) {
 return s.match(/(?:^|[^\p{L}])(?:[Яя]\s*,\s*|[Мм]еня зовут\s+)([А-ЯЁ][а-яё]{1,22})(?=[,.:!\s])/u)?.[1] ||
   s.match(/(?:^|[.!?]\s+)Я\s+([А-ЯЁ][а-яё]{1,22})[,.:!]/u)?.[1];
}
const maskQuotes = s => s.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, q=>' '.repeat(q.length));
const maskBoundaries = s => maskQuotes(s).replace(/(?<=\d)\.(?=\d)/gu,'·');
function typeAt(s) {
 const word = maskQuotes(s).toLowerCase().match(actionRX)?.[0];
 return word ? actionGroups.find(([,re]) => re.test(word))?.[0] : undefined;
}
function quotedAuthor(s) {
 const explicit=s.match(/(?:цитир\p{L}*|привож\p{L}*)\s+(?:фраз\p{L}*|слов\p{L}*|сообщени\p{L}*)\s+([А-ЯЁ][а-яё]{1,23})(?=[\s,:«»])/u);
 return explicit && 'Автор цитаты (' + explicit[1] + ')';
}
function identify(s, self, lastActor) {
 const author=quotedAuthor(s);
 if(author)return author;
 const received=s.match(/(?:получил[аи]?|пришл[ои]) от ([А-ЯЁ][а-яё]{1,23}) (?:три|четыре|пять|\d)/u);
 if(received)return 'Отправитель ('+received[1]+')';
 const masked=maskQuotes(s);
 const action=masked.matchAll(actionRX).next().value;
 if(!action){
   const atStart=masked.match(new RegExp('^(?:'+roleWords+')(?:\\s+'+titleWord+')?(?![\\p{L}])','u'));
   return atStart?.[0] || generic;
 }
 const lead=masked.slice(0,action.index);
 const candidates=[
   ...Array.from(lead.matchAll(roleAt), m=>({index:m.index+m[0].length, rank:3, value:m[0]})),
   ...Array.from(lead.matchAll(titleAt), m=>({index:m.index+m[0].length, rank:2, value:m[0]})).filter(m=>!ignoreName.test(m.value)),
   ...Array.from(lead.matchAll(pronoun),m=>({index:m.index+m[0].length, rank:1, value:/^я$/iu.test(m[0])?self||narrator:lastActor && ![narrator,self,generic].includes(lastActor)?lastActor:other}))
 ];
 candidates.sort((a,b)=>b.index-a.index||b.rank-a.rank);
 if(candidates.length)return candidates[0].value;
 // Subject after the verb ("меня ударил игрок А"). Dative objects never match.
 const after=masked.slice(action.index+action[0].length).match(new RegExp('^\\s+('+roleWords+'(?:\\s+'+handle+')?)(?![\\p{L}])','u'));
 if(after)return after[1];
 if(/^(?:Я\s+)?(?:написал после|забрал вещи|отправил |согласился|добросовестно пожаловался|без разрешения обв[её]л)/iu.test(s))return self||narrator;
 return generic;
}
function sentenceParts(s) {
 const masked=maskBoundaries(s);
 const cuts=[0,...Array.from(masked.matchAll(/[.!?;\n]+(?=\s|$)/gu),m=>m.index+m[0].length),s.length];
 return cuts.slice(1).map((end,i)=>s.slice(cuts[i],end).trim()).filter(Boolean);
}
function clauses(sentence) {
 const masked=maskQuotes(sentence);
 const breaks=/(?:,?\s+(?:а |но |и )|,\s+)(?=(?:(?:потом|затем|также|там же|ещё|еще|в ответ|в отместку|намеренно|сознательно|лично|тут же|сразу)\s+)*(?:[\p{L}]+(?:\s+[\p{L}]+){0,3}\s+)?[\p{L}]+)/giu;
 const cuts=[0];
 for(const match of masked.matchAll(breaks)){
   const before=sentence.slice(cuts.at(-1),match.index);
   const after=sentence.slice(match.index+match[0].length);
   // Conjunctions inside complements/qualifiers do not introduce a new action.
   const next=after.match(new RegExp('^(?:(?:потом|затем|также|там же|ещ[её]|в ответ|в отместку|намеренно|сознательно|лично|тут же|сразу)\\s+)*(?:(?:'+roleWords+'(?:\\s+'+handle+')?|[Яя]|[Оо]н[аи]?|'+titleWord+')\\s+)?(?:(?:в ответ|начал[аи]?|продолжил[аи]?|стал[аи]?|намеренно|лично|его|мне|меня)\\s+)*('+actionStart+')','u'));
   if(next&&typeAt(before)&&typeAt(before)!==typeAt(next[1]))cuts.push(match.index+match[0].length);
 }
 cuts.push(sentence.length);
 return cuts.slice(1).map((end,i)=>sentence.slice(cuts[i],end).replace(/,?\s+(?:и|а|но)\s*$/iu,'').trim()).filter(Boolean);
}
function segments(s,self) {
 const groups=[];
 for(const sentence of sentenceParts(s)){
   for(const [clauseIndex,part] of clauses(sentence).entries()){
     const previous=groups.at(-1);
     const kind=typeAt(part);
     let actor=identify(part,self,previous?.actor);
     if(clauseIndex && previous && !/^(?:(?:затем|после|сразу|в ответ|лично)\s+)*(?:я|мы)(?=\s)/iu.test(part) && [generic,narrator].includes(actor)) actor=previous.actor;
     const denied=/(?<!\p{L})не\s+(?:оскорблял|обзывал|унижал|крал|брал|ударял|атаковал)/iu.test(part);
     const observation=evidence.test(part);
     if(previous?.kind && observation && !kind && !quotedAuthor(part) &&
        /приложил|прикрепил|сохранил|переслал.{0,18}цитат/iu.test(part)) {
       previous.evidence=clean((previous.evidence||'')+' '+part);
       continue;
     }
     const permissionFacts = /(?:хозяин|владелец|организатор|судья|табличк|объявлени).{0,70}(?:разреш|(?:можно|допуск|вправе)\s)/iu.test(part);
     const boundary=/^(?:на следующий день|отдельный случай|другой эпизод).{0,30}(?:произош|случ|эпизод)/iu.test(part);
     if(boundary && previous?.kind && groups.length<8) {
       groups.push({part,kind:undefined,actor:generic,denied:false,permissionFacts:false});
       continue;
     }
     const newActor=previous && previous.actor!==generic && actor!==generic && previous.actor!==actor;
     const independent=kind && previous?.kind && (newActor || previous.kind!==kind || previous.denied!==denied ||
        /^(?:на следующий день|спустя (?:час|день|недел)|затем другой|другой эпизод|в ответ |в отместку |после ухода |тем временем )/iu.test(part));
     if(!previous || (independent && !observation && !previous.permissionFacts && groups.length < 8)) {
       groups.push({part,kind,actor:actor===generic&&kind&&previous?previous.actor:actor,denied,permissionFacts});
     } else {
       previous.part=clean(previous.part+' '+part);
       const author=quotedAuthor(part);
       if(author)previous.actor=author;
       else if((previous.actor===generic || previous.permissionFacts) && actor!==generic && !observation)previous.actor=actor;
       previous.permissionFacts=permissionFacts;
       previous.kind ||= kind;
       if(!observation)previous.denied ||= denied;
     }
   }
 }
 return groups;
}

export function splitDialogue({message,history=[]}) {
 const current=clean(message);
 const previous=history.at(-1);
 const earlier=previous?.result?.episodes||[];
 const self=narratorName([...(history||[]).map(t=>t.message),current].join('. '));
 if(earlier.length && detail.test(current)) {
   return earlier.map(ep=>({part:ep.action, actor:ep.actor, context:ep.action, carry:ep.sources.slice(0,1).map(s=>s.number),detail:true}));
 }
 const follows=earlier.length && (correction.test(current) || (
   previous.result.questions?.length && /^(?:в |на |около |без |после |до |за |три |два |пять |четыре |\d|хозяин |владелец |разрешил|разрешени|согласи|запрет|официальн)/iu.test(current)));
 const parts=segments(current,self);
 return parts.map(item=>{
   const context=clean(item.part+' '+(item.evidence||''));
   if(!follows)return {part:item.part,actor:item.actor,context,carry:[]};
   const direct=earlier.filter(e=>e.actor===item.actor && item.actor!==generic && item.actor!==narrator);
   const relevant=direct.length ? direct : earlier.length===1 ? earlier : [];
   if(!relevant.length)return {part:item.part,actor:item.actor,context,carry:[]};
   const prior=relevant[0];
   // Qualifiers such as consent or a zone describe the earlier transaction. An explicit new actor
   // ("именно Матвей написал") takes precedence when correcting who performed the act.
   const explicitActor=quotedAuthor(item.part)||identify(item.part,self,null);
   const replacement=/именно\s+[А-ЯЁ]|автор(?:ом)?\s+(?:был|оказал)|(?:это |на самом деле )?(?:не )?[А-ЯЁ][а-яё]+\s+(?:написал|забрал|взял|унизил)/u.test(item.part);
   return {part:item.part,actor:replacement&&explicitActor!==generic?explicitActor:prior.actor,
     context:clean(prior.action+' '+context),carry:[...new Set(relevant.flatMap(e=>e.sources.slice(0,1).map(s=>s.number)))], correction:true};
 });
}
