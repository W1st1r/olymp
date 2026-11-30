// Quantities carry their unit, sentence, bounds and predicate. An observed count
// across participants cannot satisfy the rule for one player's actual actions.
const numbers=new Map();
for(const [n,forms] of [
  [1,'один одна одно одну одной одного одних единственный'],
  [2,'два обе две двух двое двоих дважды'],[3,'три трех трем трое троих трижды'],
  [4,'четыре четырех четверо четверых'],[5,'пять пяти пятеро пятерых'],
  [6,'шесть шести шестеро шестерых'],[7,'семь семи семеро семерых'],
  [8,'восемь восьми'],[9,'девять девяти'],[10,'десять десяти'],
  [20,'двадцать двадцати'],[30,'тридцать тридцати'],[40,'сорок сорока'],
  [50,'пятьдесят пятидесяти'],[60,'шестьдесят шестидесяти']])
  for(const form of forms.split(' '))numbers.set(form,n);
const units=[
  ['post',/^(?:сообщен|публикац|реакци|картин|стикер|изображен|объявлен|реплик|пост(?:а|у|ов|ы)?$|строч|письм|строк)/u],
  ['mention',/^(?:упоминан|пинг|отмет|тег)/u],
  ['insult',/^(?:унижени|оскорблени|обзывательств|обращени|выпад)/u],
  ['actor',/^(?:человек|люд|игрок|автор|отправител|участни|пользовател)/u],
  ['venue',/^(?:чат|площадк|канал|тем(?:ах|а|ы|е|у)$)/u],
  ['recipient',/^(?:адресат|получател)/u],
  ['times',/^раз(?:а|ов)?$/u],
  ['second',/^сек(?:унд[а-я]*)?$/u],['minute',/^мин(?:ут[а-я]*)?$/u],
  ['hour',/^час(?:а|ов)?$/u],['day',/^(?:суток|сутки|сутках|день|дня|дней)$/u]
];
const modifiers=/^(?:одн(?:их|ой|у)|(?:послед|последующ|полн|ровн|эти|мо[иея]|сво[ие]|чуж|лишн|тех|же$|регулярн|нов|отдельн|трех|разн|одинаков|ненужн|смыслов|точн|целенаправлен|враждебн|унизительн|личн|быстр|пуст|подряд|одиночн))/u;
const timeUnit={second:1,minute:60,hour:3600,day:86400};
const publicVenue=/(?:общ(?:ая|ую|ей|ем|ий)|публичн[а-я]*|глобальн[а-я]*|торгов[а-я]*|официальн[а-я]*|общедоступн[а-я]*) (?:игров[а-я]* )?(?:чат|тем|канал)|в глобал|в общак/u;
const repeating=/одн[а-я]{0,2} и т(?:о|у|от) ж|один и тот|ту же|одинаков|повтор|дубл[ьи]|копи[яй]/u;
const insult=/оскорб|об[оы]зва|обзыва|униж|униз|издев|травл|травить|преследован/u;
const sender=/^отправ|^присл|^присыл|^писа|^запости|^посла|^запули|^пинг|^тег|^остав|^публиков|^опубликов|^наброс/u;
const monitoring=/^(?:посчитал|насчитал|подсчитал|считал|считала|видел|увидел|наблюдал|перечислил|прочитал|фиксировал|проверил)[а-я]*$/u;
const recipients=/одн[а-я]* (?:и то[а-я]* же )?(?:[а-я]+ )?(?:игрок|человек|нович|участни|адресат)|(?:меня|мне|ему|ей|тебе) лично|лично (?:мне|ему|ей|тебе)|ко мне|в мой адрес|об[оы]зва[а-я]* меня|только меня|именно меня|каждый раз он обращался ко мне/u;
const refusal=/отстань|перестань|прекрати.{0,14}(?:писать|контакт|унижен)|оставить (?:меня |его |ее )?в покое|не пиши|не обращаться/u;
const registered=/(?<![а-я])(?:попросил|просил|попросила|сказал|просьб|потребовал|потребовала)[а-я]*/u;
const noAction=/(?:не |ни (?:разу|раза|одного|одной) (?:ничего )?не |никогда не |никому не )(?:отправ|посыла|написа|упомина|пингова|публиков|передав|тегал)|ни одн[а-я]* [а-я]+ от меня .{0,16}нет/u;
const senderDenied=/(?:не было|не существ|отсутств[а-я]*|без) (?:ни одного )?(?:мо[ияе][а-я]* )?(?:сообщени|публикаци|упоминани)|не (?:я |мы )?(?:писал|публиков|посыла|отправ|рассыл|упомина|пингова)|только набрал.{0,24}(?:стер|сохранил как черновик)/u;

function parts(text){
  const out=[];
  let sentence=0;
  for(const match of text.matchAll(/[а-яa-z0-9]+|[.?!;]/gu)){
    if(/[.?!;]/u.test(match[0])){sentence++;continue;}
    out.push({word:match[0],sentence,offset:match.index});
  }
  return out;
}
const getAmount=w=>numbers.get(w)??(/^\d{1,5}$/u.test(w)?Number(w):undefined);
const getUnit=w=>units.find(([,match])=>match.test(w))?.[0];
const eventKinds=new Set(['post','mention','insult','times']);
function extractMeasures(tokens,text){
  const counts=[],durations=[];
  for(let i=0;i<tokens.length;i++){
    const {word,sentence,offset}=tokens[i];
    const amount=getAmount(word);
    const time=getUnit(word);
    if(time in timeUnit){
      const lead=tokens.slice(Math.max(0,i-5),i).filter(t=>t.sentence===sentence).map(t=>t.word);
      const value=lead.length?getAmount(lead.at(-1)):undefined;
      const temporal=lead.some(w=>['за','в','течение','пределах','спустя','через','уложились','уложился'].includes(w));
      const compound=/(?:с лишним|и (?:еще )?(?:\d|[а-я]+ (?:час|минут|секунд)))/u.test(text.slice(offset+word.length,offset+word.length+22));
      const uncertain=lead.some(w=>['около','примерно','примерный','почти','более','дольше'].includes(w));
      if(temporal && !compound && !uncertain && (value!==undefined||['день','суток','сутки','час','минуту','секунду'].includes(word)))
        durations.push({start:i,sentence,seconds:(value??1)*timeUnit[time]});
    }
    if(amount===undefined)continue;
    let type=/(?:трижды|дважды)/u.test(word)?'times':undefined;
    let j=i+1;
    while(!type&&j<Math.min(i+7,tokens.length)&&tokens[j].sentence===sentence){
      const word=tokens[j].word;
      type=getUnit(word);
      if(type||!modifiers.test(word))break;
      j++;
    }
    if(!type||type in timeUnit)continue;
    const before=tokens.slice(Math.max(0,i-4),i).filter(t=>t.sentence===sentence).map(t=>t.word).join(' ');
    const bound=/не более|не больше|максимум|около|до|вроде|наверное/u.test(before)?'upper':/как минимум|не менее|не меньше|минимум/u.test(before)?'lower':'exact';
    counts.push({value:amount,type,bound,start:i,sentence,offset});
  }
  return {counts,durations};
}
const countCache=new WeakMap();
export function procedureSlots(frame){
  if(countCache.has(frame))return countCache.get(frame);
  const s=frame.text, tokens=parts(s);
  const {counts,durations}=extractMeasures(tokens,s);
  if(/за пол\s*минуты/u.test(s))durations.push({seconds:30});
  const observer=tokens.find(t=>monitoring.test(t.word));
  const privatePerspective=/(?:чуж[а-я]* |друг[а-я]* )(?:реакци|сообщен|упоминан|пинг|отправлен)|сам[аи]? (?:ни|не )|сам[аи]? личн|лишь (?:читал|смотрел)|от меня .{0,18}нет|считал[а-я]* чуж/u.test(s);
  const observerName=observer?frame.original.match(/(?:у (?:игрока|участника|игрока под ником)|(?:видел|заметил|знаю)[аи]?,? (?:что )?(?:игрок|участник))\s+([А-ЯЁA-Z][\p{L}\d_]{1,25})(?![\p{L}\d_])/u)?.[1]:null;
  const solelyObserving=Boolean(observer)&&privatePerspective&&(noAction.test(s)||/от меня .{0,14}нет|лишь (?:смотрел|читал)|только считал|никого не (?:пинг|упомина)|от каждого по одному/u.test(s));
  const partialCredit=/первое? .{0,20}от|первые .{0,28}от|чей .{0,16}неизвест|принадлеж[а-я]* (?:разн|одному).{0,35}(?:чей|неясн)|от кого каки[ех]|как поделились|от разных [а-я]+ по одному/u.test(s);
  const pluralSends=/писали|отправляли|разместили|отправили|разослали|выложили|по очереди/u.test(s);
  const manyPeople=pluralSends&&counts.some(v=>v.type==='actor'&&v.value>1)||/пятерых|вдвоем|втроем|от (?:двоих|нескольких)|от (?:совсем )?разных|разные (?:люди|людей|участники|игроки)|(?:люди|игроки) [а-я]+ раз/u.test(s);
  const individualDistribution=/от каждого (?:по )?одному|по одному от каждого/u.test(s);
  const oneSender=Boolean(observerName)||/одн[а-я]* (?:и то[а-я]* же )?(?:игрока|человека|автора) получил|все (?:[а-я]+ )?(?:от одного|отправил он)|от одного автора|тот же человек|только (?:он|она|я)|именно он/u.test(s);
  const windowSet=[...new Set(durations.map(t=>t.seconds))];
  const uniqueTime=windowSet.length===1?windowSet[0]:null;
  const events=counts.filter(ev=>eventKinds.has(ev.type));
  const lowerValues=[...new Set(events.filter(e=>e.bound!=='upper').map(e=>e.value))];
  const count=lowerValues.length===1?lowerValues[0]:null;
  const trueCount=lowerValues.length===1&&!events.some(e=>e.bound==='upper'&&e.value<count);
  const singleTarget=recipients.test(s)||/одному (?:и тому же )?(?:человеку|игроку|новичку)|одной девочке|все (?:отметки|упоминания|пинги) одному/u.test(s);
  const harass=insult.test(s);
  const stop=registered.test(s)&&refusal.test(s);
  const stopAfter=/после (?:последнего|этого|всех (?:этих|сообщений))|затем попросил/u.test(s)&&!/после (?:мо[еия]|ег[оа]|ее|явн)[а-я ]{0,22}просьбы/u.test(s);
  const oneAfterStop=stop&&!stopAfter&&(/после.{0,55}(?:просьб|того как.{0,20}попросил)|(?:попросил|просил).{0,100}(?:ещ[её]|последующ|потом|снова)/u.test(s));
  const venue=publicVenue.test(s);
  const kinds=new Set(events.map(e=>e.type));
  const messaging=kinds.size>0&&venue||venue&&tokens.some(t=>sender.test(t.word))||solelyObserving||/флуд|спам/u.test(s);
  const officialNotice=venue&&/организатор|организатора/u.test(s)&&/согласованн[а-я]+ объявлен|(?:разрешил|согласовал)[а-я]*[^.]{0,65}объявлен|объявлен[а-я]*[^.]{0,45}(?:разрешени|согласован)/u.test(s);
  const solelyCritical=harass&&/критик|разбирал|недост[а-я]* работы|ошибк[а-я]* решени/u.test(s)&&/без (?:личн|унижен|переход)|не (?:оскорб|унижа|писал личн)/u.test(s);
  const harassment=harass&&(kinds.has('insult')||count!==null&&singleTarget||/травл|преследова/u.test(s)||stop);
  const info={counts,count,trueCount,uniqueTime,messaging,venue,kinds,harassment,singleTarget,stopAfter,oneAfterStop,solelyCritical,officialNotice,
    observerName,solelyObserving,pooled:!oneSender&&(partialCredit||manyPeople),individualDistribution,harass,
    repeated:repeating.test(s),deniedPublication:noAction.test(s)||senderDenied.test(s),draftOnly:/только набрал|стер.{0,12}черновик|черновик/u.test(s)};
  countCache.set(frame,info);
  return info;
}

const departmentActions={
 '7.1':{action:/подмен|измен[ия]|замен[ия]|перепис|выда[лв]|назнач[аи]/u,object:/срок|наказан|таблиц|приговор/u},
 '7.2':{action:/получ|взя[лт]|переда|доб|присво|использ|примен/u,object:/служебн[а-я]* (?:режим|предмет|деньги|полет|телепорт|неуязвим|преимущ|инструмент)|креатив|неуязвим/u},
 '7.3':{action:/переда|опубликов|разосла|отдал|слил/u,object:/рабоч[а-я]* ключ|закрыт[а-я]* (?:материал|фрагмент|дел)|служебн[а-я]* секрет/u},
 '7.4':{action:/требов|просил|попросил|вымог|получ/u,object:/деньг|платеж|оплат|монет|кошелек|перевод|донат|взятк/u},
 '7.5':{action:/выда|назнач|повы|сня[лт]/u,object:/рол[ьи]|персонал|служебн[а-я]* (?:разреш|прав)|должност|кадров/u}
};
const noPerform=/(?<![а-я])не\s+(?:я\s+)?([а-я]+)/gu;
export function administrativeSlots(frame,number){
  const d=departmentActions[number];
  if(!d||!d.object.test(frame.text))return null;
  const s=frame.text;
  const denied=[...s.matchAll(noPerform)].some(m=>m[1].search(d.action)===0);
  // "Я спросил, требовал ли кто-нибудь" describes a review, not a demand.
  const indirect=/спросил[а-я]*|запросил[а-я]*|проверял|разбирал|проверил/u.test(s)&&/ли (?:кто|он|друг|игрок|сотрудник)|(?:только|лишь) (?:прочитал|проверил|сверил)|лишь (?:прочитал|проверил|сверил)|лишь спросил/u.test(s);
  const changed=/но (?:сам[аи]? |потом |затем )?(?:я |он[аи]? )?(?:выдал|потребовал|применил|передал|добыл|изменил|подменил|снял|взял|получил)/u.test(s);
  const suspected=/(?:не (?:знаю|ясно|понятно)|неясно|нет сведений|неизвестн)[^.?!]{0,70}(?:основан|делегирован|лимит|полномоч|обязательн|требова)|(?:причин|основан|почему|полномочи)[а-я]* .{0,12}не зна[юе]|доказывает ли это/u.test(s);
  return {denied:denied&&!changed,indirect:indirect&&!changed,suspected};
}
