"""User-facing UI checks on the built Pages site. All conversations are synthetic.

Requires Python Playwright, Pillow and the Playwright WebKit distribution. Network
failures below are deterministic injections; they are not mobile carrier measurements.
Usage: python qa/rules-assistant/v2-device.py [--url http://127.0.0.1:.../olymp/rules/]
"""
import argparse
from contextlib import ExitStack
from datetime import datetime, timezone
import importlib
import json
import os
from pathlib import Path
import re
import shutil
from time import perf_counter
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

legacy = importlib.import_module("browser")
ROOT = Path(__file__).resolve().parent
SCREENSHOTS = ROOT / "v2-device-screenshots"
OWNER = "Чел мою мать шлюхой назвал"
LOCATION = "Это было в общем игровом чате OLYMP."
CHEATS = "Он меня убил, значит он читер."
EPISODES = "Игрок убил меня около дома, забрал вещи, потом обозвал мою мать, а я в ответ начал ему угрожать"
REPORT_URL = "https://w1st1r.github.io/olymp/rules/"
SIZES = {"desktop": {"width": 1360, "height": 960}, "phone": {"width": 390, "height": 844},
         "tablet": {"width": 820, "height": 1060}}


class Network:
    """External connections stay blocked, including deliberately failed model downloads."""
    def __init__(self, context, url):
        self.origin = urlsplit(url).netloc
        self.mode = "normal"
        self.static = []
        self.external = []
        self.unexpected = []
        self.pending = []
        self.inference_error = None
        context.route(re.compile(r"^https?://"), self.route)

    def route(self, route):
        req = route.request
        target = urlsplit(req.url)
        if req.method != "GET" or req.post_data or any(s in unquote(req.url) for s in (OWNER, LOCATION, CHEATS, EPISODES)):
            self.unexpected.append(req.method + " " + target.path)
            return route.abort()
        if target.netloc == self.origin:
            relpath = unquote(target.path).removeprefix("/olymp/").lstrip("/")
            file = legacy.ASSETS / relpath
            if target.query and not re.fullmatch(r"v=[a-f\d]{8,64}", target.query):
                self.unexpected.append("unapproved query")
                return route.abort()
            if (not file.is_file() and not (file / "index.html").is_file()) or ".." in Path(relpath).parts:
                self.unexpected.append("unapproved local path")
                return route.abort()
            self.static.append(target.path)
            if self.inference_error and target.path.endswith("/local-model-worker.mjs"):
                # Fake only the worker transport; UI, rule selection, fallback and citations run normally.
                script = """
                  self.onmessage = ({data}) => {
                    const {id, task} = data;
                    if (task === 'prepare') self.postMessage({id, ok:true, result:{sessionOnly:true}});
                    else self.postMessage({id, ok:false, error:%s});
                  };
                """ % json.dumps(self.inference_error)
                return route.fulfill(status=200, content_type="text/javascript", body=script)
            if self.mode == "worker-oom" and target.path.endswith("/local-model-worker.mjs"):
                script = "self.onmessage = () => { throw new RangeError('simulated unavailable memory'); };"
                return route.fulfill(status=200, content_type="text/javascript", body=script)
            if self.mode == "no-corpus" and target.path.endswith("/ai/corpus.json"):
                return route.fulfill(status=503, body="source unavailable")
            return route.continue_()
        self.external.append(target.netloc + target.path)
        if self.mode in ("slow-assets", "broken-assets") and target.netloc == "huggingface.co" and "/resolve/" in target.path:
            if self.mode == "slow-assets":
                self.pending.append(route)
                return
            return route.abort("connectionreset")
        self.unexpected.append(req.method + " " + target.netloc + target.path)
        return route.abort()

    def assert_private(self):
        assert not self.unexpected, self.unexpected


def open_page(context, url):
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url, wait_until="domcontentloaded")
    page.locator("#ra-open").focus()
    page.locator("#ra-open").press("Enter")
    return page, errors


def ask(page, text, turn):
    start = perf_counter()
    page.locator("#ra-message").fill(text)
    page.locator("#ra-send").click()
    article = page.locator("#ra-turns article").nth(turn - 1)
    expect(article).to_be_visible()
    return article, round((perf_counter() - start) * 1000)


def find_clause(article, number):
    return article.locator(f'a[href$="#rule-{number.replace(".", "-")}"]').first


def clear(page):
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#ra-new").click()
    expect(page.locator("#ra-turns article")).to_have_count(0)
    expect(page.locator("#ra-message")).to_have_value("")


def screenshot(page, size, article, header=False):
    """Capture the ordinary live page. Scroll only, no CSS or DOM modifications."""
    SCREENSHOTS.mkdir(exist_ok=True)
    anchor = page.locator(".ra-heading") if size.startswith("desktop") or header else article
    legacy.scroll_to(page, anchor, 16)
    from io import BytesIO
    from PIL import Image
    with Image.open(BytesIO(page.screenshot(animations="disabled"))) as shot:
        shot.convert("RGB").save(SCREENSHOTS / (size + ".webp"), quality=90, method=6)


def exercise_chat(browser, url, size, screenshots, chromium):
    device = size != "desktop"
    opts = {"viewport": SIZES[size], "reduced_motion": "reduce", "is_mobile": device,
            "has_touch": device, "device_scale_factor": 1}
    if chromium and not device:
        opts["permissions"] = ["clipboard-read", "clipboard-write"]
    context = browser.new_context(**opts)
    network = Network(context, url)
    try:
        page, errors = open_page(context, url)
        page.locator("#ra-modes > summary").click()
        expect(page.locator("#ra-model-info")).to_contain_text(re.compile(r"\d.*МБ"))
        expect(page.locator("#ra-download")).to_be_enabled()
        page.locator("#ra-modes > summary").click()

        first, elapsed = ask(page, OWNER, 1)
        assert "Что именно сделал участник" not in first.inner_text()
        expect(find_clause(first, "2.1")).to_be_visible()
        expect(first).to_contain_text(re.compile(r"близк|мать|матери|родств", re.I))
        expect(first).to_contain_text("Редакция")
        expect(first).to_contain_text(re.compile(r"синхрониз|ознакомлен|вступ", re.I))
        expect(first).to_contain_text("24 ч")
        assert re.search(r"1 ч\b|1 час", first.inner_text(), re.I) and re.search(r"6 ч", first.inner_text(), re.I)
        assert not network.external
        legacy.clean_layout(page)
        if screenshots and (size != "tablet"):
            screenshot(page, size, first)
            if size == "phone":
                screenshot(page, "phone-header", first, header=True)

        find_clause(first, "2.1").click()
        expect(page).to_have_url(re.compile(r"#rule-2-1$"))
        page.locator("#rule-2-1 .ra-return").click()
        expect(first).to_be_in_viewport()
        first.get_by_role("button", name="Скопировать разбор").click()
        if chromium and not device:
            copied = page.evaluate("navigator.clipboard.readText()")
            assert "2.1" in copied and "rule-2-1" in copied and OWNER in copied
        first.get_by_role("button", name="Подготовить обращение").click()
        draft = page.locator("#ra-draft-text")
        expect(draft).to_have_value(re.compile(r"2\.1"))
        draft.fill(draft.input_value() + "\n[Проверено составителем]")
        expect(draft).to_have_value(re.compile("Проверено составителем"))
        page.locator("#ra-draft-close").click()
        second, warm_ms = ask(page, LOCATION, 2)
        expect(find_clause(second, "2.1")).to_be_attached()
        assert not re.search(r"это (?:было|произошло) (?:в игровом|на официальной).*\?", second.inner_text(), re.I)
        clear(page)
        cautious, _ = ask(page, CHEATS, 1)
        expect(find_clause(cautious, "3.1")).to_be_attached()
        uncertain = cautious.locator('[data-status="insufficient"]').first
        expect(uncertain).to_be_visible()
        color = uncertain.evaluate("el => getComputedStyle(el).color")
        r, g, b = map(int, re.findall(r"\d+", color)[:3])
        assert not (g > r + 8 and g > b + 8), color
        if device:
            page.set_viewport_size({"width": SIZES[size]["width"], "height": 420})
            page.locator("#ra-message").focus()
            page.locator("#ra-send").scroll_into_view_if_needed()
            expect(page.locator("#ra-send")).to_be_in_viewport()
            legacy.clean_layout(page)
        clear(page)
        multi, _ = ask(page, EPISODES, 1)
        for number in ("5.4", "4.1", "2.1", "2.5"):
            expect(find_clause(multi, number)).to_be_attached()
        assert "Что именно сделал участник" not in multi.inner_text()
        legacy.clean_layout(page)
        clear(page)
        assert not network.external
        network.assert_private()
        assert not errors, errors
        return {"size": size, "viewportCSS": SIZES[size], "firstRoundTripMs": elapsed,
                "followupMs": warm_ms, "inconclusiveTextColor": color, "externalRequests": 0,
                "checks": ["opt-in and disclosed size", "owner example + linked three-step schedule",
                           "active edition state", "clause navigation and return", "copy control and editable draft",
                           "scope clarification", "neutral uncertainty", "four separately grounded actions", "history reset", "layout and focus"]}
    finally:
        context.close()


def slower_cpu(browser, url):
    """Chromium's CPU slowdown is a repeatable stress condition, not an iOS device."""
    with browser.new_context(viewport=SIZES["phone"], has_touch=True, is_mobile=True) as context:
        network = Network(context, url)
        page, errors = open_page(context, url)
        cdp = context.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        short, first = ask(page, OWNER, 1)
        expect(find_clause(short, "2.1")).to_be_visible()
        clear(page)
        complex_turn, second = ask(page, EPISODES, 1)
        assert sum(find_clause(complex_turn, n).count() for n in ("5.4", "4.1", "2.1", "2.5")) == 4
        assert not network.external and not errors
        network.assert_private()
        return {"slowdown": 4, "ownerRoundTripMs": first, "fourEpisodesRoundTripMs": second}


def inference_fallback(browser, url, error):
    with browser.new_context(viewport=SIZES["phone"], is_mobile=True, has_touch=True) as context:
        network = Network(context, url)
        network.inference_error = error
        page, errors = open_page(context, url)
        page.locator("#ra-modes > summary").click()
        expect(page.locator("#ra-download")).to_be_enabled()
        page.locator("#ra-download").click()
        expect(page.locator("#ra-mode")).to_contain_text("Умный")
        page.locator("#ra-modes > summary").click()
        reply, elapsed = ask(page, OWNER, 1)
        expect(reply.locator(".ra-user")).to_contain_text(OWNER)
        expect(find_clause(reply, "2.1")).to_be_visible()
        expect(reply).to_contain_text("Этот ответ подготовлен в быстром режиме")
        expect(reply).to_contain_text({"invalid_response": "не прошёл проверку",
                                       "timeout": "Время ожидания истекло",
                                       "unavailable": "Локальная модель недоступна"}[error])
        expect(page.locator("#ra-mode")).to_have_text("Быстрый разбор")
        expect(page.locator("#ra-turns article")).to_have_count(1)
        expect(page.locator("#ra-errors")).to_be_hidden()
        next_reply, _ = ask(page, LOCATION, 2)
        expect(find_clause(next_reply, "2.1")).to_be_attached()
        assert "Этот ответ подготовлен в быстром режиме" not in next_reply.inner_text()
        assert not network.external and not errors
        network.assert_private()
        return {"injectedWorkerResult": error, "fallbackDisplayed": True,
                "firstResponseMs": elapsed, "turnsAfterFollowup": 2,
                "externalRequests": 0, "realModelInference": False}


def exercise_failures(browser, url):
    context = browser.new_context()
    network = Network(context, url)
    try:
        page, errors = open_page(context, url)
        network.mode = "no-corpus"
        page.locator("#ra-message").fill(OWNER)
        page.locator("#ra-send").click()
        expect(page.locator("#ra-error-text")).to_contain_text(re.compile("редакци|правил", re.I))
        expect(page.locator("#ra-turns article")).to_have_count(0)
        network.mode = "normal"
        page.locator("#ra-retry").click()
        expect(find_clause(page.locator("#ra-turns article").first, "2.1")).to_be_visible()
        clear(page)

        page.locator("#ra-modes > summary").click()
        expect(page.locator("#ra-download")).to_be_enabled()
        assert not network.external
        network.mode = "slow-assets"
        page.locator("#ra-download").click()
        for _ in range(100):
            if network.pending:
                break
            page.wait_for_timeout(60)
        assert network.pending, "expected a request for a pinned model file after consent"
        expect(page.locator("#ra-stop-download")).to_be_visible()
        page.locator("#ra-stop-download").click()
        expect(page.locator("#ra-download")).to_be_enabled()
        for route in network.pending:
            route.abort()
        network.pending.clear()
        expect(page.locator("#ra-download-status")).to_contain_text(re.compile("отмен", re.I))
        network.mode = "broken-assets"
        page.locator("#ra-download").click()
        expect(page.locator("#ra-download-status")).to_contain_text(re.compile("не удалось|ошибк", re.I))
        expect(page.locator("#ra-mode")).to_have_text("Быстрый разбор")
        external_after_consent = len(network.external)
        assert external_after_consent >= 2
        network.mode = "worker-oom"
        page.locator("#ra-download").click()
        expect(page.locator("#ra-download-status")).to_contain_text(re.compile("не удалось|ошибк", re.I))
        expect(page.locator("#ra-download")).to_be_enabled()
        network.mode = "normal"
        first, _ = ask(page, OWNER, 1)
        expect(find_clause(first, "2.1")).to_be_visible()
        assert external_after_consent == len(network.external)
        network.assert_private()
        assert all("simulated unavailable memory" in error for error in errors), errors
    finally:
        context.close()
    context = browser.new_context()
    context.add_init_script("Object.defineProperty(navigator, 'deviceMemory', {value: 1, configurable:true});"
                            "Object.defineProperty(navigator, 'gpu', {value: undefined, configurable:true})")
    try:
        network = Network(context, url)
        page, errors = open_page(context, url)
        page.locator("#ra-modes > summary").click()
        expect(page.locator("#ra-download-status")).to_contain_text(re.compile("недоступ|быстры", re.I))
        expect(page.locator("#ra-download")).to_be_disabled()
        article, _ = ask(page, OWNER, 1)
        expect(find_clause(article, "2.1")).to_be_visible()
        assert not network.external and not errors
        network.assert_private()
    finally:
        context.close()
    return {"checks": ["missing clause corpus -> error", "single retry success", "slow model request after consent",
                       "cancel and reset worker", "broken download -> retryable error", "simulated worker allocation error", "working lite after failure",
                       "simulated 1 GB device -> disabled model and working lite"],
            "networkFailureInjections": ["503 on corpus.json", "pause static model GET", "abort model GET"],
            "simulatedMemorySignalGB": 1, "workerAllocationFailureSimulated": True, "modelRequestsAfterExplicitConsent": external_after_consent}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", help="Optional local Pages URL")
    parser.add_argument("--chromium", default=shutil.which("chromium"))
    parser.add_argument("--webkit", default=os.environ.get("WEBKIT_BIN"),
                        help="Optional local Playwright WebKit executable (pw_run.sh)")
    parser.add_argument("--assets", type=Path, help="Local static-file allowlist when --url serves another checkout")
    parser.add_argument("--expected-bundle", help="Assert the built application hash")
    parser.add_argument("--screenshots", action="store_true")
    parser.add_argument("--out", type=Path, default=ROOT / "v2-device-results.json")
    args = parser.parse_args()
    if args.url and urlsplit(args.url).hostname not in ("localhost", "127.0.0.1", "::1"):
        parser.error("--url must be a loopback HTML staging page")
    if args.assets:
        legacy.ASSETS = args.assets.resolve(strict=True)
    with ExitStack() as stack:
        url = args.url or stack.enter_context(legacy.pages_server()) + "/olymp/rules/"
        pw = stack.enter_context(sync_playwright())
        report = {"capturedAt": datetime.now(timezone.utc).isoformat(),
                  "target": "built GitHub Pages site, served on loopback", "browsers": {},
                  "devices": "emulated viewports; no physical iPhone or iPad"}
        for name in ("chromium", "webkit"):
            engine = getattr(pw, name)
            opts = {"executable_path": args.chromium, "args": ["--disable-dev-shm-usage", "--no-sandbox"]} if name == "chromium" else {}
            if name == "webkit" and args.webkit:
                opts["executable_path"] = args.webkit
            with engine.launch(**opts) as browser:
                sizes = ["desktop", "phone"] if name == "chromium" else ["phone", "tablet"]
                report["browsers"][name] = {
                    "version": browser.version,
                    "inferenceFailureInjection": [inference_fallback(browser, url, error) for error in
                                                 (["unavailable","invalid_response"] if name == "chromium" else ["timeout"])],
                    "chat": [exercise_chat(browser, url, size, args.screenshots and name == "chromium", name == "chromium") for size in sizes],
                    "failures": exercise_failures(browser, url) if name == "chromium" else None,
                    "throttledChromium": slower_cpu(browser, url) if name == "chromium" else None,
                    "liteEngineLatencyMs": legacy.benchmark(browser, url.split("/olymp/")[0])}
        from html.parser import HTMLParser
        from urllib.request import urlopen
        class Entry(HTMLParser):
            bundle = None
            def handle_starttag(self, tag, attrs):
                src = dict(attrs).get("src", "")
                if tag == "script" and "rules-assistant.js?v=" in src:
                    self.bundle = src.split("?v=")[-1]
        entry = Entry()
        with urlopen(url, timeout=10) as response:
            entry.feed(response.read().decode())
        if not entry.bundle or (args.expected_bundle and args.expected_bundle != entry.bundle):
            raise ValueError(f"Unexpected bundle {entry.bundle}")
        report["bundle"] = entry.bundle
        args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
        print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
