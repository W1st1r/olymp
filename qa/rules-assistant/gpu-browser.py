"""Run a real WebLLM WebGPU analysis against the built Pages site. No provider API."""
import argparse
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import threading
import time
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
MESSAGE = "Игрок А обозвал меня идиотом в чате. Что говорит кодекс?"

def run(args):
    files = json.loads(subprocess.check_output(["node","--input-type=module","-e",
        "import {GPU_FILES} from './gpu-model-files.mjs';console.log(JSON.stringify(GPU_FILES));"], cwd=ROOT))
    mirror = {f["url"]: (args.weights / ("compiled.wasm" if f["url"].endswith(".wasm") else f["url"].split("/")[-1]))
              for f in files} if args.weights else {}
    class Site(SimpleHTTPRequestHandler):
        # Diagnostic-only, served locally: permit the named software adapter and measure
        # a single pass to completion. Normal Pages code always enforces 90 seconds.
        def do_GET(self):
            if args.swiftshader and urlparse(self.path).path.endswith("/gpu-model.mjs"):
                source = (ROOT / "docs/rules/gpu-model.mjs").read_text()
                assert "return !software && adapter.limits" in source
                altered = source.replace("return !software && adapter.limits","return adapter.limits").replace(
                    "const generationTimeout = 90000;", f"const generationTimeout = {args.diagnostic_seconds*1000};")
                self.send_response(200)
                self.send_header("Content-Type","text/javascript")
                self.end_headers()
                self.wfile.write(altered.encode())
                return
            super().do_GET()
        def translate_path(self, path):
            return super().translate_path(path.removeprefix("/olymp"))
        def log_message(self,*_):
            pass
    with ThreadingHTTPServer(("127.0.0.1", 0),partial(Site,directory=str(ROOT / "docs"))) as site, sync_playwright() as pw:
        thread = threading.Thread(target=site.serve_forever,daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{site.server_port}"
        flags = ["--disable-dev-shm-usage"]
        if args.swiftshader:
            flags += ["--enable-unsafe-webgpu","--use-vulkan=swiftshader","--enable-features=Vulkan"]
        browser = pw.chromium.launch(executable_path=args.chromium,args=flags)
        try:
            ctx = browser.new_context()
            page = ctx.new_page()
            downloads = []
            prepared = False
            def network(route):
                req = route.request
                if req.method != "GET" or req.post_data:
                    raise AssertionError("Unexpected request method/body")
                if req.url.startswith(origin + "/"):
                    return route.continue_()
                if prepared or req.url not in {f["url"] for f in files}:
                    raise AssertionError("Unexpected network request outside the download manifest")
                downloads.append(req.url)
                if req.url in mirror:
                    return route.fulfill(path=mirror[req.url],headers={"Access-Control-Allow-Origin":"*"})
                route.continue_()
            ctx.route("**/*",network)
            page.goto(origin + "/olymp/rules/")
            info = page.evaluate("""async () => {
                window.rules = await import('./rules-engine.js');
                window.gpu = await import('./gpu-model.mjs');
                const adapter = await navigator.gpu?.requestAdapter();
                return {supported:await gpu.canUseGPUModel(),adapter:adapter?.info?.description,
                        revision:document.querySelector('#rules-assistant').dataset.corpusRevision};
            }""")
            evidence = {"dateUTC":datetime.now(timezone.utc).isoformat(timespec="seconds"),"chromium":browser.version,
                        "swiftshader":args.swiftshader,"softwareDiagnostic":args.swiftshader,"appInferenceLimitSec":90,
                        "diagnosticLimitSec":args.diagnostic_seconds if args.swiftshader else 90,
                        "mirror":bool(args.weights),"device":info}
            if not info["supported"]:
                return evidence | {"status":"unavailable"}
            start = time.monotonic()
            page.evaluate("async () => {await rules.prepareModel({consent:true,backend:'webgpu'})}")
            prepared = True
            evidence.update(preparationMs=round((time.monotonic()-start)*1000), downloadCount=len(downloads))
            start = time.monotonic()
            try:
                out = page.evaluate("""async message => {
                    const r = await rules.analyzeSituation({message,mode:'model',revision:
                        document.querySelector('#rules-assistant').dataset.corpusRevision,history:[],
                        signal:new AbortController().signal});
                    return {mode:r.modeUsed,episodes:r.result.episodes.map(e=>({status:e.status,
                        ids:e.sources.map(s=>s.id), grounded:e.sources.some(s=>s.text.split('\\n').some(p=>p && e.explanation.includes('«'+p+'»')))}))};
                }""",MESSAGE)
                assert out["mode"]=="model" and any("rule-2-1" in e["ids"] and e["grounded"] for e in out["episodes"]),out
                evidence.update(status="passed",result=out)
            except Exception as err:
                evidence.update(status="inference_failed",error=str(err).splitlines()[0][:220])
            evidence["inferenceMs"] = round((time.monotonic()-start)*1000)
            evidence["withinAppLimit"] = evidence["status"]=="passed" and evidence["inferenceMs"]<=90000
            return evidence
        finally:
            browser.close()
            site.shutdown()
            thread.join()

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--weights",type=Path,help="optional byte-identical mirror for the immutable 12 files; the worker verifies SHA-256")
    p.add_argument("--swiftshader",action="store_true",help="exercise software WebGPU")
    p.add_argument("--diagnostic-seconds", type=int, choices=range(90,361), default=90,
                   help="software-only, bounded measurement; normal site always enforces 90 s")
    p.add_argument("--chromium",default=shutil.which("chromium"))
    p.add_argument("--report",type=Path)
    args=p.parse_args()
    result=run(args)
    text=json.dumps(result,ensure_ascii=False,indent=2)
    print(text)
    if args.report: args.report.write_text(text+"\n")
    raise SystemExit(0 if result["status"]=="passed" else 1)
