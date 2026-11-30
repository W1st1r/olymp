import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCorpus } from '../../service/corpus.mjs';
import { selectRules } from '../../service/archive.mjs';
import { cases } from './cases.mjs';
import { evaluate } from './check.mjs';
import { verifyFixtures } from './run.mjs';

const corpus = loadCorpus();
const forCase = id => cases.find(c => c.id === id).turns[0].expect;
const source = id => {
  const {number,title,text,url} = corpus.rules.find(r => r.id === id);
  return {id,number,title,text,url};
};
const ep = (actor, status, id) => ({actor,status, action:'Действие', missing:[],
  explanation:'Адресное унижение и присвоение чужих вещей без разрешения владельца.',
  sources:[source(id)]});
const draft = (...episodes) => ({summary:'Результат по сообщению игрока.', episodes, questions:[], sanctions:[],nextSteps:[]});

test('все ожидаемые правила и расписания мер есть в текущем кодексе',()=>{
  verifyFixtures(corpus);
});
test('два действия разных авторов необходимы в одном ответе',()=>{
  const correct=draft(ep('Искра','violation','rule-2-1'), ep('Филин','violation','rule-4-1'));
  assert.deepEqual(evaluate('Q13',forCase('Q13'),correct,corpus),[]);
  const wrong=structuredClone(correct);
  [wrong.episodes[0].actor,wrong.episodes[1].actor]=[wrong.episodes[1].actor,wrong.episodes[0].actor];
  assert.ok(evaluate('Q13',forCase('Q13'),wrong,corpus).length);
});
test('верный ID не компенсирует другую ссылку или изменённую цитату',()=>{
  for (const field of ['text','url','number']) {
    const output=draft(ep('Игрок','violation','rule-2-1'));
    output.episodes[0].sources[0][field]+='0';
    assert.ok(evaluate('Q01',forCase('Q01'),output,corpus).some(s=>s.includes('цитата')));
  }
});
test('текст цитаты без собственного пояснения не объясняет исключение',()=>{
  const output=draft(ep('Игрок','allowed','rule-2-1'));
  output.episodes[0].explanation='Подходит.';
  assert.ok(evaluate('Q02',forCase('Q02'),output,corpus).some(s=>s.includes('условия')));
});
test('лишняя уверенная квалификация делает осторожный ответ ошибочным',()=>{
  const output=draft(ep('Игрок','possible','rule-3-1'),ep('Соперник','violation','rule-3-1'));
  assert.ok(evaluate('Q15',forCase('Q15'),output,corpus).some(s=>s.includes('обвинение')));
});
test('нельзя выдать таблицу из другого пункта или современной редакции за историческую',()=>{
  const modern=draft(ep('Игрок','violation','rule-2-1'));
  modern.sanctions=[corpus.sanctions.find(s=>s.id==='tiers-2-2')];
  assert.ok(evaluate('Q01',forCase('Q01'),modern,corpus).some(s=>s.includes('не связана')));
  const historic=selectRules('2026-11-24T12:00:00Z',{current:corpus}).corpus;
  const current=draft(ep('Игрок','allowed','section-9-14'));
  assert.ok(evaluate('Q51',forCase('Q51'),current,historic).some(s=>s.includes('цитата')));
});
