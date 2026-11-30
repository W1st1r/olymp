import { MODEL_INFO } from './local-model-files.mjs?v=9e1cd780d48a';
import { applyAnswer, prepareJob } from './local-model-prompt.mjs?v=9e1cd780d48a';

export { MODEL_INFO };
let worker, pending, ready = false;
let sequence = 0;
const error = code => Object.assign(new Error(code), {code});

export function canUseModel() {
  if (globalThis.navigator?.deviceMemory && navigator.deviceMemory <= 2) return false;
  return !!(globalThis.isSecureContext && typeof Worker === 'function' && globalThis.crypto?.subtle &&
    typeof WebAssembly !== 'undefined' && 'caches' in globalThis && typeof ReadableStream !== 'undefined');
}

export function disposeLocal() {
  if (pending) pending.finish(error('cancelled'));
  worker?.terminate();
  worker = null;
  ready = false;
}

export async function clearLocalCache() {
  disposeLocal();
  if ('caches' in globalThis) await caches.delete(MODEL_INFO.cacheKey);
}

function task(type,job,{onProgress,signal}={}) {
  if (signal?.aborted) return Promise.reject(error('cancelled'));
  if (pending) return Promise.reject(error('busy'));
  if (!worker) {
    worker = new Worker(new URL('./local-model-worker.mjs?v=9e1cd780d48a',import.meta.url), {type:'module'});
    worker.onerror = () => {
      pending?.finish(error('unavailable'));
      disposeLocal();
    };
    worker.onmessage = ({data}) => {
      if (!pending || data.id !== pending.id) return;
      if (data.phase) pending.onProgress?.({phase:data.phase,loaded:data.loaded,total:data.total});
      else if (data.ok) pending.finish(null,data.result);
      else pending.finish(error(data.error ?? 'unavailable'));
    };
  }
  return new Promise((resolve,reject) => {
    const id = ++sequence;
    const cancel = () => disposeLocal();
    const timer = setTimeout(() => {
      pending?.finish(error('timeout'));
      disposeLocal();
    },type === 'prepare' ? 12*60*1000 : 90000);
    const finish = (failure,result) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      pending = null;
      if (failure) reject(failure);
      else resolve(result);
    };
    pending = {id,onProgress,finish};
    signal?.addEventListener('abort',cancel,{once:true});
    try { worker.postMessage({id,task:type,job}); }
    catch { finish(error('unavailable')); }
  });
}

export async function prepareLocal({consent=false,onProgress,signal}={}) {
  if (!consent) throw error('consent_required');
  if (!canUseModel()) throw error('unsupported');
  if (ready) return MODEL_INFO;
  await task('prepare',null,{onProgress,signal});
  ready = true;
  return MODEL_INFO;
}

export async function generateLocal({message,history,corpus,evidence,signal,onProgress}) {
  if (!ready) throw error('not_ready');
  const job = prepareJob({message,history,corpus,evidence});
  const answer = await task('generate',job,{onProgress,signal});
  return applyAnswer(answer,job,evidence,corpus);
}
