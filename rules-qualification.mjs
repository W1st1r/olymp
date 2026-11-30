// Policy is evaluated after retrieval, against observations scoped to one speaker.
// Only reviewed clauses can use these interpretations. The edition supplies all tiers.
const evaluation = (status,why,extra={}) => ({status,why,...extra});
const allowed = (why,related=[]) => evaluation('allowed',why,{sanctions:false,related});
const possible = (why,question,related=[],sanctions=false) => evaluation('possible',why,{question,missing:[question],related,sanctions});
const determined = why => evaluation('violation',why,{sanctions:true});
function qualifySpeech(f,actor) {
  const s=f.text;
  if(f.speech.hypothetical && f.speech.relation && (f.word||f.speech.derogatory))
    return possible('Если обратиться так к человеку или его близким, применим пункт 2.1 о направленном унижении. Вопрос о возможном поступке ещё не означает, что слова были сказаны.','Это предполагаемый пример или такая реплика уже прозвучала?');
  if(f.speech.discussingNorm && !f.word && !f.isSpeech)return allowed('Напоминание о запрете оскорблений само по себе не унижает другого человека.');
  if(f.speech.mutualBanters && !f.family && !/прекрат|перестать|хватит/u.test(s))return allowed('Описан взаимный добровольный подкол. Такая дружеская шутка входит в исключения пункта 2.1.');
  if(f.speech.reportedOnly && !/^Автор цитаты/u.test(actor))return allowed('Вы передаёте чужую реплику для обращения. Цитата в жалобе сама по себе не является адресным оскорблением от имени заявителя.');
  if((f.speech.objectOpinion||f.aboutObject) && !f.isSpeech)return allowed('Грубая оценка вещи или игрового решения сама по себе не является унижением человека. По указанной реплике пункт 2.1 не нарушен.');
  if(f.selfDirected && !f.family)return allowed('Реплика по описанию относилась к самому говорящему. Адресного унижения другого человека здесь не указано.');
  const directQuote=f.speech.quotedAct || /^Автор цитаты/u.test(actor) || /(?:автор|он[аи]?|игрок) (?:мне )?(?:написал|обозвал|назвал|сказал|адресовал)/u.test(s);
  if(f.quoting && !(directQuote && f.isSpeech))return allowed('Цитата для жалобы передаёт чужие слова. Само цитирование не делает заявителя автором оскорбления.');
  if(f.criticism&&!f.isSpeech || /без перехода на личност/u.test(s) && !f.word)
    return allowed('Кодекс разрешает критиковать решение или действия сотрудника. Адресного унижения человека в этом описании нет.');
  if((f.unaddressed||/ругал[а-я]* (?:свою|собственную) смерть/u.test(s)) && (f.rough||f.denied) && !f.word)
    return allowed('Речь о ненаправленной грубой лексике. Сам по себе мат без унижения человека под пункт 2.1 не подпадает.');
  if(f.denied&&!f.speech.affirmativeAfterDenial&&!f.quoting && !(f.word && /после.{0,30}(?:просьб|просил).{0,38}(?:опять|снова)/u.test(s)) && !/но (?:потом |затем )?(?:я |он[аи]? )?(?:оскорб|обозва)/u.test(s)) {
    return allowed('Вы описали отсутствие адресного оскорбления с этой стороны. Приписать участнику такое действие по приведённым словам нельзя.');
  }
  const stop=/прекра|переста|останов|после отказа|хватит/u.test(s);
  if(f.teasing && f.mutual && !stop && !f.family)
    return allowed('Добровольная дружеская шутка между согласившимися участниками входит в исключения пункта 2.1.');
  if(f.teasing && stop && !f.word)return null;
  if(!f.scoped && (f.projectLinked===false || f.outside && /вне проекта|без связи|не связ/u.test(f.scopeText ?? f.backdrop))){
    const subject=f.family ? (/мам|мать|матер[ьи]/u.test(s)?'Речь шла о матери. ':'Речь шла о близком человеке. ') : '';
    return allowed(subject+'По описанию это личный конфликт вне проекта без связи с OLYMP. По пункту 1.1 кодекс на этот разговор не распространяется.', ['1.1']);
  }
  if(f.isSpeech) {
    if(f.suspicion)return possible('Если реплика унижала '+(f.family?'близких участника':'участника')+', к ней применим пункт 2.1. Пересказ или догадка сами по себе не устанавливают автора.','Вы видели исходную реплику или знаете о ней со слов другого участника?',['1.18']);
    let description='По описанию один участник адресно унизил другого. Это подпадает под пункт 2.1 «Оскорбление».';
    if(f.family){
      const object=/мам|мать|матер[ьи]/u.test(s)?'мать':/родак|родител/u.test(s)?'родителей':'близких';
      const own=/(?:мо[ейяию]|мою|моих|моего|моему|мои|моя)\s+(?:родн[а-я]+ )?(?:мам|мат|отц|брат|пап|сестр|семь|род)|(?:брат|мат|мам|род)[а-я]* мо(?:ю|их|его)/u.test(s);
      const who=own?(object==='мать'?'вашу мать':'ваших '+object):object+' другого участника';
      description='По описанию игрок оскорбил '+who+'. Пункт 2.1 «Оскорбление» прямо охватывает и унижение близких.';
    }
    if(f.scoped && f.projectLinked===false)return possible(description,'Место указано как игровая площадка OLYMP. Речь об этом чате или о личном разговоре вне проекта?',['1.1']);
    if(f.scoped)return determined(description);
    if(f.otherVenue)return possible(description,'Была ли эта ситуация связана с обращением или сделкой по проекту OLYMP?',['1.1'],true);
    const question=f.privateChat?'Личная переписка была в Minecraft OLYMP или относилась к проекту?':'Это произошло в Minecraft OLYMP, официальной группе Telegram или в другом месте?';
    if(f.teasing&&!f.family)return possible('Это может быть личным оскорблением. Для исключения о дружеской шутке важно согласие того, к кому обратились.','Участники согласились на такой подкол и учитывалась ли просьба прекратить?');
    return possible(description,question,['1.1'],true);
  }
  if(f.speech.neutralKin && !f.isSpeech)return allowed('Вы описали нейтральную или доброжелательную реплику о близком человеке. По пункту 2.1 существенно направленное унижение, которого в этих словах не указано.');
  if(f.speech.kinRemark && !f.isSpeech && !f.speech.familiarSubject)
    return evaluation('insufficient','В рассказе речь идёт о словах в адрес близкого человека. По пункту 2.1 существенно, содержалось ли в них направленное унижение.',{question:'Что в реплике о близком выражало унижение или было сказано о нём?',sanctions:false});
  if(f.rough&&!f.word&&!f.recipient)return allowed('Ненаправленная грубая лексика сама по себе разрешена. В описании нет адресного унижения.');
  if(f.word && !f.recipient)return possible('Слово может быть оскорбительным. Для пункта 2.1 важно, относилось ли оно к человеку или его близким.','К кому относилось это выражение?');
  return null;
}
export function qualifyFrame(number,f,actor) {
  if(number==='2.1')return qualifySpeech(f,actor);
  const s=f.text;
  if(number==='4.6' && f.gift && !f.suspicion)
    return allowed('Участник без встречных условий передал игровую вещь в подарок. Пункт 4.6 прямо разрешает безусловные подарки.');
  if(number==='4.1' && f.theft && f.staff && /без объяснен|не объяснил|не сказал зачем|не знаю зачем/u.test(s))
    return possible('По описанию сотрудник изъял чужие вещи. Важны разрешение владельца и основание служебного изъятия. Одна должность или отсутствие объяснения не доказывает личную выгоду.','Есть ли запись служебного изъятия и известно ли, куда попали вещи?',['7.2','1.19']);
  if(number==='4.1' && f.theft && /(?:после смерти|с трупа|выпавш|дроп|шмот|подобр[а-я]* лут)/u.test(s+' '+f.original) && !/сундук|хранилищ|склад/u.test(s))
    return possible('Подбор выпавших вещей и присвоение чужого имущества оцениваются по условиям места и события. Сама смерть владельца этих условий не устанавливает.','Что разрешали условия боя или сервера делать с выпавшими вещами?',['9.9']);
  if(number==='2.5' && f.threats && /персонаж|раунд|аватар/u.test(s) && /только|лишь|без реальной угрозы/u.test(s))
    return allowed('Фраза относится к игровому персонажу. В описанном разрешённом бою это не угроза человеку вне игры.');
  if(number==='2.5' && f.threats && /реал|жизни|наяву|за школ|у подъезд/u.test(s) && /избить|изобь|побью|расправ|покалеч|сломаю|прикончу/u.test(s) && !f.suspicion && !/не (?:угрожал|грозил)|игрово[йм] персонаж/u.test(s))
    return determined('Описана адресная угроза физического вреда человеку вне игры. Она подпадает под пункт 2.5.');
  return null;
}
