"""Exercise the real browser decoder with synthetic cases. Local HTTP(S) staging only."""
import argparse
import asyncio
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]

async def run(args):
    if urlparse(args.url).hostname not in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Expected a loopback static staging server')
    catalogue_script = ("import {cases} from './qa/rules-assistant/cases.mjs'; "
                        "import {holdoutCases} from './qa/rules-assistant/holdout.mjs'; "
                        "console.log(JSON.stringify([...cases,...holdoutCases]));")
    cases = json.loads(subprocess.check_output(['node','--input-type=module','-e',catalogue_script], cwd=ROOT))
    selected = args.cases.split(',') if args.cases else []
    priority = ['Q13','Q15','Q32','Q50']
    cases = [c for c in cases if not selected or c['id'] in selected]
    cases.sort(key=lambda c:priority.index(c['id']) if c['id'] in priority else len(priority))
    queue = asyncio.Queue()
    for c in cases:
        for rep in range(c.get('repeat',1)):
            queue.put_nowait((c,rep+1))
    rows = []
    async with async_playwright() as playwright:
        context = await playwright.chromium.launch_persistent_context(args.profile, executable_path=args.chromium,
            ignore_https_errors=args.trust_test_proxy, args=['--disable-dev-shm-usage','--no-sandbox'])
        async def worker(index):
            page = await context.new_page()
            await page.goto(args.url)
            revision = await page.evaluate("""async () => {
                window.engine = await import('./rules-engine.js');
                return (await (await fetch('./ai/archive-manifest.json')).json()).current.revision;
            }""")
            await page.evaluate("async()=>{await engine.prepareModel({consent:true})}")
            while not queue.empty():
                try: c,rep = queue.get_nowait()
                except asyncio.QueueEmpty: break
                history = []
                for n,t in enumerate(c['turns'],1):
                    row={'id':c['id'],'repetition':rep,'turn':n,'engine':'error'}
                    try:
                        answer = await page.evaluate("""async req => {
                            const mark = performance.now();
                            const answer = await engine.analyzeSituation(req);
                            return {...answer, elapsedMs: Math.round(performance.now()-mark)};
                        }""", {'message':t['message'],'eventDate':t.get('eventDate'),'history':history,
                               'revision':revision,'mode':'model'})
                        row.update({'engine':'local' if answer['modeUsed']=='model' else 'lite',
                                    'result':answer['result'],'revision':answer['sourceRevision'],'elapsedMs':answer['elapsedMs']})
                        history.append({'message':t['message'],'result':answer['result'],
                                        'sourceRevision':answer['sourceRevision'],'eventDate':answer['eventDate']})
                    except Exception as error:
                        row['error']=str(error).splitlines()[0][:200]
                    rows.append(row)
                    tmp=Path(str(args.output)+'.tmp')
                    tmp.write_text(json.dumps(rows,ensure_ascii=False))
                    os.replace(tmp,args.output)
                    print(index,c['id'],rep,n,row['engine'],row.get('elapsedMs',''),flush=True)
                    if 'error' in row: break
            await page.close()
        await asyncio.gather(*(worker(i+1) for i in range(args.jobs)))
        await context.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--url',required=True,help='URL of built /rules/ directory under loopback staging')
    cli.add_argument('--profile',required=True,help='Isolated Chromium profile. Model cache may use 520 MB.')
    cli.add_argument('--output',type=Path,required=True)
    cli.add_argument('--chromium',default='/usr/bin/chromium')
    cli.add_argument('--cases',help='Optional comma-separated fixture IDs')
    cli.add_argument('--jobs',type=int,default=1,choices=[1,2,3])
    cli.add_argument('--trust-test-proxy',action='store_true',help='Only for explicit QA TLS interception')
    asyncio.run(run(cli.parse_args()))
