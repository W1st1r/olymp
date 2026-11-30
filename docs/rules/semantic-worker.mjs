import {SEMANTIC_INFO as assets, modelId, revision, base} from './semantic-files.mjs?v=fe91946eefff';
import {openModelCache, stageModelAssets} from './local-model-cache.mjs?v=fe91946eefff';
import {dims} from './semantic-index.mjs?v=fe91946eefff';

let encoder, sessionOnly, busy = false;

async function prepare(onProgress) {
  if (encoder) return {sessionOnly};
  const cache = await openModelCache(undefined, assets);
  const originalFetch = self.fetch;
  const runtime = new URL('./runtime/', import.meta.url).href;
  try {
    await stageModelAssets(cache, assets, onProgress);
    onProgress('starting', 0, 0);
    // No query-dependent network I/O. The only remote requests this worker can
    // make are fixed, digest-verified assets in stageModelAssets above.
    self.fetch = (resource,options) => {
      const url = new URL(resource instanceof Request ? resource.url : String(resource), import.meta.url);
      return url.href.startsWith(runtime) ? originalFetch(resource,options) : Promise.resolve(new Response(null,{status:404}));
    };
    const {env,pipeline} = await import('./runtime/transformers.min.js');
    Object.assign(env,{allowLocalModels:false, allowRemoteModels:true,
      useFSCache:false, useBrowserCache:false, useCustomCache:true});
    env.customCache = {
      match: key => String(key).startsWith(base) ? cache.match(String(key)) : undefined,
      put: () => { throw new Error('integrity'); }
    };
    Object.assign(env.backends.onnx.wasm, {numThreads:1, proxy:false, wasmPaths:runtime});
    encoder = await pipeline('feature-extraction', modelId, {revision,dtype:'int8',device:'wasm'});
    sessionOnly = cache.sessionOnly;
  } catch (error) {
    self.fetch = originalFetch;
    throw error;
  } finally {
    cache.releaseStaging();
  }
  return {sessionOnly};
}

async function encode(inputs, role) {
  if (!encoder) throw new Error('not_ready');
  if (!['query','passage'].includes(role) || !Array.isArray(inputs) || inputs.length < 1 ||
      inputs.length > 8 || inputs.some(x => typeof x !== 'string' || x.length > 4096 || !x.trim())) {
    throw new Error('invalid_request');
  }
  // Separate short inferences keep WASM memory bounded on a tablet. Padding
  // all short episodes to the size of a long narrative wastes capacity.
  const vectors = [];
  for (const input of inputs) {
    // MiniLM is symmetric. Unlike E5 it uses no query/passage prompt.
    const output = await encoder(input,{pooling:'mean',normalize:true});
    if (output.data.length !== dims) throw new Error('semantic_vector');
    vectors.push(output.data.slice());
    output.dispose?.();
  }
  return vectors;
}

self.onmessage = async ({data}) => {
  const {id,task} = data;
  if (busy) { self.postMessage({id,error:'busy'}); return; }
  busy = true;
  try {
    if (task === 'prepare' && data.consent === true) {
      const info = await prepare((phase,loaded,total) => self.postMessage({id,phase,loaded,total}));
      self.postMessage({id,ok:true,result:info});
    } else if (task === 'encode') {
      const result = await encode(data.inputs,data.role);
      self.postMessage({id,ok:true,result}, result.map(vector => vector.buffer));
    } else throw new Error('invalid_request');
  } catch (err) {
    const known = ['not_ready','busy','invalid_request','integrity','download','semantic_vector'];
    self.postMessage({id,error:known.includes(err.message) ? err.message : 'unavailable'});
  } finally {
    busy = false;
  }
};
