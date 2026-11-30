import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCorpus} from '../../service/corpus.mjs';
import {readFrame} from '../../rules-language.mjs';
import {worldTopics,qualifyWorldFrame} from '../../world-frames.mjs';

const rules=new Map(loadCorpus().rules.map(r=>[r.number,r]));
function evaluate(number,text,rule=rules.get(number)){
 const frame=readFrame(text);
 return qualifyWorldFrame(number,frame,'Игрок',rule);
}
test('gameplay evidence differs from performance, denial and standard controls',()=>{
 const n='3.1';
 assert.equal(evaluate(n,'Я на арене запустил сторонний клиент с автонаведением на противника.').status,'violation');
 assert.equal(evaluate(n,'Он выиграл duel, кажется читер; видно только результат боя.').status,'insufficient');
 assert.notEqual(evaluate(n,'Ни я, ни мой друг не включали клиент с автонаведением на соперника.')?.status,'violation');
 assert.equal(evaluate(n,'На Bedrock удерживаю штатную кнопку атаки.').status,'allowed');
 assert.equal(evaluate('3.2','Изучал карту доступной поверхности, показывал только поверхность; это интерфейсная миникарта.').status,'allowed');
 assert.equal(evaluate('3.2','Я использовал ESP, чтобы замечать закрытые сундуки за непрозрачными блоками.').status,'violation');
 assert.equal(evaluate('3.3','Подключил автокликер, он фармил за меня, пока я спал.').status,'violation');
 assert.notEqual(evaluate('3.3','Я играю без автокликера. Контроллер сам не бьёт противника.')?.status,'violation');
});
test('knowledge of a duplicate, continued transfer, and prompt private reporting are separate',()=>{
 const n='3.4';
 assert.equal(evaluate(n,'После бага возникла копия; зная о копии, я продал её на рынке.').status,'violation');
 assert.equal(evaluate(n,'Дали копию кирки, я не знал, что её получили через баг.').status,'allowed');
 assert.equal(evaluate(n,'Получил копию, но не знал о её происхождении.').status,'allowed');
 assert.equal(evaluate(n,'Обнаружила дюп, сразу остановилась и сообщила команде приватно.').status,'allowed');
 assert.notEqual(evaluate(n,'После сбоя появилась копия, продавец не использовал её снова.')?.status,'violation');
});
test('deal requires agreement and knowing misrepresentation; observations alone do not suffice',()=>{
 const n='4.5';
 assert.equal(evaluate(n,'Мы согласовали поставку, покупатель заплатил, я намеренно подменил товар на другой.').status,'violation');
 assert.notEqual(evaluate(n,'Я оплатила заказ, продавец исчез. Развод? Пока неизвестно, получена ли оплата.')?.status,'violation');
 assert.equal(evaluate(n,'Торговались о цене и не договорились, ничего никто не оплатил.').status,'allowed');
 assert.notEqual(evaluate(n,'Если бы я подменил товар в подтверждённой сделке, что будет?')?.status,'violation');
 assert.equal(evaluate('4.6','Конкурс для игроков бесплатный, приз оплатил организатор.').status,'allowed');
});
test('access to an object and an intention to take it without permission are separate',()=>{
 assert.equal(evaluate('4.1','Я специально без разрешения владельца разобрал стену чужого дома.').status,'violation');
 assert.notEqual(evaluate('4.1','Я не разбирал стену чужого дома, хотя никто не давал мне согласия.')?.status,'violation');
 assert.equal(evaluate('4.2','Специально замуровал единственный выход из чужой усадьбы.').status,'violation');
 assert.equal(evaluate('4.9','Оформил приват на свободную землю в ничейном лесу.').status,'allowed');
 assert.equal(evaluate('4.10','Намеренно без спроса разобрал 129 разных искусственных блоков чужого дома за один эпизод.').status,'violation');
 assert.notEqual(evaluate('4.10','За один эпизод я случайно сломал 130 разных поставленных блоков чужого дома.')?.status,'violation');
 assert.notEqual(evaluate('4.10','Уверены только в количестве: сотни блоков. Предположение о вреде умышленном.')?.status,'violation');
});
test('authorized arena and location, time and roster of siege are checked independently',()=>{
 assert.equal(evaluate('9.10','Мы оба добровольно сражались внутри общей PvP-арены.').status,'allowed');
 assert.notEqual(evaluate('9.10','Оба добровольно покинули площадку и дерёмся вне арены.')?.status,'allowed');
 assert.equal(evaluate('9.14','В активной осаде зарегистрированные бойцы противоборствующих сторон сражались внутри крепости.').status,'allowed');
 assert.notEqual(evaluate('9.14','Мы члены одного клана и после окончания осады за воротами крепости напали на врага.')?.status,'allowed');
 assert.equal(evaluate('5.4','Я намеренно сбросил игрока в лаву в заранее помеченной мирной зоне.')?.status,'violation');
 assert.notEqual(evaluate('5.4','Чел убил меня у дома; я не знаю, помечена ли зона как мирная.')?.status,'violation');
});
test('mechanics and exceptions follow the selected publication, including archive',()=>{
 const s='Что разрешено атакующим касательно поддерживаемой двери во время осады?';
 assert.match(evaluate('9.14',s).why,/clan breach/);
 assert.equal(evaluate('9.14',s,{text:'Это условие осады в будущем выпуске.'}),null);
 assert.equal(evaluate('9.12','Какой из участников клана получает доступ к складу?',{text:'Состав ещё не опубликован.'}),null);
});
test('unrelated words do not create war or attack frames',()=>{
 for(const text of ['Я надел свою броню.','Я расстроен проигрышем.'])
  assert(!worldTopics(readFrame(text)).some(n=>['5.4','9.14'].includes(n)));
 assert(!worldTopics(readFrame('Хочу досадить соседу.')).includes('9.14'));
});
