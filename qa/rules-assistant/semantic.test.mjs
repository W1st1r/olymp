import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {indexFile,loadIndex,quantize,rankVector} from '../../semantic-index.mjs';
import {verifySemanticIndexes} from '../../semantic-build.mjs';
import {SEMANTIC_INFO,prepareSemantic,semanticCandidates} from '../../semantic-search.mjs';

const corpus=JSON.parse(readFileSync(new URL('../../docs/rules/ai/corpus.json',import.meta.url)));
test('consent precedes construction of a worker, including on unsupported devices',async()=>{
  await assert.rejects(prepareSemantic({consent:false}),{code:'consent_required'});
  await assert.rejects(semanticCandidates({message:'локальный вопрос',corpus}),{code:'not_ready'});
  assert.equal(SEMANTIC_INFO.modelBytes,135138691);
});
test('current and historical editions have a complete checked index, never borrowed across revisions',()=>{
  verifySemanticIndexes();
  const asset=JSON.parse(readFileSync(new URL('../../docs/rules/'+indexFile(corpus.revision),import.meta.url)));
  assert.throws(()=>loadIndex(asset,{...corpus,revision:'a'.repeat(64)}),/semantic_index/);
  assert.throws(()=>loadIndex({...asset,numbers:['invented',...asset.numbers]},corpus),/semantic_index/);
  assert.throws(()=>indexFile('../wrong'),/semantic_index/);
});
test('identical passage has highest cosine, deduplicated and bounded to the edition',()=>{
  const asset=JSON.parse(readFileSync(new URL('../../docs/rules/'+indexFile(corpus.revision),import.meta.url)));
  const index=loadIndex(asset,corpus);
  const query=index.vectors.slice(0,384);
  const ranked=rankVector(query,index,1000);
  assert.equal(ranked.length,20);
  assert.equal(ranked[0].number,index.numbers[0]);
  assert.ok(Math.abs(ranked[0].score-1)<1e-5);
  assert.equal(new Set(ranked.map(x=>x.number)).size,20);
  assert.throws(()=>quantize([NaN]),/semantic_vector/);
  assert.throws(()=>rankVector(new Float32Array(384),index),/semantic_vector/);
});
test('cache eviction during tokenizer/weight staging keeps verified inputs available for this inference',async()=>{
  const {openModelCache}=await import('../../local-model-cache.mjs');
  const base='https://example.invalid/fixed/';
  const files=[['tokenizer.json',4,'tok'],['model.onnx',4,'net']];
  // Model WebKit private storage evicting the previous entry on every write.
  const disk=new Map();
  const cache=await openModelCache(()=>({open:async()=>({put:async(k,r)=>{disk.clear();disk.set(k,r);},
    match:async k=>disk.get(k)?.clone()})}),{base,files,cacheKey:'example'});
  for (const [name,,digest] of files) await cache.putVerified(base+name,new Uint8Array([1,2,3,4]),digest);
  await cache.checkPersistence();
  assert.equal(cache.sessionOnly,true);
  for (const [name] of files) assert.deepEqual(new Uint8Array(await(await cache.match(base+name)).arrayBuffer()),new Uint8Array([1,2,3,4]));
  cache.releaseStaging();
  assert.equal(await cache.match(base+'tokenizer.json'),undefined);
});
