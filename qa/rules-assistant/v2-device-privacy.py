"""Check that an arbitrary synthetic message, a URL in it and its follow-up stay local."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import shutil
import uuid
from urllib.parse import unquote, urlparse

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("device", Path(__file__).with_name("v2-device.py"))
device = importlib.util.module_from_spec(spec)
spec.loader.exec_module(device)


def exercise(context, url, expected_bundle):
    network = device.Network(context, url)
    sockets = []
    def socket_attempt(route):
        sockets.append(urlparse(route.url).hostname)
        route.close()
    context.route_web_socket("**/*", socket_attempt)
    page, errors = device.open_page(context, url)
    bundle = page.locator('script[src*="rules-assistant.js?v="]').get_attribute("src").split("?v=")[-1]
    if bundle != expected_bundle:
        raise ValueError(f"Unexpected bundle {bundle}")
    # The marker and text are unique to this test process, never saved in the results file.
    marker = uuid.uuid4().hex
    link = "https://example.invalid/" + marker
    msg = "В общем чате игрок оскорбил мою семью. Пересказываю своими словами; у меня осталась ссылка " + link
    observed = []
    context.on("request", lambda r: observed.append((r.method, unquote(r.url), r.post_data)))
    reply, ms = device.ask(page, msg, 1)
    expect(reply.locator(".ra-user")).to_contain_text(marker)
    expect(device.find_clause(reply, "2.1")).to_be_attached()
    assert not reply.locator('a[href*="example.invalid"]').count()
    reply.get_by_role("button", name="Подготовить обращение").click()
    expect(page.locator("#ra-draft-text")).to_have_value(re.compile(marker))
    page.locator("#ra-draft-close").click()
    second, _ = device.ask(page, "Сохранил контекст этого случая. Я могу пожаловаться?", 2)
    expect(second).to_contain_text("Редакция")
    device.clear(page)
    assert marker not in page.evaluate("JSON.stringify([localStorage,sessionStorage])")
    assert not network.external and not sockets and not errors
    network.assert_private()
    assert all(method == "GET" and not data and marker not in target for method,target,data in observed)
    return {"mode":"lite", "applicationBundle":bundle, "visibleFirstResponseMs":ms, "messages":2,
            "permittedStaticGETsDuringConversation":len(observed), "externalRequests":0,
            "postRequests":0, "webSockets":0, "markerInRequests":False,
            "canaryLinkAutomaticallyFollowed":False, "markerInWebStorageAfterClear":False}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--url", required=True)
    cli.add_argument("--expected-bundle", required=True)
    cli.add_argument("--assets", required=True, type=Path)
    cli.add_argument("--webkit", help="Optional Playwright WebKit executable")
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    if urlparse(args.url).hostname not in ("127.0.0.1", "localhost", "::1"):
        cli.error("Expected loopback staging URL")
    device.legacy.ASSETS = args.assets.resolve(strict=True)
    out = {}
    with sync_playwright() as pw:
        for name in ("chromium", "webkit"):
            opts = {"executable_path": shutil.which("chromium"), "args": ["--disable-dev-shm-usage", "--no-sandbox"]} if name == "chromium" else {}
            if name == "webkit" and args.webkit:
                opts["executable_path"] = args.webkit
            with getattr(pw, name).launch(**opts) as browser:
                with browser.new_context(viewport=device.SIZES["phone"], has_touch=True, is_mobile=True) as context:
                    out[name] = {"version":browser.version, **exercise(context,args.url,args.expected_bundle)}
    args.out.write_text(json.dumps(out, indent=2) + "\n")
    print(json.dumps(out))
