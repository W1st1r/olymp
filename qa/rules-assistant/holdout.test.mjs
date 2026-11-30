import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCorpus} from '../../service/corpus.mjs';
import {analyzeLite} from '../../rules-lite.mjs';
import {splitDialogue} from '../../rules-dialog.mjs';

// These six narratives and their expected outcomes were written independently
// after the primary acceptance cases, before running them through the analyzer.
const corpus=loadCorpus();
const analyze=(message, history=[])=>analyzeLite({message,history,corpus});
const has=(episode,n)=>episode.sources.some(s=>s.number===n);

test('H1. Two acts by the same player retain a shared actor and distinct legal grounds',()=>{
 const {episodes}=analyze('Игрок Лис в общем чате унижал меня прозвищем и там же выложил мой настоящий домашний адрес без моего согласия.');
 assert.ok(episodes.some(e=>e.actor==='Игрок Лис'&&has(e,'2.1')));
 assert.ok(episodes.some(e=>e.actor==='Игрок Лис'&&has(e,'2.6')));
});
test('H2. Denial and reporting a peer’s words do not attribute them to the reporter',()=>{
 const {episodes}=analyze('Я его не оскорблял. Это он называл меня дураком; я лишь приложил его сообщение к жалобе.');
 assert.ok(episodes.every(e=>e.actor!=='Рассказчик'||['allowed','insufficient'].includes(e.status)));
 assert.ok(episodes.some(e=>e.actor==='Другой игрок'&&has(e,'2.1')));
});
test('H3. Corrected ownership permission supersedes the initial report',()=>{
 const message='Игрок Б взял мои вещи из моего сундука без разрешения.';
 const result=analyze(message);
 assert.ok(result.episodes.some(e=>has(e,'4.1')));
 const corrected=analyze('Поправка: я дал игроку Б разрешение заранее, и он взял только согласованные вещи.',[{message,result}]);
 assert.ok(corrected.episodes.some(e=>e.actor==='Игрок Б'&&has(e,'4.1')&&e.status==='allowed'));
 assert.equal(corrected.sanctions.length,0);
});
test('H4. Typo, threshold spelled out, and an identified speaker',()=>{
 const result=analyze('Эт флууд? Игрок К отправил в один публичный игровой чат три одинаковых сообщения за сорок секунд.');
 assert.ok(result.episodes.some(e=>e.actor==='Игрок К'&&has(e,'2.2')&&e.status==='violation'));
 assert.equal(result.questions.length,0);
});
test('H5. Empty request for permission cannot establish that an action was allowed',()=>{
 const result=analyze('Можно ли так по правилам? Мой знакомый говорит, что можно, но сомневаюсь.');
 assert.ok(result.episodes.every(e=>e.status==='insufficient'));
 assert.ok(result.questions.length>0);
 assert.equal(result.sanctions.length,0);
});
test('H6. A reply in retaliation and the initial property dispute remain separate',()=>{
 const result=analyze('Игрок А вломился в мой сундук и стащил вещи без разрешения. Я в ответ намеренно оскорбил его в общем чате.');
 assert.ok(result.episodes.some(e=>e.actor==='Игрок А'&&has(e,'4.1')));
 assert.ok(result.episodes.some(e=>e.actor==='Рассказчик'&&has(e,'2.1')));
});

test('Explicit Floodgate handle and quoted questions survive sentence segmentation',()=>{
 const parts=splitDialogue({message:'Игрок .silent_Moon123 забрал вещи. Я в ответ написал «Зачем? Это мои вещи!».'});
 assert.deepEqual(parts.map(s=>s.actor),['Игрок .silent_Moon123','Рассказчик']);
 assert.match(parts[1].part,/«Зачем\? Это мои вещи!»/u);
});
test('Follow-up requests for detail retain distinct actors and clause references',()=>{
 const m='Игрок А украл вещи. Я в ответ унижал его в чате.';
 const result=analyze(m);
 const parts=splitDialogue({message:'Объясни подробнее',history:[{message:m,result}]});
 assert.deepEqual(parts.map(p=>p.actor),result.episodes.map(e=>e.actor));
 assert.deepEqual(parts.map(p=>p.carry),result.episodes.map(e=>e.sources.slice(0,1).map(s=>s.number)));
});
test('A named speaker precedes both the direct quotation and its named addressee',()=>{
 const m='Лис в игровом чате сказал «ты тупица», обращаясь к Фее с целью её унизить. Спустя день Фея умышленно забрала вещи из чужого сундука.';
 assert.deepEqual(splitDialogue({message:m}).map(e=>e.actor),['Лис','Фея']);
});
