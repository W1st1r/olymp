import test from 'node:test';
import assert from 'node:assert/strict';
import { assessWorld } from '../../rules-world.mjs';
import { loadCorpus } from '../../service/corpus.mjs';
import { loadArchive } from '../../service/archive.mjs';
const current = loadCorpus();
function assess(number, message, corpus=current) {
  const text=message.toLowerCase().replaceAll('ё','е');
  return assessWorld({number, text, rule:corpus.rules.find(rule=>rule.number===number)});
}

test('явное разрешение, неизвестная принадлежность и присвоение дают разные выводы', () => {
  assert.equal(assess('4.1','Из сундука я взял слиток. Хозяин разрешил это заранее.').status,'allowed');
  assert.equal(assess('4.1','Я взял слиток. Не знаю, общий это сундук или нет.').status,'possible');
  assert.equal(assess('4.1','Я специально взял его вещи из чужого дома без согласия хозяина.').status,'violation');
  assert.notEqual(assess('4.1','На даче нашёл чужой сундук. Можно брать?').status,'allowed');
  assert.notEqual(assess('4.1','Владелец не разрешил брать. Я специально взял его вещи.').status,'allowed');
  assert.equal(assess('4.1','Попался чужой сундук в осаде. Можно ли взять вещи без согласия?').sanctions,false);
});

test('количество без прочих признаков крупного ущерба не подтверждает специальный состав', () => {
  const message = count => `Я намеренно без разрешения уничтожил ${count} разных построенных хозяином блоков его дома за один раз.`;
  assert.equal(assess('4.10',message(128)).status,'violation');
  for (const count of ['127','до 128','менее 200']) assert.notEqual(assess('4.10',message(count)).status,'violation');
  assert.notEqual(assess('4.10',message('128').replace('намеренно ', '')).status,'violation');
  assert.notEqual(assess('4.10',message('128').replace('за один раз','в разных эпизодах')).status,'violation');
});

test('назначение мирной телепортации, обозначение зоны и причина выхода из боя', () => {
  assert.equal(assess('4.2','Была мирная телепортация. Игрок намеренно запер гостя в ловушке для убийства.').status,'violation');
  assert.equal(assess('4.2','Мы согласились на бой и на место телепорта.').status,'allowed');
  assert.equal(assess('5.4','Я специально толкнул игрока в лаву в заранее обозначенной мирной зоне.').status,'violation');
  assert.equal(assess('5.4','Я пока не знаю, обозначена ли территория как мирная. Он меня ударил.').status,'possible');
  assert.equal(assess('5.1','В бою случайно пропал интернет.').status,'allowed');
});

test('до публикации, по опубликованным условиям осады и без установления состава', () => {
  const q='Можно забрать вещи из его хранилища во время осады?';
  assert.match(assess('9.14',q,loadArchive('1.1-pre-beta')).why,/будущая механика/);
  assert.match(assess('9.14',q,current).why,/грабёж отключён/);
  assert.equal(assess('9.14','Во время осады встретились зарегистрированные противники внутри осаждённой крепости. Был только удар мечом.').status,'allowed');
  assert.notEqual(assess('9.14','Клан вчера устно объявил войну. Я сегодня ударил кого-то у базы.').status,'allowed');
});

test('уточнённое разрешение относится к получателю и только к согласованному объёму', () => {
  const first='Игрок Б взял мои вещи из моего сундука без разрешения.';
  const corrected=(text,actor='Игрок Б')=>assessWorld({number:'4.1', actor,
    text:text.toLowerCase(), context:(first+' '+text).toLowerCase(), rule:current.rules.find(r=>r.number==='4.1')});
  assert.equal(corrected('Поправка: я дал игроку Б разрешение заранее, и он взял только согласованные вещи.').status,'allowed');
  assert.notEqual(corrected('Я дал игроку А разрешение заранее.').status,'allowed');
  assert.notEqual(corrected('Поправка: я не дал игроку Б разрешение.').status,'allowed');
  assert.notEqual(corrected('Хозяин разрешил только на осмотр сундука.').status,'allowed');
  assert.notEqual(assess('4.1','Хозяин разрешил взять до пяти слитков. Он взял семь.').status,'allowed');
  assert.notEqual(assess('4.1','Хозяин разрешил взять до пяти слитков. Он взял слитки.').status,'allowed');
});

test('мирная ловушка сохраняет контекст соседнего предложения без переноса вины на гостя', ()=>{
  const part='пригласивший сознательно завел меня в ловушку для убийства; про бой до телепорта речи не было.';
  const input={number:'4.2', rule:current.rules.find(r=>r.number==='4.2'), text:part, actor:'Пригласивший'};
  assert.equal(assessWorld({...input, context:'я согласился на мирную телепортацию для показа дома. '+part}).status,'violation');
  assert.notEqual(assessWorld({...input, context:part}).status,'violation');
});

test('неподтверждённая принадлежность, добровольная арена и устная декларация войны', () => {
  const disputed=assess('4.1','Он якобы забрал доски; принадлежность оспаривается.');
  assert.equal(disputed.status,'insufficient');
  assert.equal(disputed.sanctions,false);
  assert.equal(assess('9.10','Мы согласились на бой на арене и обменялись обычными ударами.').status,'allowed');
  const outside=assess('9.10','Мы согласились на бой на арене, однако обычный удар я нанес за пределами арены.');
  assert.notEqual(outside?.status,'allowed');
  const war=assess('9.14','Клан лишь сказал, что объявил войну. Можно опустошить наш закрытый склад?');
  assert.match(war.why,/не запускает осаду/);
  assert.equal(war.sanctions,false);
});
