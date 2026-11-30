import { base, files, modelId, revision } from './local-model-files.mjs?v=9bb0666213f5';
import { openModelCache, stageModelAssets } from './local-model-cache.mjs?v=9bb0666213f5';
import { generateAnswer } from './local-model-prompt.mjs?v=9bb0666213f5';

let generator;
let sessionOnly = false;

function progress(id, phase, loaded, total) { self.postMessage({id, phase, loaded, total}); }

async function startGenerator(cache) {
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

async function prepare(id) {
  if (!generator) {
    const cache = await openModelCache();
    try {
      await stageModelAssets(cache, {base, files}, (phase, loaded, total) => progress(id, phase, loaded, total));
      progress(id,'starting',0,0);
      await startGenerator(cache);
      sessionOnly = cache.sessionOnly;
    } finally {
      cache.releaseStaging();
    }
  }
  return {sessionOnly};
}

let busy = false;
self.onmessage = async ({data}) => {
  const {id, task} = data;
  if (busy) { self.postMessage({id,error:'busy'}); return; }
  busy = true;
  try {
    if (task === 'prepare') { self.postMessage({id,ok:true,result:await prepare(id)}); }
    else if (task === 'generate' && generator) {
      const result = await generateAnswer(generator,data.job);
      self.postMessage({id,ok:true,result});
    } else self.postMessage({id,error:'not_ready'});
  } catch (e) {
    const known = ['integrity','storage','download','invalid_response','inapplicable'];
    self.postMessage({id,error:known.includes(e.message) ? e.message : (e.name === 'QuotaExceededError' ? 'storage' : 'unavailable')});
  } finally { busy = false; }
};
