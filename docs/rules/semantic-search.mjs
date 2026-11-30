import {SEMANTIC_INFO} from './semantic-files.mjs?v=26acd2a61b33';
import {indexFile,loadIndex,rankVector} from './semantic-index.mjs?v=26acd2a61b33';
import {canUseModel} from './local-model.mjs?v=26acd2a61b33';

export {SEMANTIC_INFO};
export const canUseSemantic = canUseModel;
export const semanticReady = () => Boolean(prepared);
const fail = code => Object.assign(new Error(code),{code});
let worker, pending, prepared, sequence = 0;
// At most one modest index per tab. An archive switch replaces it.
let currentIndex;

export function disposeSemantic() {
  worker?.terminate();
  worker = undefined;
  prepared = undefined;
  currentIndex = undefined;
  pending?.finish(fail('cancelled'));
}
export async function clearSemanticCache() {
  disposeSemantic();
  if ('caches' in globalThis) await caches.delete(SEMANTIC_INFO.cacheKey);
}

function request(task, data, {signal,onProgress} = {}) {
  if (signal?.aborted) return Promise.reject(fail('cancelled'));
  if (pending) return Promise.reject(fail('busy'));
  if (!worker) {
    worker = new Worker(new URL('./semantic-worker.mjs?v=26acd2a61b33',import.meta.url),{type:'module'});
    worker.onerror = () => {
      pending?.finish(fail('unavailable')); disposeSemantic();
    };
    worker.onmessage = ({data:reply}) => {
      if (!pending || reply.id !== pending.id) return;
      if (reply.phase) pending.onProgress?.(reply);
      else pending.finish(reply.ok ? null : fail(reply.error || 'unavailable'),reply.result);
    };
  }
  return new Promise((resolve,reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending?.finish(fail('timeout')); disposeSemantic();
    }, task === 'prepare' ? 12*60*1000 : 30000);
    const cancel = () => disposeSemantic();
    const finish = (error, result) => {
      clearTimeout(timer); signal?.removeEventListener('abort',cancel); pending = undefined;
      if (error) reject(error); else resolve(result);
    };
    pending = {id,onProgress,finish};
    signal?.addEventListener('abort',cancel,{once:true});
    try { worker.postMessage({task,id,...data}); } catch { finish(fail('unavailable')); }
  });
}

export async function prepareSemantic({consent,signal,onProgress}={}) {
  if (consent !== true) throw fail('consent_required');
  if (signal?.aborted) throw fail('cancelled');
  if (!canUseSemantic()) throw fail('unsupported');
  if (!prepared) {
    try {
      const result = await request('prepare',{consent:true},{signal,onProgress});
      prepared = {...SEMANTIC_INFO,sessionOnly:result.sessionOnly};
    } catch (e) { if (e.code !== 'busy') disposeSemantic(); throw e; }
  }
  return prepared;
}

async function lookup(corpus, signal) {
  if (currentIndex?.revision === corpus.revision) return currentIndex.index;
  const response = await fetch(new URL(indexFile(corpus.revision),import.meta.url),{
    signal, credentials:'omit', referrerPolicy:'no-referrer'
  });
  if (!response.ok) throw fail('semantic_index');
  const index = loadIndex(await response.json(), corpus);
  currentIndex = {revision:corpus.revision,index};
  return index;
}

export async function semanticCandidatesBatch({messages,corpus,signal,limit=8}) {
  if (!prepared) throw fail('not_ready');
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 8 ||
      messages.some(text => typeof text !== 'string' || text.length > 4096 || !text.trim())) throw fail('invalid_request');
  const index = await lookup(corpus,signal);
  const vectors = await request('encode',{role:'query',inputs:messages},{signal});
  return vectors.map(vector => rankVector(vector,index,limit));
}
export async function semanticCandidates({message,corpus,signal,limit}) {
  return (await semanticCandidatesBatch({messages:[message],corpus,signal,limit}))[0];
}
