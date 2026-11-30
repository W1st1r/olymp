// Qualify two material conditions that retrieval and quotations cannot establish.
// Read the current participant's episode. Backdrop can include another person's act.
const boundaries=/(?<=[.!?;])\s*|,?\s+(?:однако|зато|но)\s+|,\s*а\s+/u;
const doubt=/не (?:зна[ею]|уверен|понял|поняла|понима|видел|могу(?: сказать| утверждать| подтвердить)?)|не(?:ясно|известно|понятно)|(?:нельзя|трудно|не берусь) (?:утверждать|сказать|установить|подтвердить)|сомнева|могу лишь предположить|не могу ручаться|предполага|предположи|мне показалось|казалось|(?:я|мы) дума[лд]|может быть|возможно|якобы|догадк|по слухам|только предполож/u;
const alternatives=/\sли(?:\s|,|$)|то ли|\sили\s|просто подумал|пришла мне самому/u;
const explicitDeny=/никто не (?:утвержд|говор|сообщ|подтвер)|нет (?:сведений|подтверждения)|не установлено|без доказательств/u;

function propositions(text){
  return text.split(boundaries).map(raw=>{
    const s=raw.trim();
    const factualQuestion=s.endsWith('?')&&!/(?:это|так) (?:нарушение|разрешено|можно)|нарушает ли это|как подать|какое наказание/u.test(s);
    return {s, uncertain:factualQuestion||doubt.test(s)||alternatives.test(s)||explicitDeny.test(s)};
  }).filter(p=>p.s);
}
const related=(p,condition)=>p.some(c=>condition.test(c.s));
const asserted=(p,condition)=>p.some(c=>!c.uncertain&&condition.test(c.s));
function judgment(status,why,question,actor){
  const result={status,why,sanctions:status==='violation'};
  if(actor)result.actor=actor;
  if(question)Object.assign(result,{question,missing:[question]});
  return result;
}
const world=/реальн[а-я]* (?:ли )?(?:жизн|мир|город|человек|вред)|в (?:настоящей )?(?:ли )?жизни|вне (?:игры|сервера)|за пределами (?:игры|сервера)|(?:возле|после|у|за) (?:школы|школой|дом[ао]м?|подъезд[ао]м?)|настоящ[а-я]* (?:двор|дом|улиц)|наяву/u;
const harm=/изб(?:ить|и[ео]т|ей|ь[ею])|изобь|побь|побью|прибь|прибью|расправ|ударю|покалеч|слом[а-я]* (?:[а-я]+ ){0,2}(?:челюст|ног|рук)|зареж|изнасил|уби[ют]|убью|убить|физическ[а-я]* (?:насил|вред)|причин[а-я]* .{0,12}вред/u;
const communicated=/пишет|написа|написы|угрожа|угрож|гроз|обеща|сказа|пообеща|пригрози|присла|крич|заявил|предупреди|[«"].{0,18}(?:побью|изобью|избью|убью|покалечу)/u;
const deniesHarm=/не (?:обещал|грозил|угрожал|собирался|буду (?:бить|расправл)|причинял)|не (?:в жизни|вне игры)|без (?:реальной |личной )?угрозы|вред[а-я]* [^.,]{0,22}не (?:обещ|гроз)|угроз[а-я]* .{0,17}не было/u;
const game=/персонаж|аватар|(?:в |на )(?:этом |том |следующем )?(?:раунд|арен|поединк|дуэл|матч)|игров[а-я]* бо[йю]/u;
const demand=/треб[а-я]*|потребова|вымога|дай(?:те)? |отдай|плати(?:те)?|переведи|замолчи/u;
const stake=/монет|деньг|денег|предмет|молча|молчать|перевод|сделай|ресурс|заплати/u;
const link=/иначе|если не|в противном случае|в случае отказа|за отказ|при отказе|а (?:не )?то|под угрозой/u;
const disclosure=/опублику|опублик[а-я]*|разошл|разошлю|разглас|обнарод|раскр|выклад|вылож|слить|соль[ею]|публикац/u;
const privateObject=/телефон|личн[а-я]* (?:данн|переписк|адрес|фото|сведен)|интимн|адрес (?:жительств|дом)|(?:настоящ[а-я]*|реальн[а-я]*|домашн[а-я]*) адрес/u;

function threat(frame,parts,current){
  const known=parts.filter(c=>!c.uncertain);
  // A location mentioned elsewhere in the narrative cannot make a threat real.
  const real=known.some(c=>world.test(c.s)&&!deniesHarm.test(c.s)&&
    (harm.test(c.s)||/(?:его |эти )?слов[ао] (?:относил|про )|речь шла|имел[аи]? в виду|именно (?:за пределами игры|в жизни)|вне игры[, .]*именно/u.test(c.s)));
  const words=known.some(c=>harm.test(c.s)&&communicated.test(c.s)&&!deniesHarm.test(c.s));
  const addressed=frame.recipient||/мне|меня|тебя|тебе|ему|угрожа[а-я]* (?:игроку|человеку)|избить [а-я]+/u.test(frame.text);
  const materialDoubt=parts.some(c=>c.uncertain&&(world.test(c.s)||game.test(c.s)||harm.test(c.s)||disclosure.test(c.s)));
  const demanded=c=>c&&!c.uncertain&&demand.test(c.s)&&stake.test(c.s)&&!/не (?:треб|потреб|вымога)/u.test(c.s);
  const extort=parts.some((c,i)=>!c.uncertain&&link.test(c.s)&&(demanded(c)||demanded(parts[i-1]))&&
    (disclosure.test(c.s)&&privateObject.test(c.s)||harm.test(c.s)&&world.test(c.s))&&!deniesHarm.test(c.s));
  if(extort||words&&real&&addressed&&!materialDoubt)
    return judgment('violation',extort?'По описанию предъявлено конкретное требование под угрозой раскрытия личных сведений или реального вреда. Это условие пункта 2.5 выполнено.':'Описано адресованное человеку обещание физического вреда за пределами игры. Высказывание подпадает под пункт 2.5.',null,current.actor);
  const onlyGame=asserted(parts,game)&&!materialDoubt&&known.some(c=>/только (?:о |к |про )?(?:его |моем |его )?(?:матч|игр|персонаж|аватар)|лишь (?:в игровом|персонаж)|без реальной угрозы/u.test(c.s)||deniesHarm.test(c.s)&&world.test(c.s));
  if(onlyGame)return judgment('allowed','Слова отнесены к персонажу или раунду. По описанию реальному человеку не угрожали.',null,current.actor);
  if(current.status==='violation'||materialDoubt&&current.status==='allowed')
    return judgment('possible','Угроза человеку вне игры и требование под угрозой оцениваются по пункту 2.5. Одного предположения о смысле слов недостаточно.',related(parts,demand)?'Что отправитель обещал сделать при отказе выполнить требование?':'Какие слова связывают угрозу с реальным человеком за пределами игры?',current.actor);
  return current;
}

const tool=/служебн[а-я]* (?:инструмент|телепорт|наблюден|неуязвим|полет|god|креатив|предмет|деньг|режим)|креатив|creative|режим[а-я]* наблюдения|неуязвимост|служебн[а-я]* доступ/u;
const used=/включил|применил|использова|летал|вмешал|добыл|изготовил|выдал|атаковал|передал|телепортирова|взял|забрал|получил|осмотрел|наблюдал|восстановил/u;
const useDenied=/не (?:включ|примен|использ|вмеш|летал|выда|добыл|получ|забира|взял|осматрив)|не был[аи]? в (?:креативе|режиме)/u;
const beneficiary=/личн[а-я]* (?:побед|выгод|использован|матч)|ради (?:своей |личной )?победы|себе|для себя|сво(?:ему|его|ей|й) (?:команд|клан)|его клан|собственн[а-я]* клан|своим друзьям/u;
const negGain=/никак[а-я]* (?:преимуществ|выгод)|без (?:личной |всякой |какой-либо )?(?:выгод|преимуществ)|ни (?:для )?(?:себя|себе|сво[а-я]*|одному|одной)|ничего[^.!?]{0,35}не (?:взял|получ|забрал|остав|перед|извлек)|не (?:взял|получ|извлек|забрал|остав|перед)[а-я]*[^.!?]{0,35}(?:выгод|преимуществ|ничего|себе)|(?:выгод|преимуществ)[^.!?]{0,45}не (?:получ|извлек|было|перед|дал|добыл)/u;
const gained=/выдал|передал|присвоил|забрал|взял|добыл|вмешал|атаковал|ударил|бил(?:[аи]? )(?:соперник|второго|проигравш)|дрался|сражался|выиграл|(?:получ|извлек)[а-я]* [^.!?]{0,18}выгод/u;
const documented=/(?:по|в рамках|для)[^.!?]{0,35}(?:заявк|поручени|зарегистрированн[а-я]* жалоб)|зафиксированн[а-я]* (?:задач|объем)|записанн[а-я]* (?:заявк|поручени)/u;
const inspection=/осмотр|провер|восстанов|устранил|устранени|наблюда[лт]/u;
const staff=/(?<![а-я])(?:модер(?:атор)?|сотрудник|админ(?:истратор)?|куратор)(?![а-я])|я (?:как |был )?(?:модератором|администратором|сотрудником)/u;
function benefit(frame,actor,parts,current){
  const known=parts.filter(c=>!c.uncertain);
  const staffActor=staff.test(frame.text)||staff.test(String(actor).toLowerCase());
  const active=staffActor&&asserted(parts,tool)&&known.some(c=>used.test(c.s)&&!useDenied.test(c.s));
  const otherAgent=/(?:другой |обычный |случайный )?(?:игрок|зритель|заявитель|соперник|гость) (?:в итоге |сам |потом )?(?:получ|взял|забрал|передал|выдал|присвоил|атаковал)/u;
  const using=c=>c&&!c.uncertain&&!otherAgent.test(c.s)&&!useDenied.test(c.s)&&tool.test(c.s)&&used.test(c.s);
  const obtained=parts.some((c,i)=>!c.uncertain&&!otherAgent.test(c.s)&&beneficiary.test(c.s)&&gained.test(c.s)&&
    !useDenied.test(c.s)&&!negGain.test(c.s)&&(using(c)||using(parts[i-1])));
  if(active&&obtained)return judgment('violation','В описании сотрудник применил служебную возможность и добился конкретной личной или клановой выгоды. Оба условия пункта 7.2 описаны.',null,current.actor);
  const excluded=asserted(parts,negGain);
  const assigned=asserted(parts,documented)&&asserted(parts,inspection);
  const unsure=parts.some(c=>c.uncertain&&(beneficiary.test(c.s)||gained.test(c.s)||tool.test(c.s)));
  if(staffActor&&assigned&&excluded&&!unsure)
    return judgment('allowed','Сотрудник выполнил осмотр или восстановление в рамках указанной служебной задачи. По описанию личной и клановой выгоды не было.',null,current.actor);
  if(current.status==='violation'||unsure&&current.status==='allowed')
    return judgment('possible','Само присутствие сотрудника или использование служебного режима не устанавливает личную или клановую выгоду по пункту 7.2.',unsure||!obtained?'Какой игровой результат получил сам сотрудник или его клан благодаря служебной возможности?':'Какую действующую служебную возможность сотрудник применил?',current.actor);
  return current;
}

export function verifyMaterialFacts(rule,frame,actor,assessment){
  if(!assessment||rule?.reviewed===false||!['possible','violation','allowed'].includes(assessment.status))return assessment;
  if(rule.number!=='2.5'&&rule.number!=='7.2')return assessment;
  const parts=propositions(frame.text);
  return rule.number==='2.5'?threat(frame,parts,assessment):benefit(frame,actor,parts,assessment);
}
