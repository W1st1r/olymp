// Browsers may advertise space yet reject one large CacheStorage entry in
// private mode. Keep only the verified assets needed by this worker's startup.
import {base, files, MODEL_INFO} from './local-model-files.mjs?v=d59c764da8fd';

const qwen = {base, files, cacheKey: MODEL_INFO.cacheKey};
const storageFailure = e => ['UnknownError','QuotaExceededError','SecurityError',
  'NotAllowedError','InvalidStateError','NotSupportedError'].includes(e?.name);

export async function openModelCache(storage = () => globalThis.caches, assets = qwen) {
  const manifest = new Map(assets.files.map(([name,size,digest]) => [assets.base + name, {size,digest}]));
  let disk;
  try { disk = await storage()?.open(assets.cacheKey); }
  catch (e) { if (!storageFailure(e)) throw e; }
  let canWrite = Boolean(disk);
  let sessionOnly = false;
  const staged = new Map();
  const handles = new Map();
  // Keep small configuration/tokenizer buffers across startup. A WebKit
  // Cache.put may evict an earlier entry even though both writes succeeded.
  const metadata = url => manifest.get(url)?.size <= 20 * 1024 * 1024 && !url.endsWith('.onnx');
  async function readDisk(url) {
    const entry = manifest.get(url);
    if (!entry) return;
    try {
      const found = await disk?.match(url);
      if (found?.headers.get('Content-Length') === String(entry.size) &&
          found.headers.get('X-OLYMP-SHA256') === entry.digest) return found;
    } catch (e) {
      if (!storageFailure(e)) throw e;
      canWrite = false;
    }
  }
  return {
    get sessionOnly() { return sessionOnly; },
    async pin(url) {
      const found = await readDisk(url);
      if (!found) return false;
      if (metadata(url)) staged.set(url,new Uint8Array(await found.arrayBuffer()));
      else handles.set(url,found);
      return true;
    },
    async match(url) {
      const entry = manifest.get(url);
      if (!entry) return;
      if (staged.has(url)) {
        const bytes = staged.get(url);
        const stream = new ReadableStream({start(controller) { controller.enqueue(bytes); controller.close(); }});
        return new Response(stream, {headers:{'Content-Length':String(entry.size),'X-OLYMP-SHA256':entry.digest}});
      }
      if (handles.has(url)) {
        const response = handles.get(url);
        handles.delete(url); // one consumer for the large ONNX file, without stream cloning
        return response;
      }
      return readDisk(url);
    },
    async putVerified(url,bytes,digest) {
      const entry = manifest.get(url);
      if (!entry || bytes.byteLength !== entry.size || digest !== entry.digest) throw new Error('integrity');
      if (canWrite) {
        const headers = {'Content-Length':String(entry.size),'X-OLYMP-SHA256':digest,'Content-Type':'application/octet-stream'};
        try {
          await disk.put(url,new Response(bytes,{headers}));
          if (metadata(url)) { staged.set(url,bytes); return; }
          const handle = await readDisk(url);
          if (handle) { handles.set(url,handle); return; }
        } catch (e) { if (!storageFailure(e)) throw e; }
        canWrite = false;
      }
      sessionOnly = true;
      staged.set(url,bytes);
    },
    async checkPersistence() {
      if (sessionOnly) return;
      for (const url of manifest.keys()) {
        if (!await readDisk(url)) { sessionOnly = true; break; }
      }
    },
    releaseStaging() { staged.clear(); handles.clear(); }
  };
}

export async function stageModelAssets(cache, {base, files}, onProgress) {
  const total = files.reduce((n,row) => n + row[1],0);
  let loaded = 0;
  for (const [name,size,expected] of files) {
    const url = base + name;
    const cached = await cache.pin(url);
    if (cached) {
      loaded += size;
      onProgress('loading', loaded, total);
      continue;
    }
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
          onProgress('loading', loaded + offset,total);
          previous = offset;
        }
      }
    } finally { reader.releaseLock(); }
    if (offset !== size) throw new Error('integrity');
    onProgress('verifying', loaded + size, total);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    if (Array.from(digest, x => x.toString(16).padStart(2,'0')).join('') !== expected) throw new Error('integrity');
    await cache.putVerified(url,data,expected);
    loaded += size;
  }
  await cache.checkPersistence();
}
