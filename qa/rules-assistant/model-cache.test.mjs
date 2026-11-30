import assert from 'node:assert/strict';
import test from 'node:test';
import { openModelCache } from '../../local-model-cache.mjs';
import { base, files } from '../../local-model-files.mjs';

const [name,size,digest]=files[0];
const url=base+name;
const verified=new Uint8Array(size);
const other=files[1];

function disk(put) {
  const entries=new Map();
  return ()=>({open:async()=>({
    match:async k=>entries.get(k)?.clone(),
    put:async(k,r)=>{if(put)await put(k,r);entries.set(k,r);}
  })});
}

test('successful disk write remains available after RAM staging release',async()=>{
  const cache=await openModelCache(disk());
  await cache.putVerified(url,verified,digest);
  cache.releaseStaging();
  assert.equal(cache.sessionOnly,false);
  const hit=await cache.match(url);
  assert.equal(hit.headers.get('X-OLYMP-SHA256'),digest);
  assert.equal((await hit.arrayBuffer()).byteLength,size);
});

test('Chromium private Cache.put UnknownError switches writes to bounded startup memory',async()=>{
  let attempts=0;
  const cache=await openModelCache(disk(()=>{attempts++;throw new DOMException('Internal failure','UnknownError');}));
  await cache.putVerified(url,verified,digest);
  await cache.putVerified(base+other[0],new Uint8Array(other[1]),other[2]);
  assert.equal(cache.sessionOnly,true);
  assert.equal(attempts,1);
  assert.deepEqual(new Uint8Array(await (await cache.match(url)).arrayBuffer()),verified);
  await assert.rejects(cache.putVerified(base+'unknown',verified,digest),/integrity/);
  await assert.rejects(cache.putVerified(url,new Uint8Array(size+1),digest),/integrity/);
  await assert.rejects(cache.putVerified(url,verified,'wrong-digest'),/integrity/);
  cache.releaseStaging();
  assert.equal(await cache.match(url),undefined);
});

test('disabled storage is optional; unrelated errors stay failures',async()=>{
  const cache=await openModelCache(()=>{throw new DOMException('Disabled','SecurityError');});
  await cache.putVerified(url,verified,digest);
  assert.equal((await cache.match(url)).headers.get('Content-Length'),String(size));
  await assert.rejects(openModelCache(()=>{throw new TypeError('wrong implementation');}),TypeError);
});
