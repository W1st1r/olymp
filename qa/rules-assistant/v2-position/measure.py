"""Measure a numeric answer with and without a fixed five-token assistant prefix."""
import argparse
import importlib.util
import json
import math
import threading
from functools import partial
from pathlib import Path

import psutil

QA = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("model_benchmark", QA / "v2-model-choice-benchmark.py")
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)

NEUTRAL = [
    {"story": "Кто-то решил уточнить формулировку.", "ask": "Какой ответ обоснован?",
     "answers": ["Недостаточно сведений о действии."] * 4, "rules": []},
    {"story": "Участники обсудили обычные условия.", "ask": "Какой вывод соответствует описанию?",
     "answers": ["Из сообщения это нельзя установить."] * 4, "rules": ["1.2"]},
    {"story": "Указана только дата разговора.", "ask": "Что известно по рассказу?",
     "answers": ["О событии пока ничего не сказано."] * 4, "rules": ["1.18"]},
]

MEASURE = r"""async ({story, ask, rules, answers}) => {
  const text = rules.join('\n')+'\n\nРассказ: '+story+'\n'+ask+'\n'+answers.map((s,i)=>(i+1)+'. '+s).join('\n');
  const prompt = [{role:'system', content:'Ты читаешь правила и сообщения игроков. Выбери ровно один самый обоснованный по рассказу вариант. Оценивай по содержанию, различай чужие цитаты, предположения, умысел и установленные действия. Ответь только цифрой выбранного варианта.'},{role:'user',content:text}];
  const encode = text => Array.from(g.tokenizer.encode(text, {add_special_tokens:false}), Number);
  const slots = [1,2,3,4].map(n => encode(String(n))[0]);
  const forced = encode('Выбираю вариант №');
  const heads = [];
  let step = 0, first;
  const start = performance.now();
  const capture = (_input, logits) => {
    if (step === 0 || step === forced.length) heads.push(slots.map(id => logits.data[id]));
    if (step === 0) first = performance.now() - start;
    if (step < forced.length) {
      const id = forced[step++];
      const score = logits.data[id];
      logits.data.fill(-Infinity);
      logits.data[id] = score;
    } else {
      const scores = heads[1];
      logits.data.fill(-Infinity);
      slots.forEach((id,i) => { logits.data[id] = scores[i]; });
      step++;
    }
    return logits;
  };
  const inputTokens = g.tokenizer.apply_chat_template(prompt, {tokenize:true, add_generation_prompt:true, return_tensor:false}).length;
  const compute = performance.now();
  const out = await g(prompt,{add_special_tokens:false, return_full_text:false, do_sample:false, max_new_tokens:forced.length+1, logits_processor:[capture]});
  const generated = out[0].generated_text;
  return {heads, forced, rawText:typeof generated === 'string' ? generated : generated.at(-1).content,
    prefillMs:first, inputTokens, seconds:(performance.now()-compute)/1000};
}"""


def prepare(case, rules):
    passages = []
    for number in case["rules"]:
        rule = rules[number]
        lines = rule["text"].splitlines()
        passage = lines[0]
        exceptions = next((line for line in lines if line.startswith("Исключения")), None)
        if exceptions:
            passage += " " + exceptions
        passages.append(number + " " + rule["title"] + ". " + passage)
    return {key: value for key, value in {**case, "rules": passages}.items()
            if key in ("ask", "story", "rules", "answers")}


def preserve_headroom(stop):
    """On constrained Linux CI, abort our own large renderer before a global OOM."""
    group = Path("/sys/fs/cgroup")
    maximum = group / "memory.max"
    if not maximum.is_file() or not maximum.read_text().strip().isdigit():
        return
    limit = int(maximum.read_text()) * .95
    parent = psutil.Process()
    while not stop.wait(.25):
        if int((group / "memory.current").read_text()) <= limit:
            continue
        for child in parent.children(recursive=True):
            try:
                if "--type=renderer" in child.cmdline() and child.memory_info().rss > 1.6 * 2**30:
                    child.kill()
                    return
            except psutil.Error:
                continue


def save(path, capture):
    path.write_text(json.dumps(capture, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--chrome", default="/usr/bin/chromium")
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    args.output_dir.mkdir(exist_ok=True, parents=True)
    path = args.output_dir / "captures.json"
    if path.exists():
        raise SystemExit("Choose a fresh output directory.")
    name = "Qwen2.5-0.5B-Instruct"
    storage = args.models.resolve()
    bench.verify_assets(storage, name, args.download)
    rules = {r["number"]: r for r in json.loads((bench.SITE / "ai/corpus.json").read_bytes())["rules"]}
    cases = json.loads((QA / "v2-model-choice-cases.json").read_bytes())
    server = bench.ThreadingHTTPServer(("127.0.0.1", 0), partial(bench.Static, models=storage))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    samples, stop = [], threading.Event()
    threading.Thread(target=bench.measure_tree, args=(stop, samples), daemon=True).start()
    threading.Thread(target=preserve_headroom, args=(stop,), daemon=True).start()
    result = {"model":name, "revision":bench.PINS[name]["revision"], "neutral":[], "cases":[]}
    try:
        with bench.sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=args.chrome,
                        args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking", "--disk-cache-size=1"])
            try:
                page = browser.new_page()
                page.route("**/*", lambda route: route.continue_()
                           if bench.urlsplit(route.request.url).hostname == "127.0.0.1" else route.abort())
                page.goto(f"http://127.0.0.1:{server.server_port}/runtime/", wait_until="domcontentloaded")
                page.evaluate(bench.INIT, name)
                for key, group in [("neutral", NEUTRAL), ("cases", cases)]:
                    for i, case in enumerate(group):
                        row = page.evaluate(MEASURE, prepare(case, rules))
                        if len(row["heads"]) != 2 or any(len(scores) != 4 or
                             any(not math.isfinite(s) for s in scores) for scores in row["heads"]):
                            raise ValueError("Missing model logits")
                        result[key].append({"id":case.get("id", f"N{i+1}"), "expected":case.get("correct"), **row})
                        save(path, result)
            finally:
                browser.close()
    finally:
        stop.set()
        server.shutdown()
        result["peakTreeMiB"] = round(max(samples or [0]) / 2**20)
        save(path, result)
