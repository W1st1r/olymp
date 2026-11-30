// No model library or weights are requested by a capability check.
import {GPU_MODEL_INFO} from './gpu-model-files.mjs?v=d59c764da8fd';
import {prepareJob, applyAnswer} from './local-model-prompt.mjs?v=d59c764da8fd';
export {GPU_MODEL_INFO};

let worker, request, ready = false;
let sequence = 0;
const generationTimeout = 90000;
const failure = code => Object.assign(new Error(code), {code});

export async function canUseGPUModel() {
  if (!globalThis.isSecureContext || !globalThis.navigator?.gpu || !globalThis.crypto?.subtle ||
      !globalThis.caches || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    const info = adapter.info || {};
    const software = info.isFallbackAdapter || adapter.isFallbackAdapter ||
      /swiftshader|llvmpipe|lavapipe|software rasterizer/i.test([info.architecture,info.description,info.device].join(' '));
    return !software && adapter.limits.maxStorageBufferBindingSize >= 128 * 1024 * 1024;
  } catch {return false;}
}

export function disposeGPU() {
  worker?.terminate();
  worker = null;
  ready = false;
  request?.finish(failure('cancelled'));
}

export async function clearGPUCache() {
  disposeGPU();
  if ('caches' in globalThis) await caches.delete(GPU_MODEL_INFO.cacheKey);
}

function run(type, job, {signal,onProgress} = {}) {
  if (signal?.aborted) return Promise.reject(failure('cancelled'));
  if (request) return Promise.reject(failure('busy'));
  if (!worker) {
    worker = new Worker(new URL('./gpu-model-worker.mjs?v=d59c764da8fd', import.meta.url), {type:'module'});
    worker.onerror = e => {
      e.preventDefault();
      request?.finish(failure('model_unavailable'));
      disposeGPU();
    };
    worker.onmessage = ({data}) => {
      if (!request || data.id !== request.id) return;
      if (data.progress) request.progress?.(data.progress);
      else if (data.ok) request.finish(null, data.answer);
      else {
        request.finish(failure(data.error || 'model_unavailable'));
        disposeGPU();
      }
    };
  }
  return new Promise((resolve,reject) => {
    const id = ++sequence;
    const finish = (err,result) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort',disposeGPU);
      request = null;
      if (err) reject(err);
      else resolve(result);
    };
    const timer = setTimeout(() => {finish(failure('timeout')); disposeGPU();}, type === 'prepare' ? 12 * 60000 : generationTimeout);
    request = {id,finish,progress:onProgress};
    signal?.addEventListener('abort',disposeGPU,{once:true});
    try {worker.postMessage({id,type,job});}
    catch {finish(failure('model_unavailable'));disposeGPU();}
  });
}

export async function prepareGPU({consent=false,signal,onProgress}={}) {
  if (!consent) throw failure('consent_required');
  if (!await canUseGPUModel()) throw failure('unsupported');
  if (!ready) {
    await run('prepare',null,{signal,onProgress});
    ready = true;
  }
  return GPU_MODEL_INFO;
}

export async function generateGPU({message,history,corpus,evidence,semanticByPart,signal}) {
  if (!ready) throw failure('not_ready');
  const job = prepareJob({message,history,corpus,evidence,semanticByPart});
  if (!job.entries.length) return evidence;
  const answer = await run('generate',job,{signal});
  return applyAnswer(answer,job,evidence,corpus);
}
