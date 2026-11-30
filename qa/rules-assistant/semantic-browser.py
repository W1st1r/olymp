"""Build and evaluate the edition-specific MiniLM indexes with the real Pages WASM worker.

Use --build after editing rules. Requires Chromium and Python Playwright. The
isolated HTTP server exposes only public site files and (optionally) verified
local copies of the four upstream assets. No narratives are sent to it.
"""
import argparse
import base64
import hashlib
import http.server
import json
import mimetypes
import os
from pathlib import Path
import statistics
import subprocess
from threading import Thread
from time import monotonic
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
QS = Path(__file__).parent
PAGES = ROOT / 'docs/rules'


def serve(args):
    class Assets(http.server.BaseHTTPRequestHandler):
        def log_message(self, *msg):
            pass

        def do_GET(self):
            path = urlparse(self.path).path
            if path == '/':
                body = b'<!doctype html><html lang="ru"><title>Encoder QA</title></html>'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.end_headers()
                self.wfile.write(body)
                return
            if path.startswith(('/runtime/', '/ai/')):
                file = PAGES / path[1:]
                allowed = PAGES
            elif args.weights_dir and path.startswith('/weights/'):
                file = args.weights_dir / path[len('/weights/'):]
                allowed = args.weights_dir
            elif '/' not in path[1:] and path.endswith(('.js','.mjs')):
                file = ROOT / path[1:]
                allowed = ROOT
            else:
                self.send_error(404)
                return
            if not file.resolve().is_relative_to(allowed.resolve()) or not file.is_file():
                self.send_error(404)
                return
            # For an offline rehearsal, redirect only the fixed pinned weight transport;
            # the original worker, byte counts, SHA verification, runtime and ranking all run.
            if path=='/semantic-worker.mjs' and args.weights_dir:
                prefix=b"""import {base as qaBase} from './semantic-files.mjs';
const qaFetch=self.fetch.bind(self);
self.fetch=(resource,opts)=>{const url=String(resource instanceof Request?resource.url:resource);
return qaFetch(url.startsWith(qaBase)?new URL('/weights/'+url.slice(qaBase.length),location):resource,opts)};
"""
                data=prefix+file.read_bytes()
                self.send_response(200)
                self.send_header('Content-Type','text/javascript')
                self.send_header('Content-Length',str(len(data)))
                self.end_headers();self.wfile.write(data)
                return
            self.send_response(200)
            self.send_header('Content-Type',mimetypes.guess_type(file)[0] or 'application/octet-stream')
            self.send_header('Content-Length',str(file.stat().st_size))
            self.send_header('Access-Control-Allow-Origin','*')
            self.end_headers()
            with file.open('rb') as f:
                while chunk := f.read(256 * 1024):
                    self.wfile.write(chunk)
    server = http.server.ThreadingHTTPServer(('127.0.0.1',0),Assets)
    Thread(target=server.serve_forever,daemon=True).start()
    return server


def load_queries(use_dev):
    if not use_dev:
        return json.loads((QS/'semantic-cases.json').read_text())
    data=json.loads(subprocess.check_output(['node',str(QS/'v2-gold.mjs'),'--split','dev','--catalogue'],cwd=ROOT))
    selected=[]
    for case in data:
        turn=case['turns'][0]
        clauses=[row['numbers'] for row in turn['expected'] if row['numbers']]
        if clauses:
            selected.append({'id':case['id'], 'message':turn['message'],
                             'expected':list(dict.fromkeys(n for row in clauses for n in row)), 'clauses':clauses})
    return selected

def retrieval_metrics(results, tests):
    single_ranks=[next((i+1 for i,n in enumerate(row['retrieved']) if n in test['expected']),0)
                  for row,test in zip(results,tests,strict=True)]
    required=[any(n in row['retrieved'] for n in alternatives)
              for row,test in zip(results,tests,strict=True) for alternatives in test.get('clauses',[test['expected']])]
    return {'top8Hits':sum(bool(x) for x in single_ranks), 'rank1Hits':single_ranks.count(1),
            'mrr8':round(sum(1/i for i in single_ranks if i)/len(single_ranks),4),
            'expectedEpisodesFound':sum(required),'expectedEpisodes':len(required),'total':len(results)}

def write_indexes(page):
    sets = json.loads(subprocess.check_output(['node','semantic-build.mjs','--entries'],cwd=ROOT))
    texts = list(dict.fromkeys(row['text'] for entry in sets for row in entry['rows']))
    print('Unique passages',len(texts),flush=True)
    vectors = {}
    for start in range(0,len(texts),8):
        batch = texts[start:start+8]
        packed = page.evaluate("""async inputs=>{
          const {quantize}=await import('./semantic-index.mjs');
          const vectors=await req({task:'encode',role:'passage',inputs});
          return vectors.map(v => btoa(String.fromCharCode(...new Uint8Array(quantize(v).buffer))));
        }""",batch)
        vectors.update((text,base64.b64decode(vec)) for text,vec in zip(batch,packed,strict=True))
    encoder = page.evaluate("async()=>(await import('./semantic-index.mjs')).encoderKey")
    sums = {}
    for entry in sets:
        rows = entry['rows']
        asset = {
            'format':1, 'encoder':encoder, 'dims':384, 'revision':entry['revision'],
            'passagesDigest':entry['passagesDigest'], 'numbers':[x['number'] for x in rows],
            'vectors':base64.b64encode(b''.join(vectors[x['text']] for x in rows)).decode()
        }
        data = (json.dumps(asset,separators=(',',':'))+'\n').encode()
        file = PAGES / entry['file']
        file.parent.mkdir(parents=True,exist_ok=True)
        tmp = file.with_suffix('.tmp')
        tmp.write_bytes(data)
        os.replace(tmp,file)
        sums[entry['file']] = hashlib.sha256(data).hexdigest()
    (PAGES/'ai/semantic/SHA256SUMS.json').write_text(json.dumps(sums,indent=2)+'\n')
    subprocess.run(['node','semantic-build.mjs'],cwd=ROOT,check=True)


def browser_pss_mib():
    # Browser/driver descendants only. PSS apportions shared pages on Linux.
    # Two samples describe steady usage; they do not measure peak allocations.
    try:
        import psutil
        total=0
        for child in psutil.Process().children(recursive=True):
            try: total+=child.memory_full_info().pss
            except (psutil.NoSuchProcess,psutil.AccessDenied): pass
        return round(total/1048576,1)
    except (ImportError,AttributeError,PermissionError):
        return None

def failure_rehearsal(browser,ctx,page,url):
    load="""async()=>{window.api=await import('./semantic-search.mjs');
        window.ui=await import('./rules-engine.js');
        const {revision}=await(await fetch('./ai/corpus.json')).json();
        window.control=async()=>{let a=await ui.analyzeSituation({message:'Чел мою мать шлюхой назвал',revision});
          return {assisted:a.semanticUsed,point:a.result.episodes[0].sources[0]?.number}};}"""
    page.evaluate(load)
    steps={}
    low=browser.new_context()
    low.add_init_script("Object.defineProperty(navigator,'deviceMemory',{get:()=>1})")
    weak=low.new_page()
    weak.goto(url)
    weak.evaluate(load)
    steps['lowDeviceHint']=weak.evaluate("""async()=>{try{await api.prepareSemantic({consent:true})}
          catch(e){return {code:e.code,fallback:await control()}}}""")
    low.close()
    assert steps['lowDeviceHint']=={'code':'unsupported','fallback':{'assisted':False,'point':'2.1'}}
    steps['cancel']=page.evaluate("""async()=>{const ctl=new AbortController();
        try{await api.prepareSemantic({consent:true,signal:ctl.signal,onProgress:p=>{
           if(p.phase==='loading' && p.loaded>1000000)ctl.abort();}})}
        catch(e){return {code:e.code,fallback:await control()}}}""")
    assert steps['cancel']=={'code':'cancelled','fallback':{'assisted':False,'point':'2.1'}}
    def interrupt(route):
        route.abort('internetdisconnected')
    pattern='**/onnx/model_int8.onnx*'
    ctx.route(pattern,interrupt)
    steps['disconnected']=page.evaluate("""async()=>{try{await api.prepareSemantic({consent:true})}
        catch(e){return {code:e.code,fallback:await control()}}}""")
    ctx.unroute(pattern,interrupt)
    assert steps['disconnected']['code'] in ['download','unavailable']
    assert steps['disconnected']['fallback']=={'assisted':False,'point':'2.1'}
    steps['retry']=page.evaluate("""async()=>{await api.prepareSemantic({consent:true});return control()}""")
    assert steps['retry']=={'assisted':True,'point':'2.1'}
    return steps

def main(args):
    server = serve(args)
    url = 'http://127.0.0.1:'+str(server.server_port)
    try:
        with sync_playwright() as p:
            kwargs = {'executable_path':args.chromium,'args':['--no-sandbox','--disable-dev-shm-usage']} if args.engine=='chromium' else {}
            if args.engine=='webkit' and args.webkit: kwargs={'executable_path':args.webkit}
            browser = getattr(p,args.engine).launch(**kwargs)
            ctx = browser.new_context(ignore_https_errors=args.trust_test_proxy,
                                      viewport={'width':390,'height':844} if args.mobile_viewport else {'width':1280,'height':860})
            page = ctx.new_page()
            page.goto(url,wait_until='domcontentloaded')
            baseline=browser_pss_mib()
            if args.failures:
                result=failure_rehearsal(browser,ctx,page,url)
                if args.report: args.report.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
                print(result,flush=True)
                browser.close()
                return
            page.evaluate("""()=>{
              window.encoder=new Worker('./semantic-worker.mjs',{type:'module'});
              let seq=0;
              window.req=data=>new Promise((resolve,reject)=>{
                const id=++seq;
                const timer=setTimeout(()=>reject(Error('worker_timeout')),180000);
                encoder.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};
                encoder.onmessage=({data:r})=>{
                  if(r.id!==id||r.phase)return;
                  clearTimeout(timer);
                  if(r.ok) resolve(r.result); else reject(Error(r.error));
                };
                encoder.postMessage({id,...data});
              });
            }""")
            mark=monotonic()
            prepared=page.evaluate("()=>req({task:'prepare',consent:true})")
            cold=round(monotonic()-mark,3)
            live=browser_pss_mib()
            print('Prepared',prepared,'cold seconds',cold,flush=True)
            if args.build:
                mark=monotonic()
                write_indexes(page)
                print('Build seconds',round(monotonic()-mark,2),flush=True)
            if args.check:
                run_checks(page,args,cold,ctx,baseline,live)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


def run_checks(page,args,cold,ctx,baseline,live):
    tests=load_queries(args.dev)
    page.evaluate("encoder.terminate()")
    warm=monotonic()
    weight_requests=[]
    ctx.on('request',lambda r: weight_requests.append(r.method)
           if 'huggingface.co/' in r.url or '/weights/' in r.url else None)
    page.evaluate("""async()=>{
      window.corpus=await(await fetch('./ai/corpus.json')).json();
      window.semantic=await import('./semantic-search.mjs');
      if(!semantic.canUseSemantic())throw Error('Unsupported device');
      try{await semantic.prepareSemantic({consent:false});throw Error('Early download')}
      catch(e){if(e.code!=='consent_required')throw e}
      window.second=await semantic.prepareSemantic({consent:true});
      window.search=async message=>(await semantic.semanticCandidates({message,corpus})).map(x=>x.number);
    
    }""")
    warm=round(monotonic()-warm,3)
    repeated=len(weight_requests)
    requests=[]
    ctx.on('request',lambda req: requests.append((req.method,urlparse(req.url).hostname)))
    results=[]
    for case in tests:
        mark=monotonic()
        numbers=page.evaluate("query=>search(query)",case['message'])
        results.append({'id':case['id'],'retrieved':numbers,'expected':case['expected'],'seconds':round(monotonic()-mark,3)})
    batch=page.evaluate('''async messages=>(await semantic.semanticCandidatesBatch({messages,corpus}))
                              .map(row=>row.map(x=>x.number))''',[c['message'] for c in tests[:3]])
    assert batch == [r['retrieved'] for r in results[:3]]
    flows=[]
    if args.flow:
        checks=[
            ('Чел мою мать шлюхой назвал','2.1',{'possible','violation'}),
            ('Никого не оскорблял. Поругался матом на свою смерть в лаве.','2.1',{'allowed'}),
            ('Он меня убил на арене. Значит читер? Ничего больше не видел.','3.1',{'insufficient','possible'}),
        ]
        for message,number,statuses in checks:
            result=page.evaluate("""async message=>{
              const engine=await import('./rules-engine.js');
              const a=await engine.analyzeSituation({message,revision:corpus.revision});
              return {semanticUsed:a.semanticUsed,episodes:a.result.episodes.map(e=>({
                number:e.sources[0]?.number,status:e.status,actor:e.actor
              })),questions:a.result.questions,mode:a.modeUsed};
            }""",message)
            assert result['semanticUsed'] and any(e.get('number')==number and e['status'] in statuses for e in result['episodes']),result
            flows.append({'message':message,**result})
    outside=[r for r in requests if r[1]!='127.0.0.1' or r[0]!='GET']
    assert not outside,outside
    times=[r['seconds'] for r in results]
    report={'model':'Xenova/paraphrase-multilingual-MiniLM-L12-v2','runtime':'Transformers.js 3.8.1 / WASM int8 single-thread',
            'browser':args.engine, 'mobileViewport':args.mobile_viewport, 'coldSeconds':cold,'restartPreparationSeconds':warm,
            'upstreamOrMirrorRequestsOnRestart':repeated,'restartSessionOnly':page.evaluate('second.sessionOnly'),
            'browserProcessTreePssMiBBefore':baseline,'browserProcessTreePssMiBPrepared':live,
            'weightsSource':'verified local mirror' if args.weights_dir else 'network, pinned upstream',
            **retrieval_metrics(results,tests),'medianSeconds':round(statistics.median(times),3),
            'maximumSeconds':max(times),'externalRequestsWhileQuerying':len(outside),'integratedExamples':flows,'rows':results}
    if args.report: args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print({k:v for k,v in report.items() if k!='rows'},flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dev',action='store_true',help='Evaluate all annotated first-turn retrieval tasks in the development set')
    parser.add_argument('--build',action='store_true')
    parser.add_argument('--failures',action='store_true',help='Simulate low capacity, cancel a transfer, interrupt networking and retry')
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--flow',action='store_true',help='Check registered assistant paths with a prepared encoder')
    parser.add_argument('--engine',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--chromium',default='/usr/bin/chromium')
    parser.add_argument('--webkit',help='Optional path to a Playwright-compatible WebKit launcher')
    parser.add_argument('--weights-dir',type=Path,help='Optional offline mirror of the four pinned encoder assets')
    parser.add_argument('--trust-test-proxy',action='store_true')
    parser.add_argument('--mobile-viewport',action='store_true')
    parser.add_argument('--report',type=Path)
    options=parser.parse_args()
    if not (options.build or options.check or options.failures): parser.error('Choose --build and/or --check')
    main(options)
