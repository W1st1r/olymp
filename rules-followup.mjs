// Follow-up intents refer to the last substantive events. Procedure questions must
// not overwrite those facts or manufacture a prior sanction.
const asSource=({id,number,title,text,url})=>({id,number,title,text,url});
export function followupAnswer(message,history,corpus) {
  if(!history.length)return null;
  const focus=history.at(-1).result;
  let previous=focus?.focus || focus?.episodes;
  if(!previous?.some(e=>e.sources?.length))return null;
  const text=message.toLowerCase().replaceAll('ё','е');
  if(text.length>185)return null;
  const find=n=>corpus.rules.find(r=>r.number===n);
  const sanctions=/како[ей].{0,14}(?:наказани|мут|мер[ау]|срок)|что (?:ему|мне|ей|за это) (?:дадут|грозит|будет)|на сколько|как накажут|какие меры/u.test(text);
  const repeat=/(?:в |вот )?(?:третий|3[- ]?й|второй|2[- ]?й|четвертый) раз|уже (?:трижды|три раза|дважды)|повторност/u.test(text);
  const complaint=/^(?:а |и |теперь )?(?:куда (?:мне )?(?:идти|писать|жаловаться)|(?:я |мы )?(?:могу|можем|можно)(?: ли)? (?:я )?(?:на (?:него|нее) )?пожаловаться|как (?:мне )?(?:подать жалобу|обжаловать|пожаловаться))/u.test(text);
  const staff=/^(?:а )?если (?:это |он[аи]? )?(?:был[аи]? )?(?:админ|модер|сотрудник|куратор)[а-я]*(?:[?!. ]|$)/u.test(text) && !/(?:выдал|забрал|написал|сломал|угрожал)/u.test(text);
  if(!repeat&&!sanctions&&!complaint&&!staff)return null;
  if(sanctions||repeat){
    if(/(?:ему|ей|его|ее) /u.test(text) && previous.some(e=>e.actor==='Рассказчик'))previous=previous.filter(e=>e.actor!=='Рассказчик');
    if(new Set(previous.map(e=>e.actor)).size>1 && !/кажд|обоим|обоих/u.test(text)){
      const rule=find('1.11');
      return {summary:'В рассказе несколько участников. Ступень наказания определяется отдельно для каждого человека и пункта.',focus:previous,
        episodes:[{actor:'Участники',action:message,status:'information',missing:[],explanation:rule.text,sources:[asSource(rule)]}],
        sanctions:[],questions:['О каком участнике и действии вы спрашиваете?'],nextSteps:[]};
    }
  }
  let related,explanation,questions=[];
  if(complaint) {
    related=['8.1','8.2'];
    explanation='Да. В игре доступна команда /report. Приложите время, место, аккаунт участника и имеющуюся переписку. Для закрытого входа порядок обращения приведён в пункте 8.1.';
  } else if(staff) {
    related=['1.2','1.19'];
    explanation='Должность не освобождает от общих правил. Для служебного нарушения отдельно нужны конкретное действие с использованием полномочий и его обстоятельства.';
  } else {
    related=['1.11','1.12'];
    explanation='Ступень определяется отдельно для человека и пункта. Учитывается новый эпизод после доставки уведомления о предыдущем действительном наказании, а также срок сброса. По количеству реплик в рассказе назначить ступень нельзя.';
    if(repeat)questions=['Известно ли, было ли доставлено уведомление по этому же пункту до нового эпизода?'];
  }
  const primary=find(previous[0]?.sources[0]?.number);
  if(primary && (staff||sanctions&&!repeat))related=[primary.number,...related];
  const refs=related.map(find);
  if(refs.some(r=>!r || r.reviewed===false))return null;
  const substantive=previous.flatMap(e=>e.sources.slice(0,1)).filter(r=>find(r.number)?.sanctionIds.length);
  const applicable=previous.filter(e=>['violation','possible'].includes(e.status)).flatMap(e=>find(e.sources[0]?.number)?.sanctionIds||[]);
  const showTable=(repeat||sanctions)&&applicable.length;
  return {summary:explanation,focus:previous,
    episodes:[{actor:'По вашему вопросу',action:message,status:staff?'possible':'information',explanation,missing:[],sources:[...new Map([...refs,...(showTable?substantive:[])].map(r=>[r.id,asSource(r)])).values()]}],
    questions,sanctions:showTable?corpus.sanctions.filter(s=>applicable.includes(s.id)).map(s=>({...asSource(s),ruleIds:s.ruleIds})):[],
    nextSteps:complaint?['Проверьте черновик обращения перед отправкой.']:[]};
}
