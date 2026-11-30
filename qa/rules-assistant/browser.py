"""Run against the built Pages site. Python Playwright + system Chromium are required."""
import argparse
from datetime import datetime, timezone
import io
import json
import re
import shutil
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs"
SCREENSHOTS = Path(__file__).parent / "screenshots"
SITUATION = "Игрок А обозвал меня идиотом в общем чате. Что говорит кодекс?"
FOLLOWUP = "Я не так объяснил. Игрок А ругался на собственную смерть, а не на меня. Что изменилось?"


@contextmanager
def pages_server():
    class Pages(SimpleHTTPRequestHandler):
        def translate_path(self, path):
            return super().translate_path(path.removeprefix("/olymp"))
        def log_message(self, fmt, *args):
            pass
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Pages, directory=str(ASSETS))) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()

def capture(page, filename):
    # Keep text readable on an actual browser screenshot and preserve CSS pixel sizes.
    with Image.open(io.BytesIO(page.screenshot(animations="disabled"))) as screen:
        screen.convert("RGB").save(SCREENSHOTS / filename, "WEBP", quality=90, method=6)

def scroll_to(page, element, inset=20):
    element.evaluate("(el, inset) => window.scrollTo({top: window.scrollY + el.getBoundingClientRect().top - inset, behavior:'instant'})", inset)
    page.wait_for_timeout(150)

class Network:
    """Record all requests. Never allow an external asset or user data to leave the browser."""
    def __init__(self, page, origin, mode="online"):
        self.mode = mode
        self.origin = origin
        self.blocked = []
        self.paths = []
        self.pending = []
        self.errors = []
        page.on("pageerror", lambda exc: self.errors.append(str(exc)))
        page.context.route(re.compile(r"^https?://"), self.route)

    def route(self, route):
        req = route.request
        path = urlparse(req.url).path
        self.paths.append(path)
        if (not req.url.startswith(self.origin + "/") or req.method not in ("GET", "HEAD")
                or req.post_data or any(text in unquote(req.url) for text in (SITUATION, FOLLOWUP))):
            self.blocked.append((req.method, path))
            return route.abort()
        if self.mode == "pending-worker" and path.endswith("/local-model-worker.mjs"):
            self.pending.append(route)
            return
        if self.mode in ("pending", "offline") and path.endswith(".json") and ("corpus" in path or "/rules/" in path):
            if self.mode == "pending":
                self.pending.append(route)
                return
            return route.fulfill(status=503, content_type="text/plain", body="offline")
        route.continue_()

    def wait_for_pending(self, page):
        # A slow mobile CPU can still be importing the engine when the cancel control appears.
        for _ in range(100):
            if self.pending:
                return
            page.wait_for_timeout(50)
        raise AssertionError(f"Expected request did not reach the controlled delay: {self.paths}")

    def verify(self):
        assert not self.errors, self.errors
        assert not self.blocked, self.blocked
        assert not any(re.search(r"\.(?:bin|onnx|safetensors|gguf|wasm)(?:$|/)", path, re.I) for path in self.paths), self.paths


def clean_layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    assert page.locator("#ra-message").evaluate("el => el.getBoundingClientRect().width <= innerWidth")
    for elt in page.locator("#rules-assistant :is(button,textarea,a):visible").all():
        rect = elt.bounding_box()
        if rect:
            assert rect["x"] >= -1 and rect["x"] + rect["width"] <= page.viewport_size["width"] + 1, (elt.inner_text(), rect)

def basic_desktop(browser, url, screenshots):
    ctx = browser.new_context(viewport={"width":1440,"height":1100}, reduced_motion="reduce",
                              permissions=["clipboard-read","clipboard-write"])
    page = ctx.new_page()
    net = Network(page, url)
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    button = page.locator("#ra-open")
    expect(button).to_be_visible()
    button.focus()
    button.press("Enter")
    field, submit = page.locator("#ra-message"), page.locator("#ra-send")
    expect(field).to_be_visible()
    examples = page.locator("#ra-examples button")
    examples.nth(2).click()
    expect(field).to_have_value("Какие сведения нужны для жалобы?")
    expect(page.locator(".ra-turn")).to_have_count(0)
    modes = page.locator("#ra-modes > summary")
    modes.click()
    expect(page.locator("#ra-model-info")).to_contain_text("загруз", timeout=10000)
    expect(page.locator("#ra-download")).to_be_visible()
    modes.click()
    field.fill(SITUATION)
    if screenshots:
        page.evaluate("scrollTo({top:0, behavior:'instant'})")
        capture(page, "desktop-input.webp")
    submit.click()
    first = page.locator("#ra-turn-1")
    expect(first).to_be_visible(timeout=10000)
    expect(first.locator('.ra-source[href$="#rule-2-1"]').first).to_be_visible()
    expect(first.locator(".ra-summary")).not_to_be_empty()
    expect(first.locator(".ra-tiers summary")).to_have_text("Возможные последствия")
    expect(first.locator(".ra-tiers li").last).to_contain_text("Мут 24 ч")
    clean_layout(page)
    first.get_by_role("button", name="Скопировать разбор").click()
    copied = page.evaluate("navigator.clipboard.readText()")
    assert "2.1" in copied and "rule-2-1" in copied and "автоматическ" in copied.lower()
    if screenshots:
        scroll_to(page, page.locator(".ra-heading"), 22)
        capture(page, "desktop-analysis.webp")

    # Existing book's filter hides 2.1. A citation must reveal it and return to the same conversation.
    page.locator("#book-q").fill("2.3")
    expect(page.locator("#rule-2-1")).to_be_hidden()
    go = first.locator('.ra-source[href$="#rule-2-1"]').first
    go.click()
    expect(page).to_have_url(re.compile(r'#rule-2-1$'))
    expect(page.locator("#rule-2-1")).to_be_in_viewport()
    page.locator("#rule-2-1 .ra-return").click()
    expect(first).to_be_in_viewport()
    quote = first.locator(".ra-quote details").first
    quote.locator("summary").click()
    expect(quote.locator("blockquote")).to_contain_text("Направленное унижение")
    first.get_by_role("button", name="Подготовить обращение").click()
    draft = page.locator("#ra-draft-text")
    expect(draft).to_be_visible()
    before = draft.input_value()
    assert before and "2.1" in before
    draft.fill(before + "\nДобавлю контекст перед отправкой.")
    expect(draft).to_have_value(re.compile("Добавлю контекст"))
    first.get_by_role("button", name="Уточнить ситуацию").click()
    field.fill(FOLLOWUP)
    submit.click()
    expect(page.locator("#ra-turn-2")).to_be_visible()
    second = page.locator("#ra-turn-2")
    followup_status = second.locator("[data-status]").evaluate_all("items => items.map(el=>el.dataset.status)")
    cited = second.locator("a.ra-source").evaluate_all("items => items.map(el=>el.hash)")
    assert "#rule-2-1" in cited and "allowed" in followup_status, (cited, followup_status)
    assert second.locator(".ra-summary").first.inner_text() != first.locator(".ra-summary").first.inner_text()
    storage = page.evaluate("JSON.stringify([localStorage,sessionStorage])")
    assert SITUATION not in storage and FOLLOWUP not in storage
    another = ctx.new_page()
    another.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    another.locator("#ra-open").click()
    expect(another.locator(".ra-turn")).to_have_count(0)
    expect(another.locator("#ra-message")).to_have_value("")
    another.close()
    page.reload(wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    expect(page.locator(".ra-turn")).to_have_count(0)
    net.verify()
    ctx.close()
    return ["Desktop keyboard entry", "local analysis citing 2.1", "copy", "filter-aware clause anchor and return",
            "published source text", "published sanction schedule", "editable appeal draft", "follow-up in same conversation", "desktop layout", "explicit model download consent", "quick prompt is editable",
            "dialogue isolated between tabs", "reload clears normal dialogue"]

def mobile_and_errors(browser, url, screenshots):
    ctx = browser.new_context(viewport={"width":390,"height":844}, device_scale_factor=1, has_touch=True,
                              is_mobile=True, reduced_motion="reduce")
    page = ctx.new_page()
    net = Network(page, url, mode="offline")
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    field, submit = page.locator("#ra-message"), page.locator("#ra-send")
    field.fill(SITUATION)
    clean_layout(page)
    if screenshots:
        scroll_to(page, page.locator("#rules-assistant"), 15)
        capture(page, "mobile-input.webp")
    page.set_viewport_size({"width":390,"height":460})
    field.focus()
    submit.scroll_into_view_if_needed()
    expect(submit).to_be_in_viewport()
    clean_layout(page)
    page.set_viewport_size({"width":390,"height":844})
    submit.click()
    retry = page.locator("#ra-retry")
    expect(retry).to_be_visible()
    expect(page.locator(".ra-turn")).to_have_count(0)
    expect(page.locator("#book-q")).to_be_attached()
    net.mode = "online"
    retry.click()
    first = page.locator("#ra-turn-1")
    expect(first).to_be_visible()
    expect(first.locator('.ra-source[href$="#rule-2-1"]').first).to_be_visible()
    expect(page.locator(".ra-turn")).to_have_count(1)
    clean_layout(page)
    if screenshots:
        scroll_to(page, first, 10)
        capture(page, "mobile-analysis.webp")
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#ra-new").click()
    expect(page.locator(".ra-turn")).to_have_count(0)
    assert field.input_value()==""
    net.verify()
    ctx.close()
    return ["mobile layout", "short viewport submit reachable", "real unavailable corpus path", "one retry result",
            "local analysis", "clear conversation", "only same-origin asset requests"]

def archive_link(browser, url):
    ctx = browser.new_context()
    page = ctx.new_page()
    net = Network(page, url)
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    page.locator(".ra-date summary").click()
    page.locator("#ra-date").fill("2026-11-24")
    page.locator("#ra-time").fill("15:00")
    page.locator("#ra-message").fill(SITUATION)
    page.locator("#ra-send").click()
    first = page.locator("#ra-turn-1")
    expect(first).to_be_visible()
    citation = first.locator('a[href*="archive/1.1-pre-beta/"][href$="#rule-2-1"]').first
    expect(citation).to_be_visible()
    with page.expect_popup() as opened:
        citation.click()
    archival = opened.value
    expect(archival.locator("#rule-2-1")).to_be_in_viewport()
    archival.close()
    expect(first).to_be_attached()
    net.verify()
    ctx.close()
    return ["dated situation uses archive", "archived clause opens with original conversation retained"]


def cancellation(browser, url):
    ctx = browser.new_context()
    page = ctx.new_page()
    net = Network(page, url, mode="pending")
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    field, submit = page.locator("#ra-message"), page.locator("#ra-send")
    field.fill(SITUATION)
    submit.click()
    cancel = page.locator("#ra-cancel")
    expect(cancel).to_be_visible()
    net.wait_for_pending(page)
    cancel.click()
    expect(submit).to_be_enabled()
    net.mode = "online"
    for route in net.pending:
        try:
            route.continue_()
        except Exception as error:
            if "cancel" not in str(error).lower() and "invalid interceptionid" not in str(error).lower():
                raise
    page.wait_for_timeout(300)
    expect(page.locator(".ra-turn")).to_have_count(0)
    expect(field).to_have_value(SITUATION)
    net.verify()
    ctx.close()
    return ["cancel outstanding source load", "stale completion discarded", "preserved composer text"]

def model_choice(browser, url, screenshots):
    ctx = browser.new_context()
    page = ctx.new_page()
    net = Network(page, url, mode="pending-worker")
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    page.locator("#ra-modes > summary").click()
    enable = page.locator("#ra-download")
    expect(enable).to_be_enabled()
    if screenshots:
        scroll_to(page, page.locator("#ra-panel"), 18)
        capture(page, "desktop-model-choice.webp")
    assert not net.pending
    enable.click()
    cancel = page.locator("#ra-stop-download")
    expect(cancel).to_be_visible()
    net.wait_for_pending(page)
    cancel.click()
    expect(enable).to_be_enabled()
    expect(page.locator("#ra-mode")).to_have_text("Быстрый разбор")
    expect(page.locator("#ra-download-status")).to_contain_text(re.compile("отмен", re.I))
    for route in net.pending:
        route.abort()
    net.verify()
    ctx.close()

    ctx = browser.new_context()
    ctx.add_init_script("Object.defineProperty(window, 'WebAssembly', {value:undefined, configurable:true})")
    page = ctx.new_page()
    net = Network(page, url)
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    page.locator("#ra-modes > summary").click()
    expect(page.locator("#ra-download-status")).to_contain_text(re.compile("быстры",re.I))
    expect(page.locator("#ra-download")).to_be_disabled()
    page.locator("#ra-message").fill(SITUATION)
    page.locator("#ra-send").click()
    expect(page.locator("#ra-turn-1")).to_be_visible()
    net.verify()
    ctx.close()
    return ["model details and opt-in", "cancel model startup before weight transfer",
            "unsupported WebAssembly simulation falls back to actual lite"]


def benchmark(browser, url):
    ctx = browser.new_context()
    page = ctx.new_page()
    net = Network(page, url)
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    values = page.evaluate("""async (short) => {
        const {analyzeSituation} = await import('./rules-engine.js');
        const revision = document.querySelector('#rules-assistant').dataset.corpusRevision;
        const long = short + ' ' + 'Всё происходило в общем чате сразу после похода в шахту. '.repeat(58);
        async function measure(message) {
            const start = performance.now();
            const out = await analyzeSituation({message,revision,mode:'lite',history:[],signal:new AbortController().signal});
            if (!out.result?.summary || !out.result.episodes.length) throw Error('Unexpected empty result');
            return Math.round((performance.now()-start)*10)/10;
        }
        return {coldMs:await measure(short), warmMs:await measure(short), longChars:long.length,
                longMs:await measure(long), simultaneousMs:await Promise.all([short,long,short,long].map(measure))};
    }""", SITUATION)
    net.verify()
    ctx.close()
    return values


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots", action="store_true")
    parser.add_argument("--chromium", default=shutil.which("chromium"))
    parser.add_argument("--webkit", metavar="PW_RUN_SH", help="also run the mobile flow in Playwright WebKit")
    parser.add_argument("--report", type=Path, help="also write the result JSON here")
    args = parser.parse_args()
    SCREENSHOTS.mkdir(exist_ok=True)
    with pages_server() as url, sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chromium, args=["--disable-dev-shm-usage"])
        try:
            checks = []
            checks += basic_desktop(browser, url, args.screenshots)
            checks += mobile_and_errors(browser, url, args.screenshots)
            checks += archive_link(browser, url)
            checks += cancellation(browser, url)
            checks += model_choice(browser, url, args.screenshots)
            report = {"dateUTC":datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      "analysis":"real in-browser lightweight engine",
                      "injectedFailures":["503 and delayed corpus asset", "delayed model worker", "WebAssembly unavailable"],
                      "chromium":browser.version, "tested":checks, "desktop":[1440,1100],
                      "mobile":[390,844], "reducedViewport":[390,460], "localEngineTiming":benchmark(browser, url)}
        finally:
            browser.close()
        if args.webkit:
            webkit = p.webkit.launch(executable_path=args.webkit)
            try:
                report["additionalBrowser"] = {"webkit":webkit.version,"tested":mobile_and_errors(webkit, url, False),
                                               "platform":"Linux WebKit, emulated mobile viewport"}
            finally:
                webkit.close()
    rendered = json.dumps(report, indent=2)
    print(rendered)
    if args.report:
        args.report.write_text(rendered + "\n")

if __name__ == "__main__":
    main()
