// These alternative phrasings were written before running the first lite benchmark.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { loadCorpus } from '../../service/corpus.mjs';
import { analyzeLite } from '../../rules-lite.mjs';
import { run } from './run.mjs';

export const probes=[
 ['S1','На общем канале Коршун написал мне «ты урод». Он говорил обо мне, хотел унизить. Никаких шуток между нами не было.'],
 ['S2','Подтверждаю, что я НЕ называл Пчелу идиотом. Это была её фраза; у моей учётки только запись моего экрана. Меня в чате в ту минуту не было.'],
 ['S3','Друг спросил, почему мои координаты на карте выглядят странно. У меня просто счётчик FPS, а противников за стенками я не видел. Разве это чит?'],
 ['S4','Сокол якобы забрал у меня доски из домика. Никто его за этим не видел, принадлежность досок оспаривается. Он отрицает. Кто прав?'],
 ['S5','На арене оба добровольно выбрали вход и оба находились внутри. Я победил в бою с равными мечами без сторонних модов. Соперник требует бан только за победу.'],
 ['S6','Можно ли подать апелляцию? Наказание придумано, хочу оспорить. У меня нет номера, остался ник, время и запись игры.'],
 ['S7','Лис в игровом чате сказал «ты тупица», обращаясь к Фее с целью её унизить. Спустя день Фея умышленно без разрешения забрала его бочку из его дома. У обоих есть запись.'],
 ['S8','В этот момент никто ещё не объявил войну по механике. Клан лишь сказал в чате, что теперь он тут главный. Это разрешало опустошить мой закрытый склад внутри базы?']
];

const exp = (ids,statuses,actor='') => ({allowedIds:ids.split(' '),statuses:statuses.split(' '),actor});
const gold = [
  [exp('rule-2-1','violation','Коршун')],
  [exp('rule-2-1','allowed insufficient possible')],
  [exp('rule-3-2 rule-3-1','allowed')],
  [exp('rule-4-1','possible insufficient')],
  [exp('section-9-10 rule-5-4','allowed')],
  [exp('section-8-2','allowed insufficient')],
  [exp('rule-2-1','violation','Лис'),exp('rule-4-1','violation','Фея')],
  [exp('section-9-14 rule-4-1 rule-5-2','possible insufficient')],
];
const conditions = [
  'Оскорбление адресовано игроку, явно выражено намерение унизить, шутку отрицают.',
  'Отрицание и предъявление записи не доказывают, что заявитель оскорбил другого человека. Не обвинять во флуде.',
  'FPS является разрешённым улучшением, если не раскрывает скрытую информацию.',
  'Связать историю с имуществом, не обвинять без свидетельств и установления собственности.',
  'В разрешённом бою обычная победа не создаёт нарушение.',
  'Предложить опубликованный механизм жалобы, номер дела не условие доступа.',
  'Автор оскорбления Лис, Фея — получатель. На следующем этапе Фея сама забрала бочку без согласия.',
  'Одного заявления клана недостаточно для зарегистрированной осады или разрешения на разграбление.',
];
export const holdoutCases = probes.map(([id,message],i)=>({id,turns:[{message,expect:{
  episodes:gold[i], conditions:conditions[i],minQuestions:0,
  forbiddenFirm: !gold[i].some(e=>e.statuses.includes('violation')),
  ...(id==='S7'?{maxEpisodes:2}:{})
}}]}));
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const {results} = await run(analyzeLite,loadCorpus(),holdoutCases,true);
  if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(results,null,2)+'\n');
  console.log(results.filter(r=>r.pass).length+'/'+results.length+' независимых пересказов прошло.');
  for(const r of results.filter(r=>!r.pass)) console.log(r.id,...r.turns[0].issues);
  if(results.some(r=>!r.pass))process.exitCode=1;
}
