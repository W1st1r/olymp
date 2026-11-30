import { base, files, modelId, revision, MODEL_INFO } from './local-model-files.mjs?v=9e1cd780d48a';
import { generateAnswer } from './local-model-prompt.mjs?v=9e1cd780d48a';

let generator;

function progress(id, phase, loaded, total) { self.postMessage({id, phase, loaded, total}); }

async function obtainAssets(id) {
  const cache = await caches.open(MODEL_INFO.cacheKey);
  const total = files.reduce((n,row) => n + row[1],0);
  let loaded = 0;
  for (const [name,size,expected] of files) {
    const url = base + name;
    const cached = await cache.match(url);
    if (cached?.headers.get('X-OLYMP-SHA256') === expected &&
        cached.headers.get('Content-Length') === String(size)) {
      loaded += size;
      progress(id, 'loading', loaded, total);
      continue;
    }
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && estimate.quota - estimate.usage < size) throw new Error('storage');
    const response = await fetch(url, {credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store'});
    if (!response.ok || !response.body) throw new Error('download');
    const data = new Uint8Array(size);
    let offset = 0;
    let previous = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        if (offset + part.value.length > size) { await reader.cancel(); throw new Error('integrity'); }
        data.set(part.value,offset);
        offset += part.value.length;
        if (offset - previous >= 1048576) {
          progress(id, 'loading', loaded + offset,total);
          previous = offset;
        }
      }
    } finally { reader.releaseLock(); }
    if (offset !== size) throw new Error('integrity');
    progress(id, 'verifying', loaded + size, total);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    if (Array.from(digest, x => x.toString(16).padStart(2,'0')).join('') !== expected) throw new Error('integrity');
    const headers = {'Content-Length':String(size),'X-OLYMP-SHA256':expected,'Content-Type':'application/octet-stream'};
    await cache.put(url, new Response(data, {headers}));
    loaded += size;
  }
  return cache;
}

async function prepare(id) {
  if (generator) return;
  const cache = await obtainAssets(id);
  progress(id,'starting',0,0);
  const { env, pipeline } = await import('./runtime/transformers.min.js');
  Object.assign(env, {allowLocalModels:false, allowRemoteModels:true, useCustomCache:true,
    useBrowserCache:false, useFSCache:false});
  // Transformer assets are read exclusively from the verified manifest.
  // Optional metadata absent from this release gets a 404, never a remote lookup.
  env.customCache = {
    async match(key) {
      const url = String(key);
      if (!url.startsWith(base)) return undefined;
      return cache.match(url);
    },
    async put() { throw new Error('integrity'); }
  };
  env.backends.onnx.wasm.numThreads = 1; // Pages does not require COOP/COEP.
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.wasmPaths = new URL('./runtime/', import.meta.url).href;
  // Even if the library tries a newly introduced optional file, never fetch
  // remote URLs after staging approved weights. WASM initialization is local.
  const originalFetch = self.fetch;
  self.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input), import.meta.url);
    if (!url.href.startsWith(new URL('./runtime/', import.meta.url).href)) {
      return Promise.resolve(new Response(null, {status:404}));
    }
    return originalFetch(input, options);
  };
  try {
    generator = await pipeline('text-generation',modelId,{revision,dtype:'int8',device:'wasm'});
  } catch (error) {
    self.fetch = originalFetch;
    throw error;
  }
}

let busy = false;
self.onmessage = async ({data}) => {
  const {id, task} = data;
  if (busy) { self.postMessage({id,error:'busy'}); return; }
  busy = true;
  try {
    if (task === 'prepare') { await prepare(id); self.postMessage({id,ok:true}); }
    else if (task === 'generate' && generator) {
      const result = await generateAnswer(generator,data.job);
      self.postMessage({id,ok:true,result});
    } else self.postMessage({id,error:'not_ready'});
  } catch (e) {
    const known = ['integrity','storage','download','invalid_response','inapplicable'];
    self.postMessage({id,error:known.includes(e.message) ? e.message : (e.name === 'QuotaExceededError' ? 'storage' : 'unavailable')});
  } finally { busy = false; }
};
