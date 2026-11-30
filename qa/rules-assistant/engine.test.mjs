import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {analyzeSituation,dateInText,validateResult} from '../../rules-engine.js';
import {analyzeLite} from '../../rules-lite.mjs';
import {loadCorpus} from '../../service/corpus.mjs';
const corpus=loadCorpus();
const query={message:'Игрок А обозвал меня идиотом в общем чате.',revision:corpus.revision};
const code=name=>e=>e.code===name;

test('bounded published client projection uses only static paths and detects a change mid-dialogue',async t=>{
 const calls=[];
 let failed=false,stale=false;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const path=new URL(url).pathname.split('/').slice(-2).join('/');
  calls.push([path,opts.method,opts.body,new URL(url).search]);
  if(failed)return new Response('',{status:503});
  const data=JSON.parse(await readFile(new URL('../../docs/rules/'+path,import.meta.url)));
  if(stale&&path.endsWith('manifest.json'))data.current.revision='other';
  return Response.json(data);
 });
 const first=await analyzeSituation(query);
 assert.equal(first.result.episodes[0].sources[0].number,'2.1');
 assert.ok(calls.every(([p,m,b,s])=>['ai/archive-manifest.json','ai/corpus.json'].includes(p)&&!m&&!b&&!s));
 const follow={...query,message:'Как же подробнее?',history:[{message:query.message,result:first.result,sourceRevision:first.sourceRevision}]};
 failed=true;
 await assert.rejects(analyzeSituation(follow),code('rules_unavailable'));
 failed=false;stale=true;
 await assert.rejects(analyzeSituation(follow),code('revision_changed'));
});

test('limits and cancellation are enforced before loading a corpus',async()=>{
 await assert.rejects(analyzeSituation({...query,message:'а'.repeat(4001)}),code('invalid_request'));
 await assert.rejects(analyzeSituation({...query,history:Array(12).fill({})}),code('dialog_limit'));
 await assert.rejects(analyzeSituation({...query,signal:AbortSignal.abort()}),code('cancelled'));
 assert.equal(dateInText('24 ноября 2026 года'),'2026-11-24');
 assert.equal(dateInText('23.11.2026'),'2026-11-23');
});

test('unsupported quotes, unknown references and unlinked measures cannot reach the page',()=>{
 const good=analyzeLite({...query,corpus});
 assert.equal(validateResult(good,corpus),good);
 for(const change of [
  v=>v.episodes[0].sources[0].id='missing',
  v=>v.episodes[0].sources[0].url='https://example.invalid/',
  v=>v.episodes[0].sources[0].text+='Новая выдуманная фраза.',
  v=>v.sanctions.push(corpus.sanctions.find(s=>s.number==='4.10')),
  v=>v.sanctions[0].text='Любой срок',
  v=>v.episodes[0].status='allowed'
 ]) {
  const bad=structuredClone(good);change(bad);
  assert.throws(()=>validateResult(bad,corpus),code('invalid_response'));
 }
});

test('the example in the published input separates combat, items and speech with shared subject',()=>{
 const result=analyzeLite({corpus,message:'Игрок несколько раз убил меня возле базы, забрал вещи и начал оскорблять в чате. Что здесь нарушено?'});
 assert.deepEqual(result.episodes.map(e=>e.sources[0]?.number),['5.4','4.1','2.1']);
 assert.ok(result.episodes.every(e=>e.actor==='Игрок'&&e.status!=='violation'));
 assert.ok(result.questions.length>0&&result.questions.length<=3);
});

test('a date-only correction reassesses the previous story using only citations from the older edition',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  const path=new URL(url).pathname.slice(new URL('../../',import.meta.url).pathname.length);
  return Response.json(JSON.parse(await readFile(new URL('../../docs/rules/'+path,import.meta.url))));
 });
 const first=await analyzeSituation(query);
 const past=await analyzeSituation({...query,message:'Это было 24.11.2026.',eventDate:'2026-11-24T14:00:00+03:00',
  history:[{message:query.message,result:first.result,sourceRevision:first.sourceRevision}]});
 assert.notEqual(past.sourceRevision,first.sourceRevision);
 const ep=past.result.episodes[0];
 assert.equal(ep.sources[0].number,'2.1');
 assert.equal(ep.status,'violation');
 assert.ok(ep.sources.every(s=>s.url.includes('/archive/')));
 assert.match(past.editionNote,/пересмотрен/u);
});

test('losing the connection preserves a verified open edition; a new or changed edition still requires the site',async t=>{
 let offline=false;
 t.mock.method(globalThis,'fetch',async url=>{
  if(offline)throw new TypeError('connection lost');
  const path=new URL(url).pathname.slice(new URL('../../',import.meta.url).pathname.length);
  return Response.json(JSON.parse(await readFile(new URL('../../docs/rules/'+path,import.meta.url))));
 });
 const online=await analyzeSituation(query);
 offline=true;
 const local=await analyzeSituation(query);
 assert.deepEqual(local.result,online.result);
 assert.match(local.editionNote,/ранее загруженную/u);
 await assert.rejects(analyzeSituation({...query,revision:'other'}),code('rules_unavailable'));
});
