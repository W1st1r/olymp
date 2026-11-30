import test from 'node:test';
import assert from 'node:assert/strict';
import {readFrame} from '../../rules-language.mjs';
import {procedureTopics,qualifyProcedureFrame} from '../../procedure-frames.mjs';

function read(number, text) {
  const frame=readFrame(text);
  assert.ok(procedureTopics(frame).includes(number),number+' · '+text);
  return qualifyProcedureFrame(number,frame,'Участник');
}

test('flood keeps counts, recipient, public channel and timing together',()=>{
  assert.equal(read('2.2','В локальном публичном чате три одинаковых сообщения за одну минуту были от меня.').status,'violation');
  assert.notEqual(read('2.2','В локальном публичном чате три одинаковых сообщения за 61 секунду были от меня.')?.status,'violation');
  assert.notEqual(read('2.2','Три одинаковых сообщения за 30 секунд были распределены по двум разным чатам.')?.status,'violation');
  assert.equal(read('2.2','В общем чате за 10 секунд игрок отправил шесть отдельных стикеров.').status,'violation');
  assert.notEqual(read('2.2','В общем чате за 11 секунд игрок отправил шесть отдельных стикеров.')?.status,'violation');
  assert.notEqual(read('2.2','За десять секунд в общем чате в одном сообщении отметил шесть разных игроков. Это флуд?')?.status,'violation');
  assert.equal(read('2.2','В общем чате за 30 секунд трижды без причины пинговал одного новичка.').status,'violation');
  assert.notEqual(read('2.2','В общем чате за 30 секунд трижды пинговал разных новичков.')?.status,'violation');
});

test('harassment permits reporting and one-off contact, does not pool unrelated authors',()=>{
  assert.equal(read('2.4','Мне пришлось прямо попросить оставить меня в покое. После просьбы он трижды намеренно унижал меня за сутки.').status,'violation');
  assert.notEqual(read('2.4','Трижды за двое суток один и тот же игрок специально унижал меня после просьбы прекратить.')?.status,'violation');
  assert.notEqual(read('2.4','За сутки пять унизительных обращений в мой адрес, но все от разных людей.')?.status,'violation');
  assert.equal(read('2.4','Одно обращение и после него он больше не писал. Это травля?').status,'allowed');
});

test('blackmail requires a demand and leverage, and distinguishes an actual threat from a character',()=>{
  assert.equal(read('2.5','Он потребовал отдать деньги, иначе разошлёт мой домашний адрес.').status,'violation');
  assert.notEqual(read('2.5','По слухам он потребовал отдать деньги, иначе разошлёт чей-то домашний адрес.').status,'violation');
  assert.equal(read('2.5','Соперник угрожает убить только персонажа в разрешённом бою.').status,'allowed');
  assert.notEqual(read('2.5','Соперник угрожает. Не понял, имел ли он в виду персонажа или реального человека.').status,'violation');
});

test('special staff qualifications are conditional on relationship, authority and purpose',()=>{
  assert.equal(read('7.4','Админ потребовал перевод ему на карту за разбан.').status,'violation');
  assert.notEqual(read('7.4','Незнакомец потребовал перевод ему на карту за разбан.').status,'violation');
  assert.equal(read('7.5','Куратор знал, что не вправе повышать персонал, но все-таки назначил друга на должность.').status,'violation');
  assert.notEqual(read('7.5','Куратор назначил друга на должность. Я не знаю, имелись ли у него полномочия.')?.status,'violation');
  assert.equal(read('7.3','В общий чат сотрудник специально выложил закрытые материалы дела.').status,'violation');
  assert.equal(read('7.3','На вопрос о деле модератор ответил обезличенно.').status,'allowed');
  assert.equal(read('7.2','Служебным полётом сотрудник добыл для своего клана ресурсы.').status,'violation');
  assert.notEqual(read('7.2','Жалуются, что модератор забрал вещи из чужого сундука. Было ли зарегистрировано изъятие?')?.status,'violation');
  assert.equal(read('7.1','Сотрудник в обход правил назначил мут без доказательств.').status,'violation');
});

test('edition procedures answer the question without alleging misconduct or choosing a tier',()=>{
  for(const [number,query,essential] of [
   ['8.2','Без номера дела можно обжаловать мут?',/аккаунту и времени/u],
   ['8.3','В какой срок принимают апелляцию на мут?',/60 суток/u],
   ['8.4','Сколько ждать ответа на обращение после регистрации?',/72 час/u],
   ['8.5','Кто рассматривает апелляцию на STAFF?',/OWNER/u],
   ['8.6','Мут сразу выключится от обращения?',/не приостанавливает/u],
   ['1.11','Он опять так сделал, теперь автоматически третья ступень?',/уведомление/u]
  ]) {
    const d=read(number,query);assert.equal(d.status,'information');assert.match(d.why,essential);assert.equal(d.sanctions,false);
  }
});

test('external invitation separates public advertising, solicitations and answering a question',()=>{
  assert.equal(read('2.3','В публичном чате без разрешения дал ссылку и позвал на чужой сервер.').status,'violation');
  assert.equal(read('2.3','В ответ на вопрос я назвал другую игру без всякого приглашения.').status,'allowed');
  assert.equal(read('2.3','Трём игрокам за сутки разослал в личку без согласия приглашение со ссылкой на чужой сервер.').status,'violation');
  assert.equal(read('2.3','Ссылку на чужой сервер прислали в личку, зовут поиграть.').status,'possible');
});

test('public player names and voluntarily private evidence are not public disclosure',()=>{
  assert.equal(read('2.6','Участник в общий чат опубликовал чужой телефон без разрешения.').status,'violation');
  assert.equal(read('2.6','Назвал только обычный игровой ник и публичную роль, ничего частного не называл.').status,'allowed');
  assert.notEqual(read('2.6','Игрок выложил мой контакт, но мне неясно, было ли согласие на публикацию.')?.status,'violation');
});

test('jail calculation keeps offline hours distinct from confirmed minutes and preserves a reset boundary',()=>{
  const result=read('1.8','Мне выписали 45 минут джайла. После 12 минут онлайн я вышел на целый день и потом вошёл.');
  assert.match(result.why,/33 минут/u);
  const reset=read('1.12','Когда сброс повторности после окончания срока?');
  assert.match(reset.why,/60 полных суток/u);assert.match(reset.why,/первая ступень/u);
  const grouping=read('1.14','Можно ли сложить две санкции за один эпизод?');
  assert.match(grouping.why,/одну основную санкцию/u);
});

test('the complete lite path keeps multi-person counts out of sanctions',async()=>{
  const {analyzeLite}=await import('../../rules-lite.mjs');
  const {loadCorpus}=await import('../../service/corpus.mjs');
  const corpus=loadCorpus();
  for(const message of [
    'В общем чате шесть упоминаний разных участников в одном сообщении за 8 секунд. Других сообщений не было.',
    'Два человека в сумме отправили три одинаковых публикации за минуту в общем чате. Не знаю, какая принадлежит кому.'
  ]) {
    const response=analyzeLite({message,corpus});
    assert.equal(response.episodes[0].sources[0].number,'2.2');
    assert.notEqual(response.episodes[0].status,'violation');
    assert.deepEqual(response.sanctions,[]);
  }
});
