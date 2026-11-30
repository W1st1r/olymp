// Extract only attributions that can be linked to the user's account of an action.
// A role label or an inferred actor here never establishes that the action happened.
import {readFrame, surface, projectConnection} from './rules-language.mjs?v=4821ff98b1e8';
const generic = 'Участник по описанию';
const narrator = 'Рассказчик';
const other = 'Другой игрок';
const clean = s => s.replace(/\s+/gu,' ').trim();
const actionGroups = [
 ['speech', /оскорб|обозв|обзыва|назва|называ|обосра|обсира|полива|чмыр|гноб|унижа|униз|подкол|написа|ругал|пошут|сказал|произн[её]с|ответил/u],
 ['personal', /вылож|выкладыв|опубликов|раскры|публику|разглас|рассыл|разосла|докс/u],
 ['property', /стащи|вломил|присвои|воруе|воров|укра|вз[яе]л|забра|отобра|отжа|подобр|утащ|прикарман|вынес|залут|лутан|разруши|сломал|снес|снёс|заприват/u],
 ['combat', /проиграл|удар|победи|атаков|убил|убив|кильну|киллну|завал|сброси|толкну/u],
 ['delivery', /отправ|присла|спам|заспами|повтори|приглас/u],
 ['deal', /заплати|оплати|продал|купил|обменя|обману/u],
 ['staff', /забан|замут|посади|наказа|поддел|подмени|выдал|снял/u],
 ['play', /автоматизи|включи|добыл|накопа|задюп|клониров|заспавн/u],
 ['threat', /шантаж|угрожа|обещал|пригрози/u]
];
const actionPattern = actionGroups.map(([,re]) => re.source).join('|');
const actionStart = '(?:' + actionPattern + ')[а-яё]*';
const actionRX = new RegExp('(?<![а-яё])' + actionStart, 'giu');
const evidence = /сохранил|приложил|цитир|процитир|пересказыва|я видел|я не видел|показал(?:а)? запись|прикрепил|сообщил.{0,20}(?:администрац|команд)|я только переслал/iu;
const correction = /^(?:а если|что если|поправка|исправлю|уточн|именно|я не так|на самом деле|наоборот|да(?:[, !]|$)|нет(?:[, !]|$)|это был|у нас был|мы оба|там был|место было|разрешение (?:было|был)|оказалось)/iu;
const detail = /^(?:(?:объясни|расскажи|поясни)\s+)?(?:подробнее|почему|этот пункт(?: простыми словами)?)[?!. ]*$/iu;
const titleWord = '[А-ЯЁA-Z][а-яёa-z_0-9-]{0,30}';
const handle = '(?:[._][\\p{L}\\p{N}_-]{1,32}|[A-Za-z][A-Za-z_0-9-]{0,31}|' + titleWord + ')';
const roleWords = '(?:[Ии]грок|[Уу]частник|[Мм]одератор|[Сс]отрудник|[Аа]дминистратор|[Аа]дмин|[Мм]одер|[Чч]ел(?:овек)?|[Тт]ип|[Сс]оперник|[Зз]ритель|[Пп]ригласивший)';
const roleAt = new RegExp('(?<![\\p{L}\\p{N}])('+roleWords+'(?:\\s+'+handle+')?)(?![\\p{L}\\p{N}])','gu');
const titleAt = new RegExp('(?<![\\p{L}\\p{N}])('+titleWord+')(?![\\p{L}\\p{N}])','gu');
const pronoun = /(?<![\p{L}\p{N}])(я|он|она|они)(?![\p{L}\p{N}])/giu;
const ignoreName = /^(?:А|В|На|У|И|С|Это|Я|Он[аи]?|Мы|По|Вчера|Сегодня|Игрок|Меня|Мой|Моя|Мои|Мой|Сначала|Именно|Что|Нужно|До|Без|Никто|Никого|Никому|Ничего|Мою|Моих|Ему|Его|Ей|Мне|Тебе|Её|Ее|Кого|Один|Если|Они|Мы|Потом|Затем|Позже|После|Наоборот|Сейчас|Лично|Возможно|Нет|Да|Жалоба|Сообщение|Хотел|Почему|Куда|Когда|Неясно|Непонятно|Можно|Уточнение|Поправка|Во|Эт|Возле|Поскольку|Ничего|Почему|Какое|Какой|Какая|Как|Точного|Вот|Что|Играю|Около|Перед|Идёт|Идет|Просто|Итого|Тогда|Всё|Если|Лично|Кого|При|Пока|Иначе|Creative|Survival|Spectator)$/u;
function narratorName(s) {
 return s.match(/(?:^|[^\p{L}])(?:[Яя]\s*,\s*|[Мм]еня зовут\s+)([А-ЯЁ][а-яё]{1,22})(?=[,.:!\s])/u)?.[1] ||
   s.match(/(?:^|[.!?]\s+)Я\s+([А-ЯЁ][а-яё]{1,22})[,.:!]/u)?.[1];
}
const maskQuotes = s => s.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, q=>' '.repeat(q.length));
const maskBoundaries = s => maskQuotes(s).replace(/(?<=\d)\.(?=\d)/gu,'·');
function typeAt(s) {
 const word = surface(maskQuotes(s)).match(actionRX)?.[0];
 if(word==='обещал' && !readFrame(s).threats)return undefined;
 if(word)return actionGroups.find(([,re]) => re.test(word))?.[0];
 const frame=readFrame(s);
 if(frame.isSpeech)return 'speech';
 if(frame.threats)return 'threat';
 return undefined;
}
function quotedAuthor(s) {
 const explicit=s.match(/(?:цитир\p{L}*|привож\p{L}*)\s+(?:фраз\p{L}*|слов\p{L}*|сообщени\p{L}*)\s+([А-ЯЁ][а-яё]{1,23})(?=[\s,:«»])/u);
 return explicit && 'Автор цитаты (' + explicit[1] + ')';
}
function identify(s, self, lastActor) {
 const author=quotedAuthor(s);
 if(author)return author;
 const relay=/(?:цитир|пересл|привожу|жалобу)/iu.test(s);
 if(relay && /^(?:я |хочу |для |в (?:моей )?жалобе)/iu.test(s) && readFrame(s).speech.quotedAct)return 'Автор цитаты';
 const kin=s.match(/(?:^|[.!?]\s*)(?:[Мм]оя|[Мм]ой) (мама|мать|папа|отец|сестра|брат|дед|бабушка)\s+(?:(?:мне|в игре|лично|спокойно)\s+){0,3}(?:назва|обозва|оскорби|сказа|пишет)/u);
 if(kin)return kin[1][0].toUpperCase()+kin[1].slice(1)+' рассказчика';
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
 if(candidates.length){
   const value=candidates[0].value;
   return /^(?:чел(?:овек)?|тип)$/iu.test(value)?other:value;
 }
 // Subject after the verb ("меня ударил игрок А"). Dative objects never match.
 const after=masked.slice(action.index+action[0].length).match(new RegExp('^\\s+('+roleWords+'(?:\\s+'+handle+')?)(?![\\p{L}])','u'));
 if(after)return /^(?:чел(?:овек)?|тип)$/iu.test(after[1])?other:after[1];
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
 const breaks=/(?:,?\s+(?:а|но|и|потом|затем|после этого)\s+|,\s*)/giu;
 const cuts=[0];
 for(const match of masked.matchAll(breaks)){
   const before=sentence.slice(cuts.at(-1),match.index);
   const after=sentence.slice(match.index+match[0].length);
   if(!typeAt(before) || /^(?:что|чтобы|когда|котор|где|если|никого не|никому не|лишь бы)\b/u.test(after) || /^(?:что|чтобы|когда|котор|где|если|никого не|никому не)(?:\s|$)/iu.test(after))continue;
   const lead=after.replace(/^(?:(?:потом|затем|также|там же|ещ[её]|в ответ|в отместку|намеренно|лично|тут же|сразу|на следующий день)\s+)*/iu,'');
   const next=lead.match(new RegExp('^(?:(?:'+roleWords+'(?:\\s+'+handle+')?|[Яя]|[Оо]н[аи]?|'+titleWord+')\\s+)?(?:(?:в ответ|начал[аи]?|продолжил[аи]?|стал[аи]?|намеренно|лично|мою|мать|тоже|ему|ей|его|мне|меня)\\s+)*('+actionStart+')','u'));
   if(!next)continue;
   const explicit=/^(?:я|мы|другой игрок|модератор|админ|игрок)\s/iu.test(lead);
   if(typeAt(before)!==typeAt(next[1])||explicit)cuts.push(match.index+match[0].length);
 }
 cuts.push(sentence.length);
 return cuts.slice(1).map((end,i)=>sentence.slice(cuts[i],end).replace(/(?:,\s*(?:потом|затем)?|\s+(?:и|а|но|потом|затем))\s*$/iu,'').trim()).filter(Boolean);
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
     // A demonstrative report ("это написал ...") assigns an author to the
     // preceding words. It does not introduce a second independently sent post.
     if(previous && /^это (?:мне |нам |ему |ей )?(?:прислал|сказал|написал|отправил|произнес)[аи]?\s+(?:мне |нам |ему |ей )?(?:игрок|участник|модератор|сотрудник)(?![а-яё])/iu.test(part)) {
       previous.part=clean(previous.part+' '+part);continue;
     }
     if(previous && denied && observation && actor!==previous.actor){
       previous.evidence=clean((previous.evidence||'')+' '+part);
       continue;
     }
     const qualification=/^(?:неясно|неизвестно|не знаю|не помню|непонятно|я не знаю|я не уверен)[,: ]/iu.test(part);
     const appealRequest=/^(?:куда|как|кому|что нужно|какие сведения).{0,60}(?:жалоб|обращен|апелляц)/iu.test(part)
       && /(?:дали|выдали|назначили|получил[аи]?).{0,20}(?:мут|бан|джайл|наказание)|меня наказали/iu.test(previous?.part||'');
     const unknownPlace=/^(?:я |мы )?не (?:сказал[аи]?|указал[аи]?|уточнил[аи]?|сообщил[аи]?)[, ]+(?:где|чья|чей|чь[её]|какая|какой|была ли)/iu.test(part);
     if(previous && (qualification||unknownPlace||appealRequest)){
       previous.part=clean(previous.part+' '+part);
       continue;
     }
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

// A place can answer a question without naming a speaker or repeating their act.
// An utterance that reports a new act belongs to its own episode, even in the same chat.
const channelPlace=/(?<![а-я])(?:чат[аеу]?|личк[аеу]|телеграм[а-я]*|telegram|дискорд[а-я]*|discord|канал[а-я]*|групп[а-я]*|площадк[а-я]*|сервер[а-я]*|minecraft|майнкрафт[а-я]*)(?![а-я])|личн[а-я]* (?:сообщени|переписк)|в игре|вне проекта|без связи с (?:проектом|olymp)|\/msg/u;
function channelDetail(item,awaitingPlace) {
 const text=surface(item.part);

 if(!item.kind && projectConnection(text)!==undefined)return true;
 if(!channelPlace.test(text))return false;
 if(!item.kind){
   if(awaitingPlace && /чат|личк|переписк|сообщени|групп|телеграм|telegram|дискорд|discord|на (?:[а-я]+ ){0,2}сервере/u.test(text))return true;
   const reply=text.replace(/^(?:да|нет|поправка|уточняю)[,!.:\s—-]+/u,'');
   return /^(?:это (?:был[аио]?|произошл[аио]?|личн[а-я]* |частн[а-я]* |официальн[а-я]* )|(?:разговор|переписка) (?:был|шла|проходил)|не (?:в|на) |в |во |на |через |вне |без связи|личн[а-я]* |общ[а-я]* |игров[а-я]* |официальн[а-я]* |неофициальн[а-я]* |телеграм|telegram|дискорд|discord|чат(?: [a-zа-я_]+)?[.!? ]*$|\/msg)/u.test(reply);
 }
 return item.kind==='speech' && /(?:это|так)[ ]+(?:мне |ему |ей )?(?:написал|сказал)|(?:написал|сказал)[аи]? (?:мне |ему |ей )?(?:это|так)(?![а-я])/u.test(text)
   && !readFrame(item.part).isSpeech;
}

function atChannel(ep,location,projectLinked) {
 return {part:ep.action,actor:ep.actor,context:clean((ep.facts||ep.action)+' '+location),
   venue:location,...(typeof projectLinked==='boolean'?{projectLinked}:{}),carry:ep.sources.slice(0,1).map(s=>s.number),correction:true};
}

export function splitDialogue({message,history=[]}) {
 const current=clean(message);
 const previous=history.at(-1);
 const earlier=previous?.result?.focus || previous?.result?.episodes || [];
 const pending=previous?.result?.pendingChannel;
 if(pending) {
   const choice=surface(current).trim().replace(/[.!?]+$/u,'');
   const options=pending.choices.map(index=>earlier[index]).filter(Boolean);
   if(/^(?:все|оба|обе)(?: (?:реплики|сообщения|эпизода))?$/u.test(choice))return options.map(ep=>atChannel(ep,pending.place));
   const selected=choice.match(/^(?:(?:к|про) )?(перв[а-я]*|втор[а-я]*|последн[а-я]*|[1-9])(?: (?:реплик|сообщени|эпизод)[а-я]*)?$/u);
   if(selected){
     const word=selected[1];
     let index=Number(word)-1;
     if(word.startsWith('перв'))index=0;
     if(word.startsWith('втор'))index=1;
     if(word.startsWith('последн'))index=options.length-1;
     if(options[index])return [atChannel(options[index],pending.place)];
   }
 }
 const self=narratorName([...(history||[]).map(t=>t.message),current].join('. '));
 if(earlier.length && detail.test(current)) {
   return earlier.map(ep=>({part:ep.action, actor:ep.actor, context:ep.facts||ep.action, venue:ep.venue, projectLinked:ep.projectLinked, carry:ep.sources.slice(0,1).map(s=>s.number),detail:true}));
 }
 const follows=earlier.length && (correction.test(current) || (
   previous.result.questions?.length && /^(?:в |на |около |без |после |до |за |три |два |пять |четыре |\d|хозяин |владелец |разрешил|разрешени|согласи|запрет|официальн)/iu.test(current)));
 const parts=segments(current,self);
 const conversation=earlier.filter(ep=>ep.sources[0]?.number.startsWith('2.'));
 return parts.flatMap(item=>{
   const context=clean(item.part+' '+(item.evidence||''));
   // A plain yes/no belongs only to a pending question about affiliation.
   // Reuse the actual place the player already gave, together with this answer.
   const affiliation=conversation.filter(ep=>ep.missing?.some(s=>/относилась к проекту|связана с обращением/u.test(s)));
   const yesNo=surface(item.part).trim().match(/^(да|нет)(?:[,.! ]+(?:связан[а-я]*|относил[а-я]*|не связан[а-я]*|не относил[а-я]*))?[.! ]*$/u);
   if(affiliation.length===1 && yesNo){
     const ep=affiliation[0];
     return atChannel(ep,[ep.venue,item.part].filter(Boolean).join(' '),yesNo[1]==='да');
   }
   const awaitingPlace=conversation.filter(ep=>ep.missing?.some(s=>/площадк|личн[а-я]* переписк|Minecraft OLYMP|связана с обращением/iu.test(s)));
   const venueReply=conversation.length && channelDetail(item,awaitingPlace.length>0);
   if(venueReply){
     const matched=conversation.filter(ep=>item.actor!==generic && item.actor===ep.actor);
     const targets=matched.length ? matched : awaitingPlace.length ? awaitingPlace : conversation;
     if(targets.length===1 || /об[ае] (?:реплик|сообщени)|все (?:реплики|сообщения)/iu.test(item.part)){
       return targets.map(ep=>atChannel(ep,item.part));
     }
     return {part:item.part,context,actor:generic,carry:[],pendingChannel:{place:item.part,choices:targets.map(ep=>earlier.indexOf(ep))}};
   }
   if(!follows)return {part:item.part,actor:item.actor,context,carry:[]};
   // A reply describing a new actor's act is an additional episode.
   if(/(?:а если|еще|тоже|в ответ).{0,18}(?:я|мы) .{0,24}(?:оскорб|угрож|назвал|обозвал)|(?:я|мы) .{0,16}(?:тоже|в ответ) .{0,16}(?:оскорб|угрож|назвал|обозвал)/iu.test(current))return {part:item.part,actor:self||narrator,context,carry:[]};
   if(conversation.length && item.kind && !venueReply && channelPlace.test(surface(item.part)) &&
      !/^(?:на самом деле|поправка|уточняю|исправлю|именно)/iu.test(item.part))return {part:item.part,actor:item.actor,context,carry:[]};
   const direct=earlier.filter(e=>e.actor===item.actor && item.actor!==generic && item.actor!==narrator);
   const topic=/осад|крепост|войн/iu.test(item.part) ? /^(?:4\.|5\.|9\.(?:9|10|11|14)$)/u : !item.kind && /в (?:личк|игре|чат)|телеграм|официальн/iu.test(item.part) ? /^2\./u : null;
   const relevant=topic ? earlier.filter(ep=>ep.sources.some(s=>topic.test(s.number))) : direct.length ? direct : earlier.length===1 ? earlier : [];
   if(relevant.length && topic)return relevant.map(ep=>({part:ep.action, actor:ep.actor,
     context:clean((ep.facts||ep.action)+' '+item.part), carry:ep.sources.slice(0,1).map(s=>s.number),correction:true}));
   if(!relevant.length)return {part:item.part,actor:item.actor,context,carry:[]};
   const prior=relevant[0];
   // Qualifiers such as consent or a zone describe the earlier transaction. An explicit new actor
   // ("именно Матвей написал") takes precedence when correcting who performed the act.
   const explicitActor=quotedAuthor(item.part)||identify(item.part,self,null);
   const replacement=/именно\s+[А-ЯЁ]|автор(?:ом)?\s+(?:был|оказал)|(?:это |на самом деле )?(?:не )?[А-ЯЁ][а-яё]+\s+(?:написал|забрал|взял|унизил)/u.test(item.part);
   return {part:item.part,actor:replacement&&explicitActor!==generic?explicitActor:prior.actor,
     context:clean((prior.facts||prior.action)+' '+context),venue:prior.venue,projectLinked:prior.projectLinked,carry:[...new Set(relevant.flatMap(e=>e.sources.slice(0,1).map(s=>s.number)))], correction:true};
 });
}
