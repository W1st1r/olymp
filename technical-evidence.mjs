// Interpret the reported action before deciding what is still unknown. Descriptions
// outside the current actor's episode never establish technical use or intent.
const clause = /[^.!?;]+/gu;
const uncertainty = /(?:не (?:знаю|уверен|видел[аи]?|могу (?:сказать|определить))|неясно|неизвестно|якобы|кажется|наверно|возможно|может быть|подозрева|предполага|по слухам|показалось|был[аио]? ли|лишь (?:догадка|предположение))/u;
const hypothetical = /(?:^|[^а-я])(?:если (?:бы |я |он[аи]? |включ|запуст|использ|переда|разда|продать)|допустим|представим|в теории|что будет,? если|можно ли|собираюсь|планирую)/u;
const reportOnly = /(?:только |просто )?(?:пересказываю|цитирую|пересылаю чуж|так сказал|по словам|говорят,? что|обвиня[ею]т|написал[аи]?,? (?:будто|якобы))/u;
const tool = /(?:(?<![а-я])бот(?:ом|а|у|ы|ов)?(?![а-я])|авто[- ]?кликер|макрос|кликер|скрипт|внешн[а-я]* (?:автомати[кзч]|бот|приложени|программ|устройств|средств)|сторонн[а-я]* (?:автомати[кзч]|мод|приложени|программ|клиент|средств)|автоатак|автонавед|аимбот|киллаур|killaura|aimbot|autoclicker)/u;
const toolVerb = /(?:включ[аи]|запус(?:тил|кал)|использ(?:овал|ует|ую)|примен(?:ил|ял|яю|яет)|активирова|пользовал|подключил|поставил|установил)/u;
const manual = /(?:вручную|ручн[а-я]* (?:нажат|управлен|клик)|(?:сам[аи]?|пальц[а-я]*|рук[а-я]*) (?:я |он[аи]? )?(?:тапа|нажима|нажал|жм|жмет|зажима|удержива|клика|прицелива|навод)|(?:нажима|удержива|зажима|тапа|клика)[а-я]*.{0,26}(?:пальц|вручную|штатн|обычн[а-я]* кнопк)|(?:штатн|стандартн|сенсорн)[а-я]* (?:кнопк|управлен)|одн[а-я]* нажатие.{0,20}одн[а-я]* действи)/u;
const battle = /(?:удар|атак|целил|прицел|навод|дальность|движени|скорост|полет|обход физики|флайхак|flyhack)/u;
const sequence = /(?:клика|нажима|жмет|нажат|кнопк|тап|копа|добы|действи|фарм|рыбачи|ловил|торгов|торгова|награ|перемещ|серия ударов)/u;
const performance = /(?:сам[а-я]* (?:выбира|навод|ата[кч]|бьет|копа|добыва|нажима|клика|фарм|двига|управля)|вместо (?:меня|него|нее|игрока)|за (?:меня|него|нее|игрока)|повторя[а-я]* (?:клик|действ|нажат|удар)|пока [^.!?;]{0,30}(?:спал|отош|ушел)|без (?:участия|участи[яе] игрока|управления игрок|меня)|наводи[а-я]* (?:прицел|на (?:цель|игрок|противник)))/u;
const action = /(?:прода[лв]|сбы[лт]|сбыва|подарил|разда[лв]|переда[лв]|отда[лв]|отправил|применил|использова|распла[тч]|потратил|обменял|пустил в (?:оборот|ход)|закупи|повторил|снова (?:созда|сдела|получи)|размножил|задюп(?:ал|ил)|надюп(?:ал|ил)|продублировал|выставил (?:их |ее |его |копи[а-я]* )?на (?:продажу|аукцион))/u;
const copy = /(?:дюп|дубл(?:ь|и|я|ей|ем)(?![а-я])|дубликат|(?:^|[^а-я])копи[ийюяеях]|скопированн|(?:удво|раздво|задво|продублир)[а-я]*|по (?:два|две) (?:раза|штук)|двойн[а-я]* (?:начислен|выдач)|втор[а-я]* (?:экземпляр|начислен|комплект)|лишн[а-я]* (?:предмет|монет|вещ|стак|деньг))/u;
const knows = /(?<![а-я])(?:знал[аи]?|зная|знает|понимал[аи]?|понимая|осознал[аи]?|осознавая|понял[аи]?|узнал[аи]?|увидел[аи]?|заметил[аи]?|обнаружил[аи]?|убедил[а-я]*|предупредили|был[аи]? предупрежден[а-я]*)(?![а-я])/u;
const deliberate = /(?:сознательно|намеренно|нарочно|специально|целенаправленно|заведомо)/u;
const stopped = /(?:остановил[а-я]*|прекратил[а-я]*|изолирова[а-я]*|отложил[а-я]* (?:отдельно|в сторон)|больше (?:их |с ними )?(?:ничего )?не (?:делал|трогал|повторял|использовал)|не стал[аи]? (?:ничего |его |их )?(?:тратить|повторять|использовать))/u;
const told = /(?:сообщи[лв]|написа[лв]|уведомил|зарепортил|отправил [а-я ]{0,16}(?:репорт|отчет|обращение)|открыл [а-я ]{0,18}(?:обращение|тикет))/u;
const staff = /(?:админ|модер|команд[еуы]|сотрудник|техподдерж|поддержк)/u;
const privateReport = /(?:закрыт[а-я]* (?:канал|заявк|обращени|тикет)|лич(?:к[ауе]|ны[а-я]* сообщени)|приватн[а-я]* (?:сообщени|канал)|конфиденциальн|непубличн)/u;

function parts(text) {
 const items=[];
 for(const sentence of text.matchAll(clause)){
  for(const part of sentence[0].matchAll(/(?:(?!(?:,?\s+(?:но|зато|однако|а потом|после чего)\s+)).)+/gu)){
   const words=part[0].trim(); if(words)items.push({text:words,start:sentence.index+part.index,
    asking:text[sentence.index+sentence[0].length]==='?' && !/(?:это (?:уже )?(?:нарушение|запрещено|разрешено)|что (?:за это|теперь)|за это (?:будет|накажут)|какой (?:за это |будет )?(?:срок|пункт))/u.test(sentence[0])});
  }
 }
 return items;
}
function mentions(items,pattern,{noun=false}={}){
 const out=[];
 for(const item of items) for(const m of item.text.matchAll(new RegExp(pattern.source,'gu'))){
  const before=item.text.slice(0,m.index), after=item.text.slice(m.index+m[0].length);
  const context=before.split(/[,;:]|\s+(?:но|зато|а затем)\s+/u).at(-1);
  const denied=/(?:^|\s)(?:не (?:стал[аи]? |пытал[а-я]* |собирал[а-я]* |смог[аи]? |успел[аи]? )?|никогда не |ни разу не )$/u.test(context) ||
   pattern===action && /(?:^|\s)не [а-я-]+(?:\s+(?:их|его|ее))?\s+(?:или|либо|ни)\s+$/u.test(context) ||
   noun && (/(?:^|\s)(?:без|никак[а-я]*|нет|ни)(?:\s+[а-я-]+){0,3}\s+$/u.test(context) ||
   /не (?:использ[а-я]*|включ[а-я]*|примен[а-я]*|был[а-я]*|запуска[а-я]*|устанавлива[а-я]*)(?:\s+[а-я-]+){0,3}\s+$/u.test(context) ||
   /^[а-я-]*\s+(?:у (?:меня|него|нее) )?(?:никогда |вообще )?(?:нет|не (?:было|включ[а-я]*|использ[а-я]*|работал|примен[а-я]*|запуска[а-я]*))/u.test(after));
  const speculative=item.asking || uncertainty.test(item.text) || reportOnly.test(item.text);
  out.push({index:item.start+m.index,item,denied,speculative,yes:!denied&&!speculative});
 }
 return out;
}
const allowed=why=>({status:'allowed',why,sanctions:false});
const established=why=>({status:'violation',why,sanctions:true});
const conditional=why=>({status:'possible',why,sanctions:false});
const unclear=(why,question)=>({status:'insufficient',why,related:['1.18'],sanctions:false,...(question?{question,missing:[question]}:{})});

function inputSource(number,text,items,assessment) {
 const tools=mentions(items,tool,{noun:true});
 const ordinaryHold=/(?:держ[ау]|держал|удержива[а-я]*|зажима[а-я]*) (?:[а-я]+ ){0,2}(?:кнопк|клавиш)|(?:кнопк[ау]|клавиш[ау]) (?:держ[ау]|держал|удержива)/u;
 const explicitManual=mentions(items,manual).some(m=>m.yes) || mentions(items,/(?<![а-я])вручную(?![а-я])/u).some(m=>m.yes) || mentions(items,ordinaryHold).some(m=>m.yes) &&
    (/штатн|сенсор|обычн[а-я]* клиент|пальцем|вручную/u.test(text) || tools.length&&tools.every(t=>t.denied));
 if(!tools.length && !explicitManual)return null;
 const topical=(number==='3.1'?battle:sequence).test(text);
 if(!topical&&!assessment)return null;
 // A declared device or an installed program does not establish that it
 // performed an action. Require an affirmative action in the same proposition.
 const automated=tools.some(t=>t.yes && (number==='3.1'?battle:sequence).test(t.item.text) &&
    (mentions([t.item],performance).some(a=>a.yes) ||
     mentions([t.item],toolVerb).some(a=>a.yes)&& /(?:для |чтобы |сам[аи]? (?:бьет|атак|копа|выбира)|повторя[еюл]|автоматическ[а-я]* (?:атак|прицел|нажат|добыч)|сери[юя] (?:удар|клик|нажат))/u.test(t.item.text)));
 if(hypothetical.test(text) && tools.length && (topical||assessment))
  return conditional(number==='3.1'?'Если сторонняя функция действительно меняет атаку, прицел или движение, применим пункт 3.1. Описанное условие не устанавливает фактическое использование.':'Если внешнее средство выполняет игровые действия вместо человека, применим пункт 3.3. Штатное управление разрешено. Сам вопрос не устанавливает, кто пользовался программой.');
 if(automated && !/не (?:только|без)|не исключ/u.test(text))
  return established(number==='3.1'?'По рассказу сторонняя функция сама управляет боевым действием или меняет движение игрока. Это соответствует описанию в пункте 3.1.':'По рассказу игровую последовательность выполняло внешнее средство за участника. Это подпадает под пункт 3.3.');
 if(!automated && tools.length && (tools.some(t=>t.speculative)||uncertainty.test(text)) && !explicitManual)
  return unclear('Упоминание возможной автоматизации не устанавливает, чем управлял игрок. Одного впечатления или флага недостаточно. Для проверки нужны подтверждающие события, например запись последовательности действий.','Видели работу внешней программы или только результат действий персонажа?');
 const deniedFunction=/(?:кликер|макрос|скрипт|программа)[а-я]*[^.!?;,]{0,18}не (?:работа|нажима|управля|выполня|повторя|действова)|(?:никак[а-я]* |ни одного )?(?:автоматическ[а-я]*|программн[а-я]*) (?:нажат|действ|удар)[а-я]* (?:не было|нет)|(?:ничего |никто )?за (?:меня|него|нее) не (?:клика|нажима|копа|фарм|бил|игра)/u.test(text);
 if(explicitManual && (!tools.length || deniedFunction || tools.every(t=>t.denied) || /(?:ни разу |вообще |его |ее |их )не (?:включа[лв]|запуска[лв]|использова[лв])/u.test(text)))
  return allowed('По описанию игрок управлял действиями вручную штатными средствами. Удержание обычной кнопки и ручные нажатия входят в разрешённое управление.');
 if(tools.length && !automated && (tools.every(t=>t.denied||t.speculative)||deniedFunction) && assessment?.status==='violation')
  return unclear('В рассказе использование внешнего средства отрицается или остаётся предположением. Оснований считать его работу установленной нет.');
 return null;
}

function partyAt(text,index) {
 let last='unspecified';
 for(const match of text.slice(0,index).matchAll(/(?<![а-я])(?:я|мы|он|она|они|другой игрок|друг|товарищ|игрок|покупатель|продавец|получатель|напарник)(?![а-я])/gu)){
  const p=match[0];
  if(/^(он|она|они)$/u.test(p)){ if(last==='unspecified'||last==='я'||last==='мы')last='other'; }
  else last=p;
 }
 return last;
}
function duplicateFacts(text,items,assessment) {
 if(!copy.test(text)||/(?:копи[а-я]*|скопиров[а-я]*) (?:фраз|текст|переписк|жалоб|сообщени|скриншот)/u.test(text) &&
      !/дюп|удво|дубликат.{0,22}(?:предмет|монет|ресурс)/u.test(text))return null;
 if(/по (?:явному |прямому )?(?:поручению|заданию) (?:админ|команд)|под контролем (?:админ|команд)/u.test(text))return null;
 if(hypothetical.test(text))return conditional('По пункту 3.4 важны осознанное создание, использование либо передача копии из-за ошибки. Предложенный сценарий можно оценить условно.');
 if(reportOnly.test(text))return unclear('В сообщении переданы чужие слова о копиях. Они сами по себе не устанавливают знание их происхождения и действия конкретного участника.');
 const knowledge=mentions(items,knows);
 const uses=mentions(items,action).filter(a=>a.yes && !/для (?:проверки|изоляции|возврата)|(?:команде|администратору|модератору) на проверку|репорт|отчет|обращение/u.test(a.item.text.slice(a.index-a.item.start,a.index-a.item.start+65)));
 const positiveKnowledge=knowledge.filter(k=>k.yes && (copy.test(k.item.text) ||
   /(?:об этом|откуда|происхожден|результат|о (?:сбое|баге|ошибке))/u.test(k.item.text)));
 const sameParty=(a,k)=>partyAt(text,a.index)===partyAt(text,k.index);
 const priorToUse=(a,k)=>sameParty(a,k) && (k.index<a.index ||
    k.item===a.item && (/(?:зная|понимая|осознавая)/u.test(text.slice(k.index,k.index+9)) || /уже\s*$/u.test(text.slice(Math.max(0,k.index-8),k.index))));
 const spent=uses.some(a=>positiveKnowledge.some(k=>priorToUse(a,k)) ||
    mentions([a.item],deliberate).some(k=>k.yes && sameParty(a,k))&&copy.test(a.item.text));
 const bugOrigin=/ошибк|баг|сбо[йяею]|дюп|глюк|задво|продублирова[а-я]* (?:сами|сами собой)|система.{0,20}(?:двойно|дважды)|зачисл[а-я]* (?:дважды|два раза)/u.test(text);
 if(spent&&!bugOrigin) return conditional('Участник осознанно использовал или передал копию. Пункт 3.4 применим, если она появилась через ошибку. Обычная игровая копия под это условие сама по себе не подпадает.');
 if(spent)return established('По описанию участник уже знал, откуда взялись копии, и сознательно использовал, снова создал или передал их. Эти действия подпадают под пункт 3.4.');
 const stoppedWork=mentions(items,stopped).some(e=>!e.speculative && (!e.denied||/больше|не стал/u.test(e.item.text)));
 const reported=mentions(items,told).some(e=>e.yes)&&staff.test(text);
 const accident=/случайн|неожиданн|без намерения|впервые (?:заметил|обнаружил)|сам[аио]? появил[а-я]*|по ошибке/u.test(text);
 const immediate=/сразу|немедленно|тут же|моментально|как только/u.test(text);
 const unaware=knowledge.some(k=>k.denied&&!k.speculative) || /(?:не подозревал|не догадывал|без знания)[^.!?;]{0,60}(?:происхождени|копи|дубликат|ошибк)/u.test(text);
 if(unaware && !uses.length && !positiveKnowledge.some(k=>uses.some(a=>a.index>k.index)) && /получил|принял|дали|купил|подарил[аи]? мне|передали/u.test(text))
  return allowed('По описанию в момент получения участник не знал, что предмет скопирован из-за ошибки. Такое получение само по себе не нарушает пункт 3.4.');
 if(accident && immediate && stoppedWork && reported && privateReport.test(text) && !uses.length)
  return allowed('После случайного обнаружения участник сразу остановился и сообщил команде в закрытом порядке. Пункт 3.4 прямо предусматривает это исключение.');
 if(positiveKnowledge.length && uses.length && uses.every(a=>positiveKnowledge.every(k=>sameParty(a,k)&&a.index<k.index)) &&
     /(?:только (?:потом|позже|после)|лишь (?:потом|после)|уже после (?:сделки|продажи|передачи)|впоследствии узнал)/u.test(text))
  return allowed('Из рассказа следует, что об ошибочном происхождении участник узнал уже после совершённого действия. Сознательное использование копий в тот момент по описанию не установлено.');
 if(positiveKnowledge.some(k=>uses.some(a=>!sameParty(a,k)))&&!spent)
  return unclear('Знание одного участника нельзя переносить на другого. Сам факт дальнейшей передачи не доказывает, что получатель или продавец знал об ошибке.','Знал ли о происхождении именно тот, кто использовал или передал копию?');
 // A disclosed explanation establishes the order, even if the speaker
 // does not say which detail was disclosed. Only ask for that missing fact.
 const priorExplanation=uses.some(a=>/(?:после (?:того,? как|предупреждения|объяснения)|затем|потом)[^.!?;]{0,75}(?:объяснил|разъяснил|предупредил|рассказал)|после (?:предупреждения|объяснения)/u.test(text.slice(0,a.index)));
 if(priorExplanation && !spent)
  return unclear('До действия участник уже получил объяснение. Для оценки по пункту 3.4 важен его предмет.','В объяснении говорилось, что предмет появился из-за ошибки?');
 if(uses.length && !spent && (assessment?.status!=='allowed'||positiveKnowledge.length||uncertainty.test(text)))
  return unclear('Действие с копиями уже описано. Для пункта 3.4 важно, знал ли именно этот участник об ошибочном происхождении в тот момент.','Когда участник узнал о происхождении копий — до этого действия или после него?');
 if(stoppedWork && !uses.length && accident && (!reported||!privateReport.test(text)))
  return unclear('Вы описали остановку после обнаружения копий. Для исключения в пункте 3.4 также предусмотрено закрытое сообщение команде.',
    reported?'Обращение к команде было закрытым?':'Сообщили ли об обнаружении команде в закрытом обращении?');
 if(positiveKnowledge.length && !uses.length && assessment?.question && !stoppedWork)
  return unclear('Обнаружение копии уже описано. Для оценки важны последующие действия участника.','После обнаружения копию использовали, передали или оставили изолированной?');
 return null;
}

export function verifyTechnicalFacts(rule,frame,actor,assessment) {
 const n=typeof rule==='string'?rule:rule?.number;
 if(!['3.1','3.3','3.4'].includes(n)||rule?.reviewed===false)return null;
 const text=frame?.text?.toLocaleLowerCase('ru').replaceAll('ё','е');
 if(!text)return null;
 const items=parts(text);
 return n==='3.4'?duplicateFacts(text,items,assessment):inputSource(n,text,items,assessment);
}
