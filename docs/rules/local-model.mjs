import { MODEL_INFO } from './local-model-files.mjs?v=4821ff98b1e8';
import { applyAnswer, prepareJob } from './local-model-prompt.mjs?v=4821ff98b1e8';

export { MODEL_INFO };
let worker, pending, readyInfo;
let sequence = 0;
const error = code => Object.assign(new Error(code), {code});

// A minimal module returning v128.const. Check SIMD before a large download.
const simdProbe = Uint8Array.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,
  10,22,1,20,0,253,12,...Array(16).fill(0),11]);

export function canUseModel() {
  if (globalThis.navigator?.deviceMemory && navigator.deviceMemory <= 2) return false;
  return !!(globalThis.isSecureContext && typeof Worker === 'function' && globalThis.crypto?.subtle &&
    typeof WebAssembly !== 'undefined' && WebAssembly.validate(simdProbe) && typeof ReadableStream !== 'undefined');
}

export function disposeLocal() {
  if (pending) pending.finish(error('cancelled'));
  worker?.terminate();
  worker = null;
  readyInfo = null;
}

export async function clearLocalCache() {
  disposeLocal();
  if ('caches' in globalThis) await caches.delete(MODEL_INFO.cacheKey);
}

function task(type,job,{onProgress,signal}={}) {
  if (signal?.aborted) return Promise.reject(error('cancelled'));
  if (pending) return Promise.reject(error('busy'));
  if (!worker) {
    worker = new Worker(new URL('./local-model-worker.mjs?v=4821ff98b1e8',import.meta.url), {type:'module'});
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
  if (readyInfo) return readyInfo;
  const result = await task('prepare',null,{onProgress,signal});
  readyInfo = result.sessionOnly ? Object.freeze({...MODEL_INFO,sessionOnly:true}) : MODEL_INFO;
  return readyInfo;
}

export async function generateLocal({message,history,corpus,evidence,semanticByPart,signal,onProgress}) {
  if (!readyInfo) throw error('not_ready');
  const job = prepareJob({message,history,corpus,evidence,semanticByPart});
  // Return the same object so the interface identifies a rules-only result.
  if (!job.entries.length) return evidence;
  const answer = await task('generate',job,{onProgress,signal});
  return applyAnswer(answer,job,evidence,corpus);
}
