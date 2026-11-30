"""Measure actual browser module loading and search. No gameplay inputs are sent through HTTP."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright
import json,os,platform,sys
QA=Path(__file__).resolve().parent
ROOT=QA.parents[2]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        if self.path=='/': 
            self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(b'<!doctype html><title>Local synthetic QA</title>');return
        if self.path.split('?')[0] not in ['/light-russian.mjs','/light-morph.mjs','/light-sem-data.mjs']: self.send_error(404);return
        super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)
report={}
questions=[s.split('\t')[1] for s in (QA/'natural-variants.tsv').read_text().splitlines()]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
    engine=getattr(p,name)
    browser=(engine.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
       if name=='chromium' else engine.launch(executable_path=os.environ.get('OLYMP_WEBKIT') or None))
    context=browser.new_context(viewport={'width':390,'height':844} if name=='webkit' else {'width':1366,'height':900})
    page=context.new_page()
    gets=[]
    context.on('request',lambda r: gets.append(r.url))
    page.goto(url)
    before=len(gets)
    metrics=page.evaluate("""async questions=>{
      const start=performance.now();
      const m=await import('./light-russian.mjs');
      const moduleMs=performance.now()-start,mark=performance.now();
      const first=m.lightCandidates(questions[0]);
      const firstMs=performance.now()-mark;
      const ms=questions.map(q=>{const s=performance.now();const c=m.lightCandidates(q);if(c.length!==8)throw Error('missing');return performance.now()-s}).sort((a,b)=>a-b);
      return {moduleMs,firstMs,medianMs:ms[Math.floor(ms.length/2)],p95Ms:ms[Math.floor(ms.length*.95)],rows:ms.length,
              sampleLemmas:m.lemmas('по рынкам таскали сундуки'),firstCandidate:first[0].number};
    }""",questions)
    assert len(gets)-before==3
    assert all(s.startswith(url) for s in gets)
    report[name]={'version':browser.version,'host':platform.system(),'requestsAfterOpening':len(gets)-before,'external':0,**metrics}
    browser.close()
server.shutdown()
(QA/'mobile.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(report)
