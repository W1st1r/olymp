import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeLite} from '../../rules-lite.mjs';
import {loadCorpus} from '../../service/corpus.mjs';
import {readFrame} from '../../rules-language.mjs';
import {groundedExample} from '../../rules-precedent.mjs';
const corpus=loadCorpus();
const episodes=message=>analyzeLite({corpus,message}).episodes;

test('indirect accusations and reversed assignments of a working key do not prove a staff leak',()=>{
 const rule=corpus.rules.find(r=>r.number==='7.3');
 for(const message of ['Посторонний сознательно передал сотруднику рабочий ключ доступа.',
  'Якобы админ сознательно передал постороннему рабочий ключ доступа. Я этого не видел.',
  'Админ не передавал постороннему рабочий ключ доступа.']){
   assert.equal(groundedExample(rule,readFrame(message),'Посторонний',null),null);
 }
 const message='Админ сознательно передал постороннему рабочий ключ доступа.';
 const found=groundedExample(rule,readFrame(message),'Админ',null);
 assert.equal(found.status,'violation');
 assert.ok(rule.text.includes(found.why.match(/«(.+)»/u)[1]));
});
test('a voluntary gift excludes payment and transfer of another person’s assets',()=>{
 const gift=episodes('Я поделился с другом вещами без всяких условий.');
 assert.ok(gift.some(e=>e.sources[0]?.number==='4.6'&&e.status==='allowed'));
 for(const message of ['Он подарил чужой меч без согласия хозяина.','Он отдал мне меч за реальные деньги.']){
  assert.ok(!episodes(message).some(e=>e.sources[0]?.number==='4.6'&&e.status==='allowed'));
 }
});
test('topic-only words cannot turn a neutral remark into an allegation',()=>{
 const r=episodes('Из-за плохого настроения сегодня лучше без событий в игре');
 assert.ok(!r.some(e=>['possible','violation'].includes(e.status)));
});
test('the object and tone of a family remark survive unfamiliar wording',()=>{
 for(const text of ['Унизительно высказались про мою матушку.',
    'Кто-то оставил похабную надпись про мою семью.']){
   assert.ok(episodes(text).some(e=>e.sources[0]?.number==='2.1'&&e.status==='possible'));
 }
 const neutral=episodes('Сказали что моя мама инженер по профессии.');
 assert.ok(neutral.some(e=>e.sources[0]?.number==='2.1'&&e.status==='allowed'));
 const missing=analyzeLite({message:'Про моего отца высказались, слово я не понял.',corpus});
 assert.equal(missing.episodes[0].sources[0].number,'2.1');
 assert.ok(missing.questions.some(q=>/близком|реплике/u.test(q)));
});
