"""Offline-browser paired comparison. Fixtures are synthetic; no inference API.
Mirror the five conversion files enumerated in v2-model-choice-report.json under
--models/onnx-community/<model>/... before running. Browser traffic is loopback.
"""
import argparse
import hashlib
import json
import statistics
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

import psutil
from playwright.sync_api import sync_playwright

QA = Path(__file__).resolve().parent
SITE = QA.parent.parent / "docs" / "rules"
CASES = QA / "v2-model-choice-cases.json"
REVISIONS = {
    "Qwen2.5-0.5B-Instruct": "22942cb7d7ba4cc81bb4673549ca4d4614469b5e",
    "Qwen2.5-1.5B-Instruct": "d54957e3af1be04546436e874a60fe386041b244",
}
FILES = ["config.json", "generation_config.json", "tokenizer_config.json",
         "tokenizer.json", "onnx/model_int8.onnx"]

INIT = """async name => {
  const {env,pipeline} = await import('/runtime/transformers.min.js');
  Object.assign(env,{allowRemoteModels:false,allowLocalModels:true,localModelPath:'/models/',
    useBrowserCache:false,useFSCache:false});
  Object.assign(env.backends.onnx.wasm,{numThreads:1,proxy:false,wasmPaths:location.origin+'/runtime/'});
  window.g = await pipeline('text-generation','onnx-community/'+name,{dtype:'int8',device:'wasm'});
}"""
INFER = r"""async ({story,ask,rules,answers}) => {
 const text = rules.join('\n')+'\n\nРассказ: '+story+'\n'+ask+'\n'+answers.map((s,i)=>(i+1)+'. '+s).join('\n');
 const prompts = [{role:'system',content:'Ты читаешь правила и сообщения игроков. Выбери ровно один самый обоснованный по рассказу вариант. Оценивай по содержанию, различай чужие цитаты, предположения, умысел и установленные действия. Ответь только цифрой выбранного варианта.'},{role:'user',content:text}];
 const opts=[1,2,3,4].map(n=>g.tokenizer.encode(String(n),{add_special_tokens:false})[0]);
 const choose=(_input,logits)=>{
   for(let i=0;i<logits.data.length;i++) if(!opts.includes(i)) logits.data[i]=-Infinity;
   return logits;
 };
 const inputTokens = g.tokenizer.apply_chat_template(prompts,{tokenize:true,add_generation_prompt:true,return_tensor:false}).length;
 const t=performance.now();
 const out=await g(prompts,{return_full_text:false,do_sample:false,max_new_tokens:1,logits_processor:[choose]});
 const generated=out[0].generated_text;
 const value=typeof generated==='string'?generated:generated.at(-1).content;
 return {option:Number(value),inputTokens,seconds:(performance.now()-t)/1000};
}"""


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, models, **kwargs):
        self.models = models
        super().__init__(*args, **kwargs)

    def translate_path(self, url):
        path = unquote(urlsplit(url).path).strip("/")
        return str((self.models / path[7:]) if path.startswith("models/") else (SITE / path))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


def model_assets(directory):
    def digest(path):
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()
    return {name: {"bytes": (directory / name).stat().st_size, "sha256": digest(directory / name)}
            for name in FILES}


def measure_tree(stop, samples):
    me = psutil.Process()
    while not stop.is_set():
        pss = 0
        for proc in me.children(recursive=True):
            try:
                pss += proc.memory_full_info().pss
            except (OSError, psutil.Error):
                pass
        samples.append(pss)
        stop.wait(.6)


def run(p, model, port, binary, cases, rules):
    browser = p.chromium.launch(executable_path=binary, args=["--disable-dev-shm-usage", "--no-sandbox",
        "--disable-background-networking", "--disk-cache-size=1"])
    samples, stop = [], threading.Event()
    monitor = threading.Thread(target=measure_tree, args=(stop, samples), daemon=True)
    monitor.start()
    rows = []
    rec = {"browser": browser.version, "revision": REVISIONS[model], "rows": rows}
    try:
        page = browser.new_page()
        def same_origin(route):
            if urlsplit(route.request.url).hostname == "127.0.0.1":
                route.continue_()
            else:
                route.abort()
                raise RuntimeError("unexpected external dependency")
        page.route("**/*", same_origin)
        page.goto(f"http://127.0.0.1:{port}/runtime/", wait_until="domcontentloaded")
        rec["baseTreeMiB"] = round(max(samples or [0]) / 2**20)
        started = time.perf_counter()
        page.evaluate(INIT, model)
        rec["prepareSeconds"] = round(time.perf_counter() - started, 2)
        for case in cases:
            passages = []
            for number in case["rules"]:
                rule = rules[number]
                lines = rule["text"].splitlines()
                passage = lines[0]
                if exceptions := next((line for line in lines if line.startswith("Исключения")), None):
                    passage += " " + exceptions
                passages.append(number+" "+rule["title"]+". "+passage)
            ans = page.evaluate(INFER, {**case, "rules": passages})
            row = dict(id=case["id"], actual=ans["option"], expected=case["correct"],
                       inputTokens=ans["inputTokens"], seconds=round(ans["seconds"], 3))
            rows.append(row)
            print(model, row, flush=True)
    except Exception as err:
        rec["error"] = str(err).splitlines()[0][:350]
        print(model, rec["error"], flush=True)
    finally:
        stop.set()
        monitor.join(5)
        rec["peakTreeMiB"] = round(max(samples or [0]) / 2**20)
        browser.close()
    rec["correct"] = sum(row["actual"] == row["expected"] for row in rows)
    rec["completed"] = len(rows)
    if rows:
        rec["medianSeconds"] = round(statistics.median(row["seconds"] for row in rows), 3)
    return rec


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--chrome", default="/usr/bin/chromium")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--candidate", choices=REVISIONS, action="append")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, models=args.models.resolve()))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    corpus = json.loads((SITE/"ai"/"corpus.json").read_bytes())
    cases = json.loads(CASES.read_bytes())
    result = {"method": "Direct Transformers.js / ONNX WASM INT8, one greedily selected numeric token among four options per question, fresh Chromium per model",
              "casesSHA256": hashlib.sha256(CASES.read_bytes()).hexdigest(), "models": {}}
    if args.output.exists():
        previous = json.loads(args.output.read_bytes())
        if previous["casesSHA256"] != result["casesSHA256"]:
            raise ValueError("Refusing to mix different question sets.")
        result["models"].update(previous["models"])
    try:
        for model in args.candidate or REVISIONS:
            assets = model_assets(args.models / "onnx-community" / model)
            with sync_playwright() as p:
                record = run(p, model, server.server_port, args.chrome, cases,
                             {rule["number"]:rule for rule in corpus["rules"]})
            record["assets"] = assets
            result["models"][model] = record
            args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    finally:
        server.shutdown()
