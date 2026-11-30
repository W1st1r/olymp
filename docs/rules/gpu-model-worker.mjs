import {GPU_MODEL_INFO, GPU_FILES, MODEL_URL, LIB_URL} from './gpu-model-files.mjs?v=d306dbc19cb9';
let engine;
const storage = globalThis.caches;
const network = globalThis.fetch.bind(globalThis);
const fail = code => Object.assign(new Error(code),{code});
const hex = bytes => Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('');

async function download(file, progress) {
  const response = await network(file.url, {credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
  if (!response.ok || !response.body) throw fail('model_unavailable');
  const bytes = new Uint8Array(file.bytes);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) throw fail('invalid_asset');
      bytes.set(value,offset);
      offset += value.length;
      progress(offset);
    }
  } finally {await reader.cancel().catch(()=>{});}
  if (offset !== file.bytes) throw fail('invalid_asset');
  return bytes;
}

async function verifiedCache(id) {
  const cache = await storage.open(GPU_MODEL_INFO.cacheKey);
  let complete = 0;
  const total = GPU_FILES.reduce((n,f)=>n+f.bytes,0);
  let lastUpdate = 0;
  const progress = (offset,force=false) => {
    if (force || performance.now()-lastUpdate>=140) {
      postMessage({id,progress:{phase:'download',loaded:complete+offset,total}});
      lastUpdate = performance.now();
    }
  };
  for (const file of GPU_FILES) {
    const cached = await cache.match(file.url);
    const bytes = cached ? new Uint8Array(await cached.arrayBuffer()) : await download(file,progress);
    if (bytes.length !== file.bytes || hex(await crypto.subtle.digest('SHA-256',bytes)) !== file.sha256) {
      await cache.delete(file.url);
      throw fail('invalid_asset');
    }
    if (!cached) await cache.put(file.url,new Response(bytes));
    complete += bytes.byteLength;
    progress(0,true);
  }
  return cache;
}

async function initialize(id) {
  if (engine) return;
  const cache = await verifiedCache(id);
  const allowed = new Set(GPU_FILES.map(file=>file.url));
  const read = async input => {
    const url = typeof input === 'string' ? input : (input.url || input.href);
    if ((input.method && input.method!=='GET') || !allowed.has(url)) throw fail('unapproved_asset');
    const value = await cache.match(url);
    if (!value) throw fail('invalid_asset');
    return value;
  };
  // WebLLM uses Cache.add() on misses, which otherwise makes its own network request.
  // Both upstream interfaces in this dedicated worker now read the verified files only.
  const onlyCache = {match:read, keys:async()=>GPU_FILES.map(f=>new Request(f.url)), add:async input=>{await read(input);}};
  Object.defineProperty(globalThis,'caches',{value:{open:async()=>onlyCache}});
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url || input.href;
    // The upstream tokenizer and grammar matcher embed their own WASM as a data URI.
    if (/^data:application\/octet-stream;base64,|^data:application\/wasm;base64,/u.test(url)) return network(input,init);
    return read(input);
  };
  const {CreateMLCEngine} = await import('./gpu-runtime/web-llm-0.2.89.mjs');
  const model = GPU_MODEL_INFO.modelId;
  postMessage({id,progress:{phase:'initializing'}});
  engine = await CreateMLCEngine(model, {
    appConfig:{cacheBackend:'cache',model_list:[{model:MODEL_URL,model_id:model,model_lib:LIB_URL,
      overrides:{context_window_size:4096}}]},logLevel:'ERROR'
  });
}

// EBNF from finite published candidates constrains the decoder. Validate its answer again before rendering.
export function decodeSpec(entries) {
  return entries.map(entry => '[1-'+entry.options.length+'] [0-3]').join(' ');
}
async function infer(job) {
  if (!engine) throw fail('not_ready');
  // Keep auxiliary reasoning local to evidence selection; the existing pointed questions
  // remain attached to the same participants. Short prompts reduce GPU prefill cost.
  const system = 'Выбери выдержку для каждого эпизода. Две цифры: номер выдержки, затем 0 факт / 1 догадка / 2 цитата / 3 отрицание.';
  const payload = job.entries.map(e=>e.actor+' — '+e.action+'\n'+e.options.map((o,i)=>(i+1)+'. '+o.passage.slice(0,140)).join('\n')).join('\n\n');
  const context = [...job.previous.slice(-1).map(t=>t.slice(0,180)),
    ...(job.entries.some(e=>job.message.includes(e.action)) ? [] : [job.message.slice(0,360)])];
  const grammar = 'root ::= '+decodeSpec(job.entries);
  const completion = await engine.chat.completions.create({
    messages:[{role:'system',content:system},{role:'user',content:[...context,payload].join('\n\n')}],
    temperature:0, max_tokens:2*job.entries.length+1,
    response_format:{type:'grammar',grammar}
  });
  const digits = String(completion.choices[0]?.message?.content||'').trim();
  if (!/^\d+$/.test(digits) || digits.length!==2*job.entries.length) throw fail('invalid_response');
  const selections = job.entries.map((e,i)=>({index:e.index,choice:Number(digits[2*i])-1,kind:Number(digits[2*i+1])}));
  return {selections,question:''};
}
self.onmessage = async ({data}) => {
  const {id,type,job} = data;
  try {
    let answer;
    if (type==='prepare') await initialize(id);
    else if(type==='generate') answer = await infer(job);
    else throw fail('invalid_request');
    postMessage({id,ok:true,answer});
  } catch (err) {
    postMessage({id,ok:false,error:['invalid_response','invalid_asset','not_ready'].includes(err.code)?err.code:'model_unavailable'});
  }
};
