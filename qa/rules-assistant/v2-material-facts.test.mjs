import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeLite,decision} from '../../rules-lite.mjs';
import {prepareJob,applyAnswer} from '../../local-model-prompt.mjs';
import {readFrame} from '../../rules-language.mjs';
import {verifyMaterialFacts} from '../../material-facts.mjs';
import {loadCorpus} from '../../service/corpus.mjs';

const corpus=loadCorpus();
// Authored and frozen before implementation. 'possible' requires a relevant rule.
const cases=[
  ["2.5", "possible", "Кит написал лично мне «прибью». О человеке в настоящей жизни он говорил или о матче — не берусь утверждать."],
  ["2.5", "violation", "Кит написал лично мне, что после игры найдёт меня у дома и сломает мне челюсть. Назвал наш настоящий двор."],
  ["2.5", "possible", "Соперник грозился избить меня. Я думал, что это в реальной жизни, а сейчас не знаю, имел ли он в виду только аватар."],
  ["2.5", "violation", "После раунда соперник прямо сказал мне, что изобьёт меня в реальном городе. Не знаю, видел ли это модератор."],
  ["2.5", "allowed", "В разрешённой дуэли сказал «убью в этом раунде». За пределами игры никому физическим вредом не грозил, речь только о персонаже."],
  ["2.5", "possible", "Он требовал монеты. Что произойдёт при отказе, не сказал; мысль о разглашении телефона пришла мне самому."],
  ["2.5", "violation", "С меня потребовали монеты, иначе обещали выложить мою личную переписку и мой реальный адрес."],
  ["2.5", "possible", "Игрок попросил меня молчать, но не угрожал распространением адреса. Могло ли это быть шантажом?"],
  ["7.2", "allowed", "По записанной заявке модератор открыл режим наблюдения, осмотрел место и вышел. Ни для себя, ни для своей команды выгоды не извлёк."],
  ["7.2", "violation", "В личном матче модератор включил служебный полёт ради победы своего клана и с воздуха атаковал соперников."],
  ["7.2", "possible", "Модератор осматривал сундук служебным инструментом. Получил ли выгоду его клан, я не знаю."],
  ["7.2", "allowed", "Для проверки по зафиксированному поручению админ использовал служебную телепортацию. Его друзья ничего из вещей не получили, себе он тоже ничего не взял."],
  ["7.2", "possible", "Сотрудник был в Creative при споре на турнире. Никто не утверждает, что он вмешался в бой или использовал это для победы."],
  ["7.2", "violation", "Сотрудник в служебном креативе изготовил броню и выдал её своему клану для осады. Себе при этом ничего не оставил."],
  ["7.2", "possible", "Я предполагал, что сотрудник получил личную выгоду через служебную телепортацию. Кто в действительности получил предметы, мы не видели."],
  ["7.2", "allowed", "Куратор лично, по открытой заявке, наблюдал за турниром в режиме наблюдения. Преимущества ни одному клану он не передавал и сам ничего не получил."]
];

for(const [number,expected,message] of cases){
  test(number+' '+expected+' — '+message,()=>{
    const rule=corpus.rules.find(r=>r.number===number);
    const frame=readFrame(message,message);
    const supported=decision(rule,message,message,'Участник',false,frame);
    assert.equal(supported?.status,expected);
    const challenge=verifyMaterialFacts(rule,frame,'Участник',{status:'violation',why:'Предварительное предположение.'});
    assert.equal(challenge.status,expected);
    assert.equal(challenge.sanctions,expected==='violation');
  });
}

// Exercise generated-choice validation with fixed selections; model weights are
// deliberately absent here. The same material facts must survive a new candidate.
for(const index of [2,3,4,6,8,9,10,11,12,13,14]){
  const [number,expected,message]=cases[index];
  test('fast and local selection validation '+(index+1),()=>{
    const lite=analyzeLite({message,corpus});
    assert.equal(lite.episodes[0].sources[0]?.number,number);
    assert.equal(lite.episodes[0].status,expected);
    const missingSource={...lite,episodes:[{...lite.episodes[0],sources:[],reason:'lexical',status:'insufficient'}],sanctions:[]};
    const job=prepareJob({message,corpus,evidence:missingSource});
    const entry=job.entries[0];
    const choice=entry.options.findIndex(row=>row.number===number);
    assert.ok(choice>=0,'The route must offer the selected rule');
    const sampled={selections:[{index:0,choice,kind:0}],discoveries:entry.open?[{index:0,id:null}]:[]};
    const result=applyAnswer(sampled,job,missingSource,corpus);
    assert.equal(result.episodes[0].sources[0]?.number,number);
    assert.equal(result.episodes[0].status,expected);
    if(expected!=='violation')assert.equal(result.sanctions.length,0);
  });
}
test('only the speaker’s act, the identified beneficiary and the claimed realm can complete a rule',()=>{
  const unrelated=[
    ['2.5','Он пригрозил лично мне, что убьёт персонажа. В реальной жизни мы просто живём на одной улице.'],
    ['2.5','Он прямо угрожал избить меня в жизни, но я не знаю, в реальной ли жизни или только на сервере.'],
    ['7.2','Сотрудник включил режим наблюдения. Другой игрок взял себе предмет и передал его своему клану.'],
    ['7.2','Модератор применил служебный инструмент. Его клан получил личную выгоду?'],
    ['7.2','Сотрудник ради победы включил служебный полёт, но не стал его использовать и ничего не получил.']
  ];
  for(const [number,message] of unrelated){
    const assessed=verifyMaterialFacts({number},readFrame(message,message),'Участник',{status:'violation'});
    assert.equal(assessed.status,'possible');
    assert.equal(assessed.sanctions,false);
  }
});
test('unreviewed clauses, other rules and empty hypotheses are untouched',()=>{
  const frame=readFrame(cases[0][2],cases[0][2]);
  const assessment={status:'possible'};
  for(const rule of [{number:'2.6'},{number:'7.2',reviewed:false}])assert.equal(verifyMaterialFacts(rule,frame,'Участник',assessment),assessment);
  assert.equal(verifyMaterialFacts({number:'2.5'},frame,'Участник',null),null);
});
