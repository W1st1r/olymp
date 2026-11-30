// The approved examples are witnesses to complete sets of facts. Retrieval only
// proposes a clause. A paraphrase must supply every material fact in its example.
import {morphologyOf} from './light-russian.mjs?v=26acd2a61b33';

const forms = [
  'участник игрок человек', 'команда администрация', 'сотрудник администратор модератор админ модер',
  'отправить отправлять послать прислать прислал переслать скинуть отослать',
  'передать передавать отдавать отдать', 'сказать сообщить сообщать уведомить уведомлять оповестить',
  'получить получать', 'требовать потребовать запросить', 'украсть похитить кража хищение',
  'прекратить остановиться остановить прекратиться', 'случайный случайно непреднамеренно',
   'сенсорный тачскрин тач', 'штатный стандартный',
  'держать удерживать зажимать зажать', 'пострадавший потерпевший', 'соревнование турнир',
  'работать функционировать', 'действующий действительный', 'личный персональный',
  'намеренно сознательно умышленно специально', 'защищенный закрытый конфиденциальный',
   
  'ложный фальшивый липовый', 'рассылка рассылать разослать',
  'пародия пародийный', 'статуя скульптура', 'создать создавать',
  'оплачивать оплата плата заплатить платить', 
  'купить покупать приобрести', 'продавать продать продажа', 'настроить настройка настраивать',
  'отмена отменить отменять', 'отказаться отказ', 'принять принятие', 'проигрыш поражение',
  'вещь предмет шмот', 'сервер сервак', 'блокировка бан', 'поверхность поверхностный',
  'играть играться', 'bedrock бедрок бедроке бедрока бедроку', 'survival сюрвайвал выживание',
  'ответ отвечать ответить', 'беседа разговор', 'назначить назначать', 'построить строить',
  'дарить подарить', 'рабочий служебный', 'обозначить подписан обозначенный помеченный подписанный подписана',
  'разведанный открытый', 'сущность моб', 'рассказывать рассказать', 'запрашивать спрашивать просить спросить',
  'показать показывать отображать рисовать показана показан', 'предлагать предлагаться предложить',
  'пострадать потерпеть', 'добить прикончить', 'подделать подделывать', 'скопировать копирование копировать',
  'скрытый спрятанный', 'нападать напасть атака атаковать', 'незнакомец посторонний постороннему посторонним',
  'отказать отказывать', 'осведомить оповещать', 'окончить завершить', 'произвести совершить выполнять выполнить'
];
const alias=new Map(forms.flatMap(group=>group.split(' ').map(word=>[word,group.split(' ')[0]])));
const stop=new Set(('игрок участник человек я ты он она они мы вы мне ему ее свой этот тот сам лично в на к от за у и а или с по из под для ни то над при как именно таких такой затем быть был было когда потому который один указан действительно любой обычный').split(' '));
// These change the relationship between otherwise identical nouns and verbs.
const uncertain=/со слов|якобы|подозрева|предполага|мне кажется|по слухам|не (?:знаю|уверен|видел|видела|понял)|(?<![а-я])если(?![а-я])|возможно|в теории|а вдруг|может быть|не мог[ул]|(?<![а-я])будто(?![а-я])/u;
const contrast=/(?:^|[,;.!?]\s*|\s)(?:но |зато |хотя |наоборот|однако|а потом|а на самом деле|передумал|отозвал|до того как)/u;
const staffSubject=/(?:^|[\s,])(?:сотрудник|админ(?:истратор)?|модер(?:атор)?|куратор)(?:\s|[,.:]|$)|(?:в роли|как|будучи) (?:сотрудник|админ|модер)/u;
const intentToAct=/не стал|отказался|отказалась|предложил|хотел|намеревал|планировал|попросил.{0,14}его|приказал.{0,14}ему|требовал.{0,14}от меня/u;
const counter=/на самом деле|вместо этого|несмотря|кроме|кто-то другой|другой человек|от чужого имени/u;
const memo=new WeakMap();
const expressions=[
  [/(?:в обход|помимо) (?:установленного |предусмотренного )?официального/gu,'вне официального'],
  [/без (?:встречных )?условий|ничего не требуя взамен/gu,'безусловный'],
  [/вход(?:ит|ило|или|ят) в (?:его |её |мои |наши |их )?полномочия/gu,'уполномоченный'],
  [/(?:никакого )?(обмана|обхода|давления|преследования) (?:там )?не было/gu,'без $1'],
  [/(?:внешн(?:ий|ему) вид(?:у)?|внешнего вида)/gu,'стиль']
];
function concepts(text) {
  const terms=new Set();
  let normalized=text.toLowerCase().replaceAll('ё','е');
  for(const [phrase,replacement] of expressions)normalized=normalized.replace(phrase,replacement);
  const words=normalized.match(/[а-яa-z0-9]+/gu)||[];
  let negative=false, without=false;
  for(const word of words){
    if(word==='не'){negative=true;continue;}
    if(word==='без'){without=true;continue;}
    const parsed=morphologyOf(word);
    const lemma=alias.get(parsed.lemma)||alias.get(word)||parsed.lemma;
    if(stop.has(lemma)||stop.has(word))continue;
    const term=(negative||without?'!':'')+lemma;
    terms.add(term);negative=false;without=false;
  }
  return terms;
}
// A borrowed, quoted or reversed assignment of roles can include precisely the
// same words as an official example. Check direction before using an exemplar.
function alignedRoles(example,s,actor) {
  if(example.staff&&!staffSubject.test(s))return false;
  if(example.staff && /^(?:посторонний|получатель|покупатель|другой игрок)/iu.test(actor) && !/^(?:сотрудник|админ|модер)/u.test(s))return false;
  const destination=example.body.match(/(?:постороннему|другу|другому участнику|для своего клана)/u)?.[0];
  if(destination && !s.includes(destination))return false;
  if(example.status==='violation' && /мне (?:приказали|поручили)|со слов|пересказыв|в пересказе|просил его|рассказал что другой/u.test(s))return false;
  return true;
}
function examples(rule) {
  if(memo.has(rule))return memo.get(rule);
  const rows=[];
  for(const line of rule.text.split('\n')){
    const match=line.match(/^(Нарушение|Разрешено)\. (.+)$/u);
    if(!match)continue;
    const [,,body]=match;
    // Composite thresholds, quantities, alternatives and time windows need
    // their domain-specific verifier. Do not flatten them into unordered terms.
    if(/\d|;| либо | или |после |до того|в течение| за сутки|пять |трижды|три (?:раз|так)|вместо|через |от имени/u.test(body.toLowerCase()))continue;
    const terms=concepts(body);
    if(terms.size<4)continue;
    rows.push({status:match[1]==='Разрешено'?'allowed':'violation',body,terms,staff:staffSubject.test(body.toLowerCase())});
  }
  memo.set(rule,rows);
  return rows;
}
export function groundedExample(rule,frame,actor,decision) {
  if(!rule.reviewed||!rule.number.includes('.')||['violation','allowed','information'].includes(decision?.status))return null;
  const s=frame.text;
  if(frame.suspicion||frame.quoting||uncertain.test(s)||contrast.test(s)||counter.test(s)||s.includes('?'))return null;
  // Use the reported episode, not unrelated sentences joined from conversation
  // history. Bind the scope of negation independently at each punctuation mark.
  const facts=new Set(s.split(/[.,;!?:]+/u).flatMap(piece=>[...concepts(piece)]));
  for(const row of examples(rule)){
    if(!alignedRoles(row,s,actor))continue;
    if(row.status==='violation' && (intentToAct.test(s)||frame.denied||/[«"]|(?<![а-я])(?:не|нет|никто)(?![а-я])/u.test(s)))continue;
    if(row.status==='allowed' && /без разрешения|не давал согласия|потребовал взамен|против (?:его|ее|их) воли/u.test(s))continue;
    if(![...row.terms].every(token=>facts.has(token)&&!facts.has(token.startsWith('!')?token.slice(1):'!'+token)))continue;
    return {status:row.status,why:(row.status==='allowed'?'В кодексе прямо приведён разрешённый пример':'Описанные обстоятельства соответствуют примеру нарушения в кодексе')+' по пункту '+rule.number+' — «'+row.body+'»',sanctions:row.status==='violation'};
  }
  return null;
}
