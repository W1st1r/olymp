import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCorpus } from '../../service/corpus.mjs';
import { readGold, scoreTurn, summarize } from './v2-gold.mjs';

const corpus=loadCorpus();
const source=number=>{
  const {id,title,text,url}=corpus.rules.find(r=>r.number===number);
  return {id,number,title,text,url};
};
const event=(number,status,actor='Собеседник')=>({actor,status,action:'Обращение к человеку',explanation:'Оскорбление родственника на площадке проекта.',missing:[],sources:number?[source(number)]:[]});
const answer=(...episodes)=>({summary:'По описанию это оскорбление родственника.',episodes,questions:['Где это произошло — в игре или в официальной группе?'],sanctions:[],nextSteps:[]});
const owner=readGold('dev')[0].turns[0];

test('independent gold fixtures exist in the actual book; ten required utterances and multi-episode cases',()=>{
  const all=readGold();
  assert.equal(all.length,216);
  assert.equal(all.reduce((sum,c)=>sum+c.turns.length,0),226);
  assert.equal(all.slice(0,9).flatMap(c=>c.turns).length,10);
  const messages=all.flatMap(c=>c.turns.map(t=>t.message.normalize('NFKC').trim().toLowerCase()));
  assert.ok(new Set(messages).size>=messages.length-3,'Allow explicitly supplied utterances with only punctuation changed');
  for(const c of all)for(const t of c.turns)for(const e of t.expected)for(const n of e.numbers)assert.ok(corpus.rules.some(r=>r.number===n),n);
  assert.ok(readGold('holdout').some(c=>c.turns.length>1));
  assert.ok(all.some(c=>c.turns.some(t=>t.expected.length>=4)));
});
test('correct checked possible case; unjustified insufficiency loses detection recall',()=>{
  const right=scoreTurn(owner,answer(event('2.1','possible')),corpus);
  assert.equal(right.pass,true,right.issues.join(','));
  const wrong=scoreTurn(owner,answer(event('2.1','insufficient')),corpus);
  assert.equal(wrong.pass,false);
  assert.deepEqual(wrong.detection,{tp:0,fp:0,fn:1});
  assert.equal(wrong.unjustifiedInsufficient,1);
  assert.equal(scoreTurn(owner,answer(event(null,'insufficient')),corpus).unjustifiedInsufficient,1);
});
test('related reading does not substitute for a correct principal rule and an extra finding reduces precision',()=>{
  const unrelated=event('2.2','possible');
  unrelated.sources.push(source('2.1'));
  assert.deepEqual(scoreTurn(owner,answer(unrelated),corpus).primary,{tp:0,fp:1,fn:1});
  const extra=scoreTurn(owner,answer(event('2.1','possible'),unrelated),corpus);
  assert.deepEqual(extra.primary,{tp:1,fp:1,fn:0});
  assert.equal(extra.exactClauses,false);
});
test('fabricated link, quote, sanction and free-text invented term fail independently',()=>{
  const changed=answer(event('2.1','possible'));
  changed.episodes[0].sources[0].url='https://irrelevant.invalid/';
  changed.episodes[0].explanation+=' Из кодекса: «Бан навсегда».';
  changed.episodes[0].quotation='Вымышленная нейросетевая цитата';
  changed.summary+=' Предусмотрен бан на 15 лет.';
  changed.sanctions.push({...source('2.1'),id:'invented'});
  const scored=scoreTurn(owner,changed,corpus);
  assert.deepEqual(scored.quotations,{correct:0,total:2});
  for(const error of ['citation','quote','sanction','prose-sanction'])assert.ok(scored.issues.includes(error),error);
});
test('asking again about the act, missing a specific unknown word, mixing authors or firm finding in a hard negative fails',()=>{
  const changed=answer(event('2.1','possible'));
  changed.questions.push('Что именно сделал участник?');
  assert.equal(scoreTurn(owner,changed,corpus).repeated,true);
  const unknown=readGold('dev').at(-1).turns[0];
  assert.ok(scoreTurn(unknown,answer(event(null,'insufficient')),corpus).issues.includes('unnamed-unknown-word'));
  const both=readGold('dev').find(c=>c.turns.some(t=>t.expected.some(e=>e.actor==='Лана'))).turns[0];
  const mixed=scoreTurn(both,answer(event('2.1','violation','Роман'),event('2.5','violation','Лана')),corpus);
  assert.ok(mixed.issues.includes('actor'));
  const negative=readGold('dev')[3].turns[0];
  assert.equal(scoreTurn(negative,answer(event('2.1','violation')),corpus).badFirm,1);
});
test('distribution aggregates sum TP/FP/FN before division, missing captures count as misses',()=>{
  const right=scoreTurn(owner,answer(event('2.1','possible')),corpus);
  const missing=scoreTurn(owner,undefined,corpus);
  const summary=summarize([{id:'one',...right,ms:3},{id:'two',...missing,ms:null}]);
  assert.equal(summary.allTurns.pct,50);
  assert.equal(summary.primaryClauses.recall,50);
  assert.equal(summary.primaryClauses.precision,100);
  assert.equal(summary.p95Ms,3);
});
test('informational status answers policy questions and cannot substitute for a judgement about an act',()=>{
  const t=readGold('dev').find(c=>c.turns[0].expected[0].numbers[0]==='8.1').turns[0];
  const info=answer(event('8.1','information'));
  info.summary='Подать обращение можно через /report или кнопку обжалования.';
  assert.equal(scoreTurn(t,info,corpus).pass,true);
  assert.equal(scoreTurn(owner,answer(event('2.1','information')),corpus).pass,false);
});
