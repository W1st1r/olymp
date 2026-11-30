import assert from 'node:assert/strict';
import test from 'node:test';
import {loadCorpus} from '../../service/corpus.mjs';
import {analyzeLite} from '../../rules-lite.mjs';
import {prepareJob,selectionPrompt} from '../../local-model-prompt.mjs';

const corpus=loadCorpus();
const initial='Чел мою мать шлюхой назвал';

function conversation(...messages) {
  const history=[];
  for(const message of messages) {
    const result=analyzeLite({message,history,corpus});
    history.push({message,result});
  }
  return history;
}

for(const location of ['Это было в общем игровом чате OLYMP.','В игровом чате.','Общий чат OLYMP.',
    'В официальной группе Telegram.','Не в личке, а в общем игровом чате OLYMP.']) {
  test('a venue reply preserves the stated act and addressee: '+location,()=>{
    const [first,answer]=conversation(initial,location);
    const [ep]=answer.result.episodes;
    assert.equal(first.result.episodes[0].status,'possible');
    assert.equal(ep.action,initial);
    assert.equal(ep.actor,first.result.episodes[0].actor);
    assert.equal(ep.sources[0].number,'2.1');
    assert.equal(ep.status,'violation');
    assert.match(ep.explanation,/вашу мать/u);
    assert.deepEqual(answer.result.questions,[]);
    assert.equal(answer.result.sanctions[0]?.text,first.result.sanctions[0].text);
    const job=prepareJob({message:location,history:[first],evidence:answer.result,corpus});
    const prompt=JSON.parse(selectionPrompt(job,job.entries)[1].content);
    assert.equal(prompt.эпизоды[0].сообщение,initial);
    assert.equal(prompt.эпизоды[0].уточненная_площадка,location);
  });
}

test('changing only the venue changes jurisdiction and preserves the words across another turn',()=>{
  const [,inside,other,unrelated,details]=conversation(initial,'В общем игровом чате OLYMP.',
    'Нет, на другом сервере.','Личная переписка вне проекта без связи с OLYMP.','Объясни подробнее.');
  assert.equal(inside.result.episodes[0].status,'violation');
  assert.equal(other.result.episodes[0].status,'possible');
  assert.equal(other.result.questions.length,1);
  assert.match(other.result.questions[0],/связана/u);
  for(const answer of [unrelated,details]){
    assert.equal(answer.result.episodes[0].status,'allowed');
    assert.equal(answer.result.episodes[0].action,initial);
    assert.deepEqual(answer.result.questions,[]);
    assert.equal(answer.result.sanctions.length,0);
  }
});

test('a private conversation of unknown project affiliation asks specifically about that condition',()=>{
  const [,answer]=conversation(initial,'А если он это написал в личку?');
  assert.match(answer.result.summary,/вашу мать/u);
  assert.equal(answer.result.questions.length,1);
  assert.match(answer.result.questions[0],/Личная переписка/u);
  assert.equal(answer.result.episodes[0].status,'possible');
});

test('the same chat can host a fresh act by another speaker',()=>{
  const [,answer]=conversation(initial,'В общем чате я оскорбил его в ответ.');
  const [ep]=answer.result.episodes;
  assert.equal(ep.actor,'Рассказчик');
  assert.notEqual(ep.action,initial);
  assert.doesNotMatch(ep.explanation,/вашу мать/u);
});

test('a correction to the act can also mention a place',()=>{
  const [,answer]=conversation(initial,'На самом деле он меня не оскорблял в чате.');
  assert.equal(answer.result.episodes[0].status,'allowed');
  assert.equal(answer.result.sanctions.length,0);
});

test('one channel does not silently settle the status of two different messages',()=>{
  const messages=['Игрок оскорбил меня, а я в ответ обозвал его дебилом.','В общем игровом чате OLYMP.'];
  const [first,ambiguous,selected]=conversation(...messages,'2');
  assert.equal(first.result.episodes.length,2);
  assert.equal(ambiguous.result.episodes[0].status,'information');
  assert.equal(ambiguous.result.questions.length,1);
  assert.match(ambiguous.result.questions[0],/К какому сообщению/u);
  assert.equal(selected.result.episodes[0].actor,'Рассказчик');
  assert.equal(selected.result.episodes[0].status,'violation');
  assert.equal(selected.result.focus[0].status,'possible');
  assert.deepEqual(selected.result.questions,[]);
  const both=conversation(...messages,'обе реплики').at(-1).result;
  assert.deepEqual(both.episodes.map(ep=>ep.status),['violation','violation']);
});

test('a location given for a chat report does not qualify a separate real-life threat',()=>{
  const [,answer]=conversation('Игрок оскорбил меня, а я ему в ответ угрожал','В общем игровом чате OLYMP.');
  assert.equal(answer.result.episodes[0].sources[0].number,'2.1');
  assert.equal(answer.result.focus.find(ep=>ep.sources[0].number==='2.5').status,'possible');
});

test('uncertainty about the venue does not introduce a second speaker or message',()=>{
  const [,answer]=conversation('Он обозвал моего брата мразью.',
    'А если он это написал в личку? Я не уточнил, какая была площадка.');
  assert.equal(answer.result.episodes.length,1);
  assert.equal(answer.result.episodes[0].sources[0].number,'2.1');
  assert.equal(answer.result.episodes[0].status,'possible');
  assert.equal(answer.result.questions.length,1);
});
