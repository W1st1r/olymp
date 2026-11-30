import assert from 'node:assert/strict';
import test from 'node:test';
import { assessSocial, socialTerms } from '../../rules-social.mjs';
import { loadCorpus } from '../../service/corpus.mjs';

const corpus = loadCorpus();
function assess(number, text) {
  return assessSocial({number, text, rule:corpus.rules.find(r => r.number === number), context:text});
}

test('один меняющийся факт — окно повторов в публичном чате', () => {
  const report = seconds => 'В общем чате отправила 3 одинаковых сообщения за ' + seconds + ' секунд.';
  assert.equal(assess('2.2', report(60)).status, 'violation');
  assert.notEqual(assess('2.2', report(61)).status, 'violation');
  assert.equal(assess('2.2', report('пятьдесят девять')).status, 'violation');
  assert.notEqual(assess('2.2', report('шестьдесят один')).status, 'violation');
  assert.notEqual(assess('2.2', 'В общем чате не отправила 3 одинаковых сообщения за 50 секунд.').status, 'violation');
});

test('сомнение, отрицание и чужая прямая речь имеют различный результат', () => {
  const fact = 'Борис опубликовал в общем чате чужой закрытый номер телефона без согласия.';
  assert.equal(assess('2.6', fact).status, 'violation');
  assert.notEqual(assess('2.6', fact.replace('опубликовал', 'не опубликовал')).status, 'violation');
  assert.notEqual(assess('2.6', 'Не уверен, но ' + fact).status, 'violation');
  const text = 'Соня адресно обозвала Аню дурой. Аня её не оскорбляла, сообщение только процитировала в жалобе.';
  assert.equal(assess('2.1', text).status, 'violation');
  assert.notEqual(assess('2.1', 'Соня не обозвала Аню дурой.').status, 'violation');
});

test('в личной рекламе учитываются получатели и интервал', () => {
  const story = (n, window) => 'В личку отправил ' + n + ' разным игрокам непрошеное приглашение с адресом стороннего сервера ' + window + '.';
  assert.equal(assess('2.3', story('трем', 'за сутки')).status, 'violation');
  assert.notEqual(assess('2.3', story('двум', 'за сутки')).status, 'violation');
  assert.notEqual(assess('2.3', story('трем', 'за неделю')).status, 'violation');
});

test('намерение и возможность остаются существенными для служебных действий', () => {
  assert.equal(assess('7.2', 'Сотрудник служебным креативом добыл алмазные блоки для своего клана.').status, 'violation');
  assert.equal(assess('7.2', 'Сотрудник служебным креативом осмотрел место инцидента, зафиксировал действия в журнале.').status, 'allowed');
  assert.notEqual(assess('7.2', 'Сотрудник якобы служебным креативом добыл алмазные блоки для своего клана.').status, 'violation');
});

test('обычное слово «считать» и отрицание другого нарушения не являются сигналами', () => {
  assert.equal(RegExp(socialTerms['3.1'],'iu').test('считать'), false);
  assert.equal(RegExp(socialTerms['3.1'],'iu').test('читы'), true);
  assert.equal(assess('2.5', 'Адресно унизил участника без угроз.'), null);
});

test('остаток джайла выводится только при указанных сроке и подтверждённой камере', () => {
  assert.match(assess('1.8','Мне дали джайл на 45 минут, я отбыл 17 минут в камере, затем вышел.').why, /28 мин/);
  assert.doesNotMatch(assess('1.8','Мне дали джайл на 45 минут. Я отбыл 17 минут в неисправной камере.').why, /28 мин/);
});

test('после уточнения важны адресат и просьба прекратить личную шутку', () => {
  assert.equal(assess('2.1','Он ругался на собственную смерть, а не на меня.').status, 'allowed');
  assert.match(assess('2.1','Он называл меня дураком.').status,/possible|violation/);
  assert.equal(assess('2.1','Я незлобно пошутил, хотя друг просил прекратить.').status,'possible');
  assert.equal(assess('2.1','Мы оба согласились на шутку и подколы.').status,'allowed');
});

test('исправление адресата пересматривает вывод в диалоге', async () => {
  const {analyzeLite} = await import('../../rules-lite.mjs');
  const message = 'Игрок А обозвал меня идиотом в общем чате. Что говорит кодекс?';
  const result = analyzeLite({corpus, message});
  assert.ok(result.episodes.some(e => e.status === 'violation' && e.sources[0].number === '2.1'));
  const next = analyzeLite({corpus, message:'Я не так объяснил. Игрок А ругался на собственную смерть, а не на меня. Что изменилось?',history:[{message,result}]});
  assert.ok(next.episodes.some(e => e.status === 'allowed' && e.sources[0].number === '2.1'));
  assert.deepEqual(next.sanctions, []);
});
