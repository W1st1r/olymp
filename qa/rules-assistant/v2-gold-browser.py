"""Capture actual local-model decisions for the frozen OLYMP gold set, with user messages only in the browser."""
import argparse
import asyncio
import gzip
import hashlib
import json
import os
import re
from pathlib import Path
import subprocess
import time
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]


def jsonwrite(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    tmp.write_bytes(gzip.compress(encoded, compresslevel=1, mtime=0) if path.suffix == ".gz" else encoded)
    os.replace(tmp, path)


def fixtures(split, ids):
    cmd = ["node", "qa/rules-assistant/v2-gold.mjs", "--split", split, "--catalogue"]
    if ids:
        cmd.extend(["--ids", ids])
    items = json.loads(subprocess.check_output(cmd, cwd=ROOT))
    return [{"id": item["id"], "messages": [turn["message"] for turn in item["turns"]]} for item in items]


def served_hashes(url):
    assets = ("rules-engine.js", "rules-lite.mjs", "rules-language.mjs", "rules-search.mjs",
              "rules-social.mjs", "rules-world.mjs", "rules-dialog.mjs", "rules-followup.mjs",
              "rules-qualification.mjs", "local-model.mjs", "local-model-files.mjs",
              "local-model-worker.mjs", "local-model-prompt.mjs", "semantic-search.mjs",
              "semantic-worker.mjs", "semantic-index.mjs", "ai/archive-manifest.json")
    hashes = {}
    pending=list(assets)
    while pending:
        name=pending.pop()
        if name in hashes:
            continue
        with urlopen(urljoin(url,name),timeout=10) as response:
            data=response.read()
        hashes[name]=hashlib.sha256(data).hexdigest()
        if name.endswith((".mjs",".js")):
            # Build tools append a content version to imports and URL-based worker entry points.
            dependencies=re.findall(r"""['"]\./([a-z][a-z0-9.-]*\.(?:js|mjs))(?:\?v=[a-f0-9]+)?['"]""",data.decode("utf8"))
            pending.extend(n for n in dependencies if n not in hashes)
    return hashes


async def run(args):
    base = urlsplit(args.url)
    if base.scheme not in ("http", "https") or base.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError("A loopback fixture site is required")
    cases = fixtures(args.split, args.ids)
    if args.mandatory_and_holdout:
        cases = fixtures("dev", ",".join("D%03d" % i for i in range(1, 10))) + fixtures("holdout", None)
    if args.final_suite or args.order:
        order=args.order.split(",") if args.order else ["required","reserve","holdout"]
        if len(order)!=len(set(order)) or not all(s in ("required","dev","holdout","reserve","blind","audit") for s in order):
            raise ValueError("Invalid evaluation order")
        cases=[]
        for split in order:
            cases.extend(fixtures("dev", ",".join("D%03d" % i for i in range(1, 10))) if split=="required" else fixtures(split,None))
    if args.cases:
        if args.order or args.ids or args.final_suite or args.mandatory_and_holdout:
            raise ValueError("Use either an explicit conversation file or a named suite")
        cases=json.loads(args.cases.read_text())
        if not isinstance(cases,list) or not cases or any(
                not isinstance(case,dict) or not isinstance(case.get("id"),str) or
                not isinstance(case.get("messages"),list) or not 1<=len(case["messages"])<=12 or
                any(not isinstance(m,str) or not m.strip() or len(m)>4000 for m in case["messages"])
                for case in cases) or len({c["id"] for c in cases})!=len(cases):
            raise ValueError("Invalid evaluation conversation file")
    initial_assets = served_hashes(args.url)
    resumed = {}
    if args.resume:
        prior_meta = json.loads(args.resume_meta.read_text())
        prior_hashes=prior_meta.get("servedModuleHashes") or {}
        if (not prior_hashes or any(initial_assets.get(name)!=value for name,value in prior_hashes.items()) or
                prior_meta.get("changedDuringMeasurement") or
                prior_meta.get("semanticRequested") != args.embeddings or
                any(item != ["GET", base.netloc] for item in prior_meta.get("blockedRequestsDuringAnalysis", [])) or
                hashlib.sha256(args.resume.read_bytes()).hexdigest() != prior_meta.get("captureSHA256")):
            raise ValueError("Resume requires the verified same build, mode and capture")
        prior_bytes = args.resume.read_bytes()
        old_rows = json.loads(gzip.decompress(prior_bytes) if args.resume.suffix == ".gz" else prior_bytes)
        resumed = {(r["id"],r["turn"]):r for r in old_rows if (
            r.get("result") and not r.get("error") or
            args.keep_timeouts and r.get("error","").endswith("Error: timeout"))}
    queue = asyncio.Queue()
    rows = []
    for case in cases:
        incomplete = False
        for n in range(1,len(case["messages"])+1):
            if (case["id"],n) not in resumed:
                incomplete = True
            elif incomplete:
                raise ValueError("Cannot resume a later reply without its conversational predecessor")
            else:
                rows.append(resumed[(case["id"],n)])
        if incomplete:
            queue.put_nowait(case)
    fatal=asyncio.Event()
    active = False
    loaded_pages=[]
    retired=set()
    memory_events=[]
    cgroup_memory=Path("/sys/fs/cgroup/memory.current")
    async def watch_memory():
        if not args.retire_at_gib or not cgroup_memory.exists():
            return
        while True:
            await asyncio.sleep(.20)
            if len(loaded_pages)>1 and len(loaded_pages)-len(retired)>1:
                used=int(cgroup_memory.read_text())
                if used>=args.retire_at_gib*1024**3:
                    last=next(page for page in reversed(loaded_pages) if page not in retired)
                    retired.add(last)
                    memory_events.append({"time":time.time(),"usedBytes":used,"action":"retire one optional slot"})
                    await last.close()
    unsafe_requests = []
    prep = []
    async with async_playwright() as pw:
        ctx = await pw.chromium.launch_persistent_context(
            args.profile, executable_path=args.chromium, args=["--disable-dev-shm-usage", "--no-sandbox"],
            ignore_https_errors=args.trust_test_proxy, viewport={"width": 1200, "height": 900})
        try:
            async def traffic(route):
                req = route.request
                url = urlsplit(req.url)
                if active and url.scheme in ("http","https") and (
                        url.netloc != base.netloc or req.method != "GET" or
                        url.path not in canonical_paths or url.query and url.query != version_query or url.fragment):
                    # Only record the method/host; rejected URLs must not log a situation.
                    unsafe_requests.append([req.method,url.netloc])
                    await route.abort()
                else:
                    await route.continue_()

            # Intermediate full timestamps and URL fragments are not diagnostics.
            root_path = base.path if base.path.endswith("/") else base.path + "/"
            with urlopen(args.url,timeout=10) as response:
                document=response.read().decode("utf8")
            version_match=re.search(r'rules-assistant\.js\?v=([a-f0-9]{12})',document)
            if not version_match:
                raise ValueError("The site did not identify the expected versioned bundle")
            version_query = "v=" + version_match.group(1)
            static_names = set(initial_assets) | {
                "world-frames.mjs","procedure-frames.mjs","local-model-cache.mjs","semantic-files.mjs","semantic-vocabulary.mjs",
                "rules-morphology.mjs","rules-archive.js","gpu-model-files.mjs","gpu-model.mjs","gpu-model-worker.mjs",
                "runtime/transformers.min.js","runtime/ort-wasm-simd-threaded.jsep.wasm",
                "runtime/ort-wasm-simd-threaded.jsep.mjs", "ai/corpus.json"}
            canonical_paths = {root_path + name for name in static_names}
            await ctx.route("**/*", traffic)

            async def prepare():
                page = await ctx.new_page()
                loaded_pages.append(page)
                await page.goto(args.url)
                # The exact worker graphs are consumed as served by the release, not mocked.
                revision = await page.evaluate("""async () => {
                  window.goldEngine = await import('./rules-engine.js');
                  const manifest = await (await fetch('./ai/archive-manifest.json')).json();
                  return manifest.current.revision;
                }""")
                started = time.monotonic()
                info = await asyncio.wait_for(page.evaluate("""async ({embeddings})=>{
                  const model = await goldEngine.prepareModel({backend:'wasm',consent:true});
                  const embed = embeddings ? await goldEngine.prepareSemantic({consent:true}) : null;
                  return {name:model.name, model:model.modelId,revision:model.revision,
                    embed:embed?.name,embedRevision:embed?.revision};
                }""", {"embeddings":args.embeddings}), 900)
                prep.append({"revision":revision,"model":info,"ms":round((time.monotonic()-started)*1000)})
                if args.embeddings:
                    idx_path = await page.evaluate("""async revision=>{
                      const {indexFile}=await import('./semantic-index.mjs');
                      return new URL(indexFile(revision),document.baseURI).pathname;
                    }""", revision)
                    canonical_paths.add(idx_path)
                return page, revision

            # Sequential preparation shares the verified cache without downloading every weight twice.
            watch=asyncio.create_task(watch_memory())
            slots=[]
            for _ in range(args.jobs):
                try:
                    slot=await prepare()
                except Exception:
                    if loaded_pages[-1] in retired:
                        break
                    raise
                slots.append(slot)
            active = True
            finished=dict(resumed)
            async def worker(page, revision):
                while not queue.empty() and not fatal.is_set() and page not in retired:
                    try:
                        case = queue.get_nowait()
                    except asyncio.QueueEmpty:
                        return
                    history = []
                    for n,message in enumerate(case["messages"],1):
                        old = finished.get((case["id"],n))
                        if old:
                            if old.get("error"):
                                break
                            history.append({"message":message,"result":old["result"],"sourceRevision":old["revision"],"eventDate":""})
                            continue
                        stamp = time.monotonic()
                        row = {"id":case["id"],"turn":n,"engine":"error","revision":revision}
                        try:
                            answer = await asyncio.wait_for(page.evaluate("""async ({message,history,revision})=>{
                              const start=performance.now();
                              const answer=await goldEngine.analyzeSituation({message,history,revision,mode:'model'});
                              return {...answer,elapsedMs:Math.round(performance.now()-start)};
                            }""", {"message":message,"history":history,"revision":revision}), 270)
                            row.update({"engine":"local" if answer["modeUsed"]=="model" else answer["modeUsed"],
                                        "revision":answer["sourceRevision"],"result":answer["result"],
                                        "semanticUsed":bool(answer.get("semanticUsed")), "modelFailure":answer.get("modelFailure"),
                                        "searchDelayed":bool(answer.get("searchDelayed")), "elapsedMs":answer["elapsedMs"]})
                            history.append({"message":message,"result":answer["result"],
                                            "sourceRevision":answer["sourceRevision"],"eventDate":answer["eventDate"]})
                        except Exception as error:
                            if page in retired:
                                queue.put_nowait(case)
                                return
                            if page.is_closed() or "Target crashed" in str(error):
                                fatal.set()
                            row.update({"error": type(error).__name__+": "+str(error).splitlines()[0][:120],
                                        "elapsedMs":round((time.monotonic()-stamp)*1000)})
                        rows.append(row)
                        finished[(case["id"],n)]=row
                        jsonwrite(args.out, rows)
                        # Do not disclose closed questions or raw decisions during development.
                        if len(rows) % 10 == 0:
                            print("completed turns:",len(rows),flush=True)
                        if "error" in row or row.get("modelFailure"):
                            # The runtime intentionally disposes a timed out inference worker.
                            # Reopen it for the next independent case, never regenerate a semantic miss.
                            if not fatal.is_set():
                                try:
                                    await asyncio.wait_for(page.evaluate("""async () => {
                                      await goldEngine.prepareModel({backend:'wasm',consent:true});
                                    }"""),180)
                                except Exception:
                                    fatal.set()
                            if "error" in row:
                                break
            await asyncio.gather(*(worker(page,revision) for page,revision in slots))
            if not queue.empty() and not fatal.is_set():
                await worker(*slots[0])
            watch.cancel()
            final_assets = served_hashes(args.url)
            changed_assets = [name for name,value in initial_assets.items() if final_assets.get(name) != value]
            metadata = {"servedModuleHashes":initial_assets, "changedDuringMeasurement":changed_assets, "bundle":version_query[2:],
                        "chromium":ctx.browser.version, "site":args.url, "sessions":len(slots),"cases":len(cases),"resumedSuccesses":sum(bool(r.get("result")) for r in resumed.values()),
                        "resumedTimeouts":sum(bool(r.get("error")) for r in resumed.values()),
                        "expectedTurns":sum(len(c["messages"]) for c in cases),"attempted":len(rows),"prep":prep,"memoryEvents":memory_events,
                        "semanticRequested":args.embeddings,"blockedRequestsDuringAnalysis":unsafe_requests,
                        "errors":sum("error" in row for row in rows),
                        "captureSHA256":hashlib.sha256(args.out.read_bytes()).hexdigest()}
            jsonwrite(args.meta,metadata)
            print(json.dumps(metadata,ensure_ascii=False))
            if unsafe_requests or metadata["errors"] or changed_assets:
                raise SystemExit(2)
        finally:
            await ctx.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",required=True)
    parser.add_argument("--profile",required=True)
    parser.add_argument("--out",required=True,type=Path)
    parser.add_argument("--keep-timeouts",action="store_true",help="Retain real runtime timeouts as failures without another retry")
    parser.add_argument("--resume",type=Path,help="Verified prior capture; retry only missing technical results")
    parser.add_argument("--resume-meta",type=Path,help="Metadata of the prior capture")
    parser.add_argument("--meta",required=True,type=Path)
    parser.add_argument("--retire-at-gib",type=float,help="Retire an optional parallel slot if total cgroup memory reaches this many GiB")
    parser.add_argument("--jobs",type=int,default=1,choices=(1,2,3))
    parser.add_argument("--chromium",default="/usr/bin/chromium")
    parser.add_argument("--trust-test-proxy",action="store_true")
    parser.add_argument("--embeddings",action="store_true")
    parser.add_argument("--split",default="holdout",choices=("dev","holdout","reserve","blind","audit","all"))
    parser.add_argument("--ids",default="")
    parser.add_argument("--cases",type=Path,help="Explicit JSON list of conversation ids and their ordered messages")
    parser.add_argument("--mandatory-and-holdout",action="store_true")
    parser.add_argument("--order",help="E.g. required,blind,reserve,holdout; only use sealed sets on frozen builds")
    parser.add_argument("--final-suite",action="store_true",help="Required, second blind reserve, then first holdout")
    asyncio.run(run(parser.parse_args()))
