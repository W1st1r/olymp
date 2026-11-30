// Browsers may advertise space yet reject one large CacheStorage entry in
// private mode. Keep only the verified assets needed by this worker's startup.
import {base, files, MODEL_INFO} from './local-model-files.mjs?v=74535af10b06';

const manifest = new Map(files.map(([name,size,digest])=>[base+name,{size,digest}]));
const storageFailure = e => ['UnknownError','QuotaExceededError','SecurityError',
  'NotAllowedError','InvalidStateError','NotSupportedError'].includes(e?.name);

export async function openModelCache(storage = () => globalThis.caches) {
  let disk;
  try { disk = await storage()?.open(MODEL_INFO.cacheKey); }
  catch (e) { if (!storageFailure(e)) throw e; }
  let canWrite = Boolean(disk);
  let sessionOnly = false;
  const staged = new Map();
  return {
    get sessionOnly() { return sessionOnly; },
    async match(url) {
      const entry = manifest.get(url);
      if (!entry) return;
      if (staged.has(url)) {
        const bytes = staged.get(url);
        // Stream the verified array without creating another complete Blob.
        const stream = new ReadableStream({start(controller) { controller.enqueue(bytes); controller.close(); }});
        return new Response(stream, {headers:{'Content-Length':String(entry.size),'X-OLYMP-SHA256':entry.digest}});
      }
      try {
        const found = await disk?.match(url);
        if (found?.headers.get('Content-Length') === String(entry.size) &&
            found.headers.get('X-OLYMP-SHA256') === entry.digest) return found;
      } catch (e) {
        if (!storageFailure(e)) throw e;
        canWrite = false;
      }
    },
    async putVerified(url,bytes,digest) {
      const entry = manifest.get(url);
      if (!entry || bytes.byteLength !== entry.size || digest !== entry.digest) throw new Error('integrity');
      if (canWrite) {
        const headers = {'Content-Length':String(entry.size),'X-OLYMP-SHA256':digest,'Content-Type':'application/octet-stream'};
        try { await disk.put(url, new Response(bytes,{headers})); return; }
        catch (e) { if (!storageFailure(e)) throw e; }
        canWrite = false;
      }
      // At most one fixed-size array per pinned file, even on repeated lookups.
      sessionOnly = true;
      staged.set(url,bytes);
    },
    releaseStaging() { staged.clear(); }
  };
}
