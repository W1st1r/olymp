import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeLite} from '../../rules-lite.mjs';
import {loadCorpus} from '../../service/corpus.mjs';
const corpus=loadCorpus();
function episodes(message){return analyzeLite({message,corpus}).episodes.map(e=>[e.sources[0]?.number,e.status,e.actor]);}
test('an observed sender remains distinct from the person counting messages',()=>{
 const outcome=episodes('Я насчитал у игрока Кедр в общем чате семь отдельных стикеров за девять секунд. Все семь отправил он.');
 assert.deepEqual(outcome,[['2.2','violation','Кедр']]);
 const observation=episodes('В общей теме я посчитал семь чужих сообщений за пять секунд. Сам ни разу ничего не отправил. За что мне мут за флуд?');
 assert.deepEqual(observation,[['2.2','allowed','Рассказчик']]);
});
test('one rate window needs one sender; a group total does not establish the threshold',()=>{
 const different=episodes('В общем чате набралось шесть сообщений за 8 секунд. Писали два участника, как поделились отправления — не знаю.');
 assert.equal(different[0][0],'2.2');assert.notEqual(different[0][1],'violation');
 const abuse=episodes('За день люди пять раз написали унижения в мой адрес. Установить, от кого какие сообщения, пока нельзя.');
 assert.equal(abuse[0][0],'2.4');assert.notEqual(abuse[0][1],'violation');
});
test('time and the request to stop are tied to later contacts',()=>{
 const after=episodes('Попросил Кита оставить меня в покое. За последующие 24 часа он три раза обозвал меня, каждый раз с нового сообщения.');
 assert.deepEqual(after[0].slice(0,2),['2.4','violation']);
 const before=episodes('Три адресных унижения за сутки я получил от того же игрока. Прекратить попросил после последнего, ещё один контакт не подтверждён.');
 assert.notEqual(before[0][1],'violation');
});
test('reviewing a decision or reporting a bribe does not execute the quoted action',()=>{
 assert.deepEqual(episodes('Сотрудник не изменял срок вручную. В журнале лишь прочитал чужой срок и сверил его с обязательной таблицей. Процедура соблюдена.')[0].slice(0,2),['7.1','allowed']);
 assert.deepEqual(episodes('Сотрудник лишь спросил в закрытом разборе, требовал ли кто-нибудь перевод за разбан. Сам денег никогда не просил.')[0].slice(0,2),['7.4','allowed']);
});
