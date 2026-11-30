// Independent runtimes simulate visitors to a static site: no shared dialogue or server.
// Times start after corpus loading. Production's browser/model download is measured separately.
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { cases } from './cases.mjs';

if (isMainThread) {
  const observations = [];
  for (const n of [1,4,8]) {
    const workers = Array.from({length:n},()=>new Worker(new URL(import.meta.url)));
    try {
      await Promise.all(workers.map(w=>once(w,'message')));
      const tasks = workers.map(w=>once(w,'message'));
      const start = performance.now();
      workers.forEach(w=>w.postMessage('start'));
      const responses = await Promise.all(tasks);
      const wallMilliseconds = +(performance.now()-start).toFixed(2);
      const measurements = responses.map(([v])=>v);
      if (!measurements.every(group => group.length === 2 && group.every(m=>m.renderable))) {
        throw Error('Анализатор не завершил запрос');
      }
      observations.push({contexts:n,wallMilliseconds,measurements});
    } finally {
      await Promise.all(workers.map(w=>w.terminate()));
    }
  }
  const report = {atUTC:new Date().toISOString(),node:process.version,cpu:cpus()[0]?.model,
    mode:'lite, independent Node.js isolates, wall time excludes startup and corpus read',observations};
  if (process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');
  console.log(observations.map(o=>o.contexts+' вкладок: '+o.wallMilliseconds+' мс').join('\n'));
} else {
  const {loadCorpus}=await import('../../service/corpus.mjs');
  const {analyzeLite}=await import('../../rules-lite.mjs');
  const corpus=loadCorpus();
  parentPort.postMessage('ready');
  await once(parentPort,'message');
  const measured=[];
  for (const id of ['Q01','Q50']) {
    const message=cases.find(c=>c.id===id).turns[0].message;
    const start=performance.now();
    const result=await analyzeLite({message,history:[],corpus,note:''});
    measured.push({id, milliseconds:+(performance.now()-start).toFixed(2),
      renderable:typeof result.summary==='string' && !!result.episodes?.length});
  }
  parentPort.postMessage(measured);
}
