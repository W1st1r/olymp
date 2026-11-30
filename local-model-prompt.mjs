// At inference time the decoder can only select passages from the chosen edition.
// Within each episode, the selections remain tied to that participant and action.
function words(text) {
  return new Set((text.toLocaleLowerCase('ru').match(/[а-яёa-z]{4,}/gu) ?? []).map(w=>w.slice(0,5)));
}
function overlap(a,b) {
  let count = 0;
  for (const w of a) if (b.has(w)) count++;
  return count;
}
const label = /^(Нарушение|Разрешено|Исключения и границы|Граница применения|Доказательства|Устранение последствий|Охват)\.\s*/u;
const permissive = /(?:разреш[её]н|допустим|можно|не образу|не является|не наруш|не запрещ|не требуется|не считается)/iu;

function optionsFor(episode, query, corpus, byId) {
  let rules = episode.sources.map(s => byId.get(s.id)).filter(Boolean);
  const provisional = !rules.length;
  if (provisional) {
    rules = corpus.rules.map(s => {
      const title=overlap(query,words(s.title));
      const body=overlap(query,words(s.text.slice(0,450)));
      return {s,score:5*title+body,eligible:title>0 && body>0 || body>=3};
    }).filter(c=>c.eligible).sort((a,b)=>b.score-a.score).slice(0,3).map(c=>c.s);
  }
  const status=episode.status;
  const rationale=words(episode.explanation);
  if (status==='violation') {
    const primary=rules.find(r=>r.sanctionIds?.length);
    if (primary) rules=[primary]; // Compare the conduct to this substantive rule, not a generic activity guide.
  }
  const options = [];
  for (const [ri,r] of rules.slice(0,4).entries()) {
    const offence=r.sanctionIds?.length>0;
    const paragraphs=r.text.split(/\n+/u).filter(t=>!t.includes('\t') && t.trim());
    for (const [pi,paragraph] of paragraphs.entries()) {
      const tag=paragraph.match(label)?.[1] ?? '';
      if (['Охват','Устранение последствий'].includes(tag)) continue;
      if (status==='violation' && offence && pi!==0 && tag!=='Доказательства') continue;
      if (status==='allowed' && offence && !['Разрешено','Исключения и границы','Граница применения'].includes(tag)) continue;
      const body=paragraph.replace(label,'');
      for (const sentence of body.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z0-9])/u)) {
        if (sentence.length<15 || sentence.length>550) continue;
        const terms=words(sentence);
        const alignment=overlap(rationale,terms);
        const match=overlap(query,terms);
        const direct=pi===0 && offence && status!=='allowed' ? 3 : 0;
        const positive=status==='allowed' && permissive.test(sentence) ? 4 : 0;
        const score=4*alignment + 2*match + direct + positive - ri;
        options.push({id:r.id,passage:sentence,provisional,score});
      }
    }
  }
  const ordered=options.sort((a,b)=>b.score-a.score);
  if (!ordered.length) return [];
  // A decoder must not select an unrelated illustration just because both
  // passages are located in the same article. Keep comparable topical matches.
  return ordered.filter(o=>o.score>=ordered[0].score-4).slice(0,4)
    .map(({id,passage,provisional}) => ({id,passage,provisional}));
}

export function prepareJob({message,history=[],corpus,evidence}) {
  if (!message || !evidence?.episodes?.length || !corpus.rules?.length) throw new Error('inapplicable');
  const byId = new Map(corpus.rules.map(s=>[s.id,s]));
  const entries = evidence.episodes.slice(0,6).map((e,index)=>{
    const query = words(e.action+(evidence.episodes.length===1?' '+message:''));
    const options = e.status==='no_rule' ? [] : optionsFor(e,query,corpus,byId);
    return {index,actor:e.actor,action:e.action.slice(0,190),status:e.status,options};
  }).filter(e=>e.options.length);
  const previous = history.slice(-2).map(t=>String(t.message ?? '').slice(0,240));
  return {message:message.slice(0,1300),previous,entries};
}

// Restrict the first generated tokens to clause indices and descriptions of
// evidence; all remaining logits stay available for a natural-language question.
function restrictFirstTokens(generator, entries, capture) {
  const codes = [];
  for (const entry of entries) {
    codes.push(entry.options.map((_,i)=>String(i+1)),['1','2','3','4']);
  }
  const encoded = new Map();
  for (const ch of '1234') {
    const ids = generator.tokenizer.encode(ch,{add_special_tokens:false});
    if (ids.length !== 1) throw new Error('invalid_response');
    encoded.set(ch,Number(ids[0]));
  }
  let step = 0;
  return (_input,logits) => {
    if (step < codes.length) {
      const choices = codes[step].map(c => ({c,id:encoded.get(c)}));
      const values = choices.map(({id})=>logits.data[id]);
      if (!values.every(Number.isFinite)) throw new Error('invalid_response');
      logits.data.fill(-Infinity);
      choices.forEach(({id},i)=>{logits.data[id]=values[i];});
      const best = values.indexOf(Math.max(...values));
      capture.push(choices[best].c);
    }
    step++;
    return logits;
  };
}

const epistemic = [
  'Это действие описано в рассказе. Его обстоятельства можно сверить с источником.',
  'Здесь высказано предположение. Оно требует независимых доказательств.',
  'Это пересказ чужих слов. Автор обращения и автор сообщения могут быть разными людьми.',
  'В рассказе это действие отрицается. Для оценки важен исходный контекст.'
];

const naturalQuestion = /^[А-ЯЁа-яё][^?!\n]{8,160}\?$/u;
const unsafeQuestion = /(?:https?:|www\.|[\w-]+\.(?:ru|org|com|me)\b|[@<>\[\]]|\d+[.]\d+|\b(?:ban|kick|jail|mute)\b|(?:мут|джайл|наказани|штраф|оштраф|забан|предупреждени|(?<![а-яё])бан[а-яё]*)|(?<![а-яё])нарушил[аи]?(?![а-яё])|[«»“”\u0000-\u001f\u202a-\u202e\u2066-\u2069])/iu;

// A generated follow-up must never solicit private identifiers or credentials.
// Users can still describe a phishing attempt or quote abusive content themselves.
const privateDetails = /(?:парол|паспорт|токен|секретн.{0,15}(?:ключ|код)|(?:пин|pin|cvv|cvc)[ -]?код|(?:код|ключ).{0,20}(?:подтвержден|подтверждён|вход|банков|карт|доступ|авторизац|восстановлен)|номер.{0,24}(?:телефон|карт|сч[её]т|документ)|(?:домашн|почтов|физическ|реальн|личн).{0,18}адрес|адрес.{0,16}(?:жительств|проживан|почт)|электронн.{0,12}почт|e-?mail|телефон|плат[её]жн.{0,12}данн|реквизит|(?:ip|айпи)[- ]?адрес)/iu;

function admissibleQuestion(question,entry,message) {
  if (!naturalQuestion.test(question) || unsafeQuestion.test(question) || privateDetails.test(question)) return false;
  if (!/^(?:Как|Что|Где|Когда|Каки|Кому|Кем|Уточнит|Был|Была|Были|Можно|Есть|Соглас|Кто|В как|С какой|Откуда|Какая|Подтверд|Чем)/iu.test(question)) return false;
  return overlap(words(question),words(message+' '+entry.options.map(s=>s.passage).join(' '))) >= 1;
}

export async function generateAnswer(generator,job) {
  const material = job.entries.map((e,i) => ({
    эпизод:i+1,участник:e.actor,действие:e.action,
    фрагменты:e.options.map(o=>o.passage.slice(0,155))
  }));
  const uncertain = job.entries.find(e=>['possible','insufficient','no_rule'].includes(e.status));
  const guide = 'Прочитай рассказ и фрагменты правил OLYMP. Для КАЖДОГО эпизода по порядку выведи две цифры подряд. Первая: номер подходящего фрагмента (от 1). Вторая: вид сведений (1 — действие описано, 2 — предположение, 3 — чужая цитата или пересказ, 4 — действие отрицается). '+
    (uncertain?'Затем с новой строки задай один короткий уточняющий вопрос об условиях эпизода.':'Других слов не добавляй.');
  const prompt = [{role:'system',content:guide},{role:'user',content:JSON.stringify({
    рассказ:job.message, ранее:job.previous,эпизоды:material
  })}];
  const choices = [];
  const output = await generator(prompt,{max_new_tokens:2*job.entries.length+(uncertain?30:0),
    do_sample:false, return_full_text:false,logits_processor:[restrictFirstTokens(generator,job.entries,choices)]});
  const raw = output?.[0]?.generated_text;
  const text = (typeof raw === 'string' ? raw : raw?.at(-1)?.content)?.trim();
  if (choices.length !== job.entries.length*2 || !text?.startsWith(choices.join(''))) throw new Error('invalid_response');
  let question = text.slice(choices.length).trim().replace(/^[-:•\s]+/u,'');
  if (!uncertain || !admissibleQuestion(question,uncertain,job.message)) question = '';
  return {selections:job.entries.map((e,i)=>({
    index:e.index,choice:Number(choices[2*i])-1,kind:Number(choices[2*i+1])-1
  })),question};
}

function safeKind(kind,entry,message) {
  const context = entry.action+' '+message;
  // Specific labels require affirmative textual support in the attributed action.
  // Whole-message hints are used only for a single-episode narrative.
  if (kind===1 && /(?:значит|наверн|подозр|думаю|предполож|флаг|кажется)/iu.test(context)) return kind;
  if (kind===2 && /(?:цитат|пересказ|пересла|чужие слова|передал[аи]? слова)/iu.test(context)) return kind;
  if (kind===3 && /(?:не (?:делал|писал|оскорбля|обзывал|брал|нападал|совершал|убивал)|отрица)/iu.test(context)) return kind;
  return 0;
}

export function applyAnswer(answer,job,evidence,corpus) {
  if (!Array.isArray(answer?.selections) || answer.selections.length!==job.entries.length) throw new Error('invalid_response');
  const rules = new Map(corpus.rules.map(s=>[s.id,s]));
  const episodes = [...evidence.episodes];
  for (const [i,row] of answer.selections.entries()) {
    const entry=job.entries[i];
    if (!row || row.index!==entry.index || !Number.isInteger(row.choice) || !Number.isInteger(row.kind) ||
        row.kind<0 || row.kind>=epistemic.length) throw new Error('invalid_response');
    const selected=entry.options[row.choice];
    const rule=rules.get(selected?.id);
    if (!rule || !rule.text.includes(selected.passage)) throw new Error('invalid_response');
    const original=episodes[entry.index];
    const ref={id:rule.id,number:rule.number,title:rule.title,url:rule.url,text:rule.text};
    const status=selected.provisional?'insufficient':original.status;
    const kind=safeKind(row.kind,entry,job.entries.length===1?job.message:'');
    const description=kind===0 && !['violation','possible'].includes(status)?'':epistemic[kind]+' ';
    const base=selected.provisional?'Применимость этого пункта требует уточнения.':original.explanation;
    episodes[entry.index]={...original,status,
      explanation:base+' '+description+'В кодексе сказано «'+selected.passage+'»',
      sources:[ref,...original.sources.filter(s=>s.id!==rule.id)]};
  }
  const uncertain=job.entries.find(e=>['possible','insufficient','no_rule'].includes(e.status));
  let questions=evidence.questions;
  if (answer.question && uncertain && admissibleQuestion(answer.question,uncertain,job.message)) {
    questions=[answer.question,...questions.filter(q=>q!==answer.question)].slice(0,3);
  }
  return {...evidence,episodes,questions};
}
