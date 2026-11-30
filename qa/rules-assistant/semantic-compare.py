"""Evaluate the alternative E5 encoder against the same clauses and query gold.

Place the 4 pinned files listed below in --weights-dir. Local browser, no service.
The retriever uses the pooling and input convention of the respective model card.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import statistics
import subprocess
from time import monotonic
from playwright.sync_api import sync_playwright

spec=importlib.util.spec_from_file_location('semantic_qa',Path(__file__).with_name('semantic-browser.py'))
qa=importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
ID='Xenova/multilingual-e5-small'
REV='761b726dd34fb83930e26aab4e9ac3899aa1fa78'
FILES={
    'config.json':'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1',
    'tokenizer_config.json':'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
    'tokenizer.json':'0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
    'onnx/model_int8.onnx':'4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c'
}
def main(args):
    for name,digest in FILES.items():
        assert hashlib.sha256((args.weights_dir/name).read_bytes()).hexdigest()==digest,name
    server=qa.serve(args)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
            page=browser.new_page()
            page.goto('http://127.0.0.1:'+str(server.server_port))
            mark=monotonic()
            page.evaluate("""async()=>{
              const {env,pipeline}=await import('./runtime/transformers.min.js');
              Object.assign(env,{allowLocalModels:true,allowRemoteModels:false,localModelPath:'/'});
              Object.assign(env.backends.onnx.wasm,{numThreads:1,wasmPaths:new URL('/runtime/',location).href});
              const model=await pipeline('feature-extraction','weights',{device:'wasm',dtype:'int8',local_files_only:true});
              const {rankVector,quantize}=await import('./semantic-index.mjs');
              window.extract=async text=>{
                const output=await model(text,{pooling:'mean',normalize:true});
                const vector=output.data.slice(); output.dispose?.(); return vector;
              };
              window.fill=async rows=>{
                const vectors=new Int8Array(rows.length*384), norms=[];
                for(let i=0;i<rows.length;i++){
                   const v=quantize(await extract('passage: '+rows[i].text)); vectors.set(v,384*i); norms.push(Math.hypot(...v));
                }
                window.index={vectors,norms,numbers:rows.map(x=>x.number)};
              };
              window.search=async message=>rankVector(await extract('query: '+message),index,8).map(x=>x.number);
            }""")
            cold=round(monotonic()-mark,3)
            sets=json.loads(subprocess.check_output(['node','semantic-build.mjs','--entries'],cwd=qa.ROOT))
            page.evaluate('rows=>fill(rows)',sets[0]['rows'])
            results=[]
            cases=qa.load_queries(args.dev)
            for case in cases:
                start=monotonic()
                found=page.evaluate('q=>search(q)',case['message'])
                results.append({'id':case['id'],'expected':case['expected'],'retrieved':found,'seconds':round(monotonic()-start,3)})
            report={'model':ID,'revision':REV,'browser':'chromium','runtime':'Transformers.js 3.8.1 / WASM int8 single-thread',
                    'localMirrorPrepareSeconds':cold,**qa.retrieval_metrics(results,cases),
                    'medianSeconds':round(statistics.median(x['seconds'] for x in results),3),'total':len(results),'rows':results}
            args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
            print({k:v for k,v in report.items() if k!='rows'},flush=True)
            browser.close()
    finally:
        server.shutdown();server.server_close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dev',action='store_true')
    parser.add_argument('--weights-dir',type=Path,required=True)
    parser.add_argument('--report',type=Path,required=True)
    main(parser.parse_args())
