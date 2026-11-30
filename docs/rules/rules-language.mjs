import {speechRoles} from './rules-utterance.mjs?v=4821ff98b1e8';
import {worldTopics} from './world-frames.mjs?v=4821ff98b1e8';
import {clauseRoles} from './clause-roles.mjs?v=4821ff98b1e8';
import {procedureTopics} from './procedure-frames.mjs?v=4821ff98b1e8';
// The surface text remains available for attribution and display. This normal form
// is used only for analysis: usernames, quotations and evidence are never rewritten.
const letters = {a:'а',b:'в',c:'с',e:'е',h:'н',k:'к',m:'м',o:'о',p:'р',t:'т',x:'х',y:'у',0:'о',3:'з',4:'ч','@':'а'};
const spelling = new Map(Object.entries({
  'оскарбил':'оскорбил','оскорбляэт':'оскорбляет','абазвал':'обозвал','обазвал':'обозвал',
  'абасрал':'обосрал','абосрал':'обосрал','дебилл':'дебил','дебелом':'дебилом',
  'родоков':'родаков','личьку':'личку','личьке':'личке','воопще':'вообще','ваще':'вообще',
  'шмот':'вещи','шмотки':'вещи','шмотьё':'вещи','стащил':'украл','стибрил':'украл',
  'килльнул':'убил','кильнул':'убил','киллнул':'убил','завалил':'убил','зареспился':'возродился',
  'маманьку':'мамку','оск':'оскорбление','ирл':'в реальной жизни','irl':'в реальной жизни',
  'тг':'телеграм','лс':'личке','лутанул':'забрал добычу','заскамил':'обманул в сделке'
}));
const obscured = [
  [/шл[\W_*]{1,3}х/gu,'шлюх'],[/у[\W_*]{1,3}бк/gu,'уебк'],[/д[\W_*]{1,3}бил/gu,'дебил'],
  [/ид[\W_*]{1,3}от/gu,'идиот'],[/м[\W_*]{1,3}дак/gu,'мудак']
];
// Bound fuzzy recovery to known long stems and a single local edit. Unknown words
// keep their spelling, so a similar surname alone cannot establish a speech act.
const grammar = [
 ['оскорб', ['ил','или','ила','ляет','ляют','ляли','лял','ляла','ление']],
 ['обозва',['л','ли','ла','ли','ть']],['обзыва',['л','ли','ла','ет','ют']],
 ['унижа',['ли','ет','ют','л','ла']],['обосра',['л','ли','ла']],
 ['дебил',['ом','а','ы']],['идиот',['ом','ы','а']],['родител',['ей','ям','и']]
];
const forms=grammar.flatMap(([root,endings])=>endings.map(s=>root+s));
const formsSet=new Set(forms);
function mistyped(a,b) {
 if(Math.abs(a.length-b.length)>1 || a[0]!==b[0] || a.at(-1)!==b.at(-1))return false;
 let i=0;
 while(i<a.length && a[i]===b[i])i++;
 if(a.length===b.length)return a.slice(i+1)===b.slice(i+1) ||
    a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2);
 return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}
const canonicalWord = word => {
  let w=word;
  if (/[а-я]/u.test(w)) {
    w=w.replace(/[abcehkmoptxy034@]/gu, c=>letters[c]).replace(/([а-я])\1{2,}/gu,'$1');
    if (spelling.has(w))return spelling.get(w);
    if(w.length>=6 && !formsSet.has(w)) {
      const similar=forms.filter(form=>mistyped(w,form));
      if(similar.length===1)return similar[0];
    }
  }
  return spelling.get(w)||w;
};
export function surface(text) {
  let result=String(text).normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[\u200b-\u200d\ufeff]/gu,'')
    .replace(/[\p{L}\d@]+/gu,canonicalWord);
  for(const [pattern,replacement] of obscured)result=result.replace(pattern,replacement);
  return result;
}
const person=/(?<![а-я])(?:меня|мне|тебя|тебе|него|нему|ее|ей|вас|нас|его|я|ты|вы|он[аи]?|игрок[ау]?|человек[ау]?|соперник[ау]?|друга|подругу)(?![а-я])/u;
const addressed=/(?<![а-я])(?:меня|мне|тебя|тебе|тому|нему|ее|ей|вас|нас|его|ему|ты|адресно|лично|игрока|игроку|соперника|друга)(?![а-я])|в (?:мой|его|ее|наш) адрес/u;
const relative=/(?<![а-я])(?:мать|матер(?:ь|и|ью)|мам(?:[ауыеой]|к[ауеиой]*|очк[ауеиой]*|аш[ауеиой]*|ул[яюеи])*|от(?:ец|ца|цу|цом)|пап(?:[аеуыой]|к[ауеиой]*)|бат[яюеи]|родак[а-я]*|родител[а-я]*|родн(?:ю|я|ых|ого)|семь[яюеи]|семейн[а-я]*|близк(?:их|ого)|брат(?:[ауе]|ом|иш[акуыие]+)?|сестр[уыаеой]+|сестрен[а-я]*)(?![а-я])/u;
const slur=/(?<![а-я])(?:шлюх|дебил|д[еэ]бил|идиот|туп(?:ая|ой|иц|ая|оголов)|дура(?:к|ч|ц)|дур[ауы]|мраз|у[еe]б(?:ок|к|ищ|ан)|урод|мудак|мудил|долбо[её]б|ублюд|ничтожест|придур|подон|кретин|безмозгл|имбецил|даун|твар[ьюи]|тупорыл|идиотин|никчем|чмош|чмо|бляд(?:ь|ин)|проститутк)[а-я]*/u;
const tell=/(?<![а-я])(?:назва|называ|об[оы]зва|обзыва|сказа|написа|называе|говори|вырази|обрати|кинул|обруг|адресова|присла|отозва|обратил|охарактериз|высме|отправ|облож|обозва|пишет|считает|крикн|сказан|обзыв|орать|оборал)/u;
const attack=/(?<![а-я])(?:оскорб(?:ил|ля|ител)|об[оы]зва|обзыва|униз(?:ил|ить|ительн)|унижа|обосра|обсира|чмыр|обруг|нахам|обхам|оплев|поносил|гноби|высме|обсират|обложил матом)|полива[а-я]*\s+(?:[а-я]+\s+){0,4}грязью|прош[её]лся по|смешал[аи]? .{0,28}с грязью|(?:наговор|наплел|написа)[а-я]* .{0,24}(?:мерзост|гадост|гадк|гнусност)|обидн[а-я]* (?:кличк|прозвищ)/u;
const denial=/(?<![а-я])не\s+(?:(?:я|сам|лично|вообще)\s+)?(?:оскорб|об[оы]зва|обзыва|называ|назва|унижа|униз|обосра|обсира|писал|говорил)|не было.{0,14}(?:оскорб|унижен)/u;
const report=/(?:цитир|цитат|процитир|пересказ|пересыл|переслал|приложил|привожу (?:слова|фразу|скрин))[^.!?]{0,65}(?:жалоб|обращен|модерац)|(?:жалоб|обращен)[^.!?]{0,48}(?:цитат|цитир|привожу|пересказ)/u;
const indirect=/якобы|подозрева|кажется|со слов|я не (?:знаю|видел)|говорят,? что|показалось|возможно|если бы/u;
const vulgar=/(?<![а-я])(?:матом|матер(?:ил|н|ится)|выруг|ругнул|ругал|ругат|чертых|выматер|матюк|матерши|брань|крепк[а-я]* слов|блин|хренов|бля(?:дь)?)(?![a-z])/u;
const complaint=/критик|обсуд|не соглас|возраз|счита[а-я]+ (?:этот |его )?(?:мут|бан|решение)|(?:неправил|несправедлив|глуп)[а-я]* решени|решени[а-я]* .{0,10}(?:плох|глуп|ошибочн)|разбира[а-я]* (?:только )?(?:его |ее |их )?(?:решение|работу)|(?:маршрут|проект|карт[ауы]|решени[ея]) (?:слишком |очень )?(?:плох|неудоб|запутан|несправедлив)/u;
const joke=/пошут|шут(?:к|и|я)|по приколу|подкол|подшуч|стеб|рофл/u;
const mutual=/взаимн|обоюдн|(?:оба|обе|все|мы с другом)[^.!?]{0,40}(?:не против|разрешил|согласи|согласн|шутили|смеялись|договорил)|по согласию/u;
const venue=/(?:в|на) (?:[а-я]+ ){0,2}(?:игровом|общем|клановом|локальном|официальном|глобальном) (?:чате|канале)|в чате\s+olymp|в игре|на сервере|в майнкрафте|\/msg|официальн[а-я]* (?:групп|площадк|телеграм|telegram|тем[аеу])|чат[ае]? olymp|личк[аеу] (?:на сервере|в игре|olymp)/u;
const outside=/вне проекта|(?:не связ|без связи).{0,20}(?:olymp|проект|сервер)|в школе|на улице/u;
const staff=/(?<![а-я])(?:админ|модер|сотрудник|куратор|стафф|staff|support)[\p{L}.]*/u;
const goods=/вещ|шмот|лут|брон|слит|предмет|ресурс|алмаз|кирк|сундук|склад|имуще|постройк|контейнер/u;
const take=/забра|подобр|отобра|утащ|взя[лт]|обнес|прикарман|стянул|спер|укра|вынес|присвои|унес|увел|уволок|отжал/u;
// Jurisdiction can be asserted in either word order ("не связано с проектом",
// "к проекту отношения нет"). Uncertainty never establishes either outcome.
export function projectConnection(text) {
  if(/не (?:знаю|помню|уверен)|неясно|неизвестно|не могу (?:сказать|установить)|(?:связан|относи)[а-я]* ли/u.test(text))return undefined;
  const project=/(?:olymp|олимп|проект[а-я]*|(?:наш|ваш|эт)[а-я]* сервер[а-я]*)/u;
  const negative=/не (?:был[аио]? )?(?:относи|связан|каса|имел[аио]? отношен)|(?:никако[йг][а-я]*|без) (?:отношени|связи)|(?:отношени[яй]|связи) (?:у [а-я]+ )?не(?:т| было)|нет связи/u;
  const positive=/относи[а-я]*|связан[а-я]*|касал[а-я]*|касается|имел[аио]? отношение|есть связь/u;
  for(const phrase of text.split(/[.!?;]/u).reverse()){
    if(!project.test(phrase))continue;
    if(/(?:друг|сторонн|чуж)[а-я]* проект/u.test(phrase) && !/олимп|olymp/u.test(phrase))continue;
    if(negative.test(phrase))return false;
    if(positive.test(phrase))return true;
  }
  return undefined;
}

export function readFrame(part,context=part,venueReply,projectLinked) {
  const text=surface(part), backdrop=part===context?text:surface(context);
  const scopeText=venueReply
    ? surface(venueReply).replace(/^.*?(?<![а-я])не (?:в|на) [^.!?]{1,120}?[, ]+а (?=(?:в|на|через|вне) )/u,'')
    : backdrop;
  const tokens=text.match(/[\p{L}\d]+/gu)||[];
  const family=relative.test(text);
  const recipient=addressed.test(text);
  const namedTarget=/(?:назвал|обозвал|оскорбил|унизил|написал|ответил|сказал)[аи]?\s+[А-ЯЁA-Z][\p{L}\d_]+/u.test(part);
  const targetsPerson=recipient||namedTarget||family||tell.test(text)&&/(?:что |мол,? |[:«"]\s*)(?:я|он[аи]?|ты|вы)(?![а-я])/u.test(text);
  const word=slur.test(text);
  const statement=tell.test(text) || /(?:ты|мам[а-я]*|родители|отец)\s+(?:просто |тупо )?/u.test(text) && word;
  const humiliation=attack.test(text);
  // A listener can be the recipient of a message about a tool or a map.
  const thing=/(?:что|мол|это)\s+(?:его |моя |эта |этот )?(?:карта|погода|кирка|матч|решение|интерфейс|ситуация|идея)\s+(?:просто )?(?:туп|глуп|мерз|дурац)/u;
  const selfDirected=/сам[ау]? себя|самому себе|сама себе/u.test(text) && !family;
  const aboutObject=thing.test(text) || /не (?:его|ее|вас|тебя|человека).{0,28}(?:назвал|обозвал).{0,16}(?:а|это) (?:[а-я]+ )?(?:кирк|инструмент|меч|здан|карт)/u.test(text);
  const isSpeech=!selfDirected && !aboutObject && targetsPerson && (humiliation || word && statement);
  const quoting=report.test(text)||/(?:модер|админ)[а-я]*.{0,15}перес[ыла][а-я]* чуж[а-я]* .{0,15}сообщени|чуж[а-я]* (?:реплик|слов|сообщен).{0,30}для (?:жалоб|админ)/u.test(text), denied=denial.test(text);
  const rough=vulgar.test(text), teasing=joke.test(text);
  const unaddressed=/без (?:личного )?адресата|не (?:про|на) (?:игрок|людей)|никого не|ни ?к кому|ни к [а-я]+.{0,30}не обращ|никому (?:ничего |.{0,12}не адрес)|в пустоту|про себя|сам с собой/u.test(text);
  const criticism=complaint.test(text);
  const transfer=/(?:подар(?:ил|ен)|дар(?:ит|ят|ю)|поделил[а-я]*|раздал[аи]?|отда(?:л[аи]?|ю)|дал[аи]?|передал[аи]?)(?![а-я])/u.test(text) &&
    /вещ|друг|меч|кирк|ресурс|брон|предмет|слит|алмаз|желез|шмот|лут/u.test(text);
  const free=/(?:без (?:всяких |встречных )?условий|безвозмезд|безуслов|даром|бесплатн|ничего взамен не|ничего не.{0,20}взамен|денег не (?:взял|просил)|за так|подар[а-я]* (?:просто так|от души))/u.test(text);
  const gift=transfer && free && !/чуж|украд|украл|вымог|обязательн|откат|ставк|пари|розыгрыш|условие.{0,16}перев|требова|заплатил|вернул деньги|если .{0,25}(?:заплат|отда)|(?:но|а потом) .{0,20}(?:потребова|выставил|запросил)|не (?:подар|подел|отдал|передал)/u.test(text);
  const theft=take.test(text) && goods.test(text) && !gift;
  const threats=/угрожа|угрози|угроз[ауы]|пригроз|зашантаж|шантаж|(?:обеща|грозил|сказал|написал)[а-я]* .{0,36}(?:изобь|избить|убить|заруб|расправ|побью|покалеч)|(?:изобью|побью|изобьем) .{0,16}(?:тебя|вас)/u.test(text);
  const fight=/(?<![а-я])(?:убил|удари|атакова|напал|забил|победи|зареза|драл|подрал)/u.test(text);
  const suspicion=indirect.test(text);
  const codes=[];
  function topic(condition,number){if(condition)codes.push(number);}
  topic(isSpeech||quoting || denied || rough || selfDirected || aboutObject || teasing || criticism,'2.1');
  topic(threats&&!/без (?:реальных )?угроз/u.test(text),'2.5');
  topic(theft,'4.1');
  topic(gift,'4.6');
  topic(staff.test(text)&&theft,'7.2');
  topic(fight&&/баз|территор|мирн|зон|около дома|у дома/u.test(text),'5.4');
  topic(/(?:флуд|флудит|флудил|заспам|флудят|спамит|спамил)|(?:одно и то же|одинаков|копи[ию]).{0,45}(?:чат|сообщ)|(?:сообщ|чат).{0,45}(?:одно и то же|одинаков)/u.test(text),'2.2');
  topic(/травл|травят|бойкот|после (?:блока|блокировки).{0,35}(?:твинк|другого аккаунта)|преследу/u.test(text),'2.4');
  topic(/читер|килаур|киллаур|читами|читовал|читак|автоатак/u.test(text),'3.1');
  topic(/продублир|дюп|скопировал.{0,22}(?:монет|вещ)|(?:размнож|удво)[а-я]* .{0,24}(?:ресурс|вещ|баланс|деньг|стак)/u.test(text),'3.4');
  topic(/скам|обманул в сделке|кинули? (?:с |на )|заплатил.{0,32}(?:пропал|исчез|ничего|не отдал)/u.test(text),'4.5');
  topic(/апелляц|обжалова|куда пожаловаться/u.test(text),'8.1');
  topic(/(?<![а-я])осад|осажден|\/clan breach/u.test(text),'9.14');
  const frame={original:part,gift,text,backdrop,scopeText,tokens,codes,isSpeech,word,statement,humiliation,recipient:targetsPerson,person:person.test(text),
    family,quoting,denied,rough,selfDirected,aboutObject,teasing,mutual:mutual.test(text),unaddressed,criticism,
    scoped:venue.test(scopeText),outside:outside.test(scopeText),privateChat:/личк|личн[а-я]* (?:сообщени|переписк)|директ/u.test(scopeText),
    suspicion,threats,theft,fight,staff:staff.test(text)};
  frame.speech=speechRoles(frame);
  frame.family=frame.speech.family;
  frame.isSpeech=(frame.isSpeech||frame.speech.derogatory||frame.speech.hostileKin) && !frame.speech.objectOpinion;
  frame.scoped ||= frame.speech.inScope;
  if(venueReply){
    frame.projectLinked=projectLinked ?? projectConnection(scopeText);
    frame.otherVenue=/неофициальн|(?:чуж[а-я]*|друг[а-я]*|сторонн[а-я]*) (?:сервер|площадк|групп|чат)|в школе|на улице/u.test(scopeText);
    if(frame.otherVenue || /не (?:знаю|помню|уверен)|не (?:в|на) (?:[а-я]+ ){0,2}(?:чате|сервере|площадке)/u.test(scopeText))frame.scoped=false;
    if(frame.projectLinked===true)frame.scoped=true;
  }
  frame.quoting ||= frame.speech.reportedOnly || frame.speech.quotedAct;
  if(frame.speech.objectOpinion || frame.speech.neutralKin || frame.speech.kinRemark || frame.isSpeech || frame.quoting || frame.speech.mutualBanters || frame.speech.discussingNorm)codes.push('2.1');
  frame.procedure=[...new Set([...procedureTopics(frame),...clauseRoles(frame).keys()])];
  frame.world=worldTopics(frame);
  frame.codes=[...new Set([...codes,...frame.procedure,...frame.world])];
  return frame;
}
