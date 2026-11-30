"""Reopen a prepared local WebKit/Chromium profile in a fresh process and use the cached model.

Supply an existing synthetic QA profile and its original loopback origin. All external
network is deliberately denied. User data from a production profile is not required.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import shutil
from time import perf_counter
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("device", Path(__file__).with_name("v2-device.py"))
device = importlib.util.module_from_spec(spec)
spec.loader.exec_module(device)


def run(args):
    if args.assets:
        device.legacy.ASSETS = args.assets.resolve(strict=True)
    host = urlsplit(args.url).hostname
    if host not in ("127.0.0.1", "localhost", "::1") or not args.profile.is_dir():
        raise ValueError("Expected an existing synthetic profile and loopback Pages URL on its original origin")
    with sync_playwright() as pw:
        engine = getattr(pw, args.engine)
        options = {"viewport": device.SIZES["phone"], "has_touch": True, "is_mobile": True,
                   "ignore_https_errors": False, "reduced_motion": "reduce"}
        if args.engine == "chromium":
            options.update(executable_path=args.bin or shutil.which("chromium"),
                           args=["--disable-dev-shm-usage", "--no-sandbox"])
        elif args.bin:
            options["executable_path"] = args.bin
        with engine.launch_persistent_context(str(args.profile), **options) as context:
            network = device.Network(context, args.url)
            page, errors = device.open_page(context, args.url)
            bundle = page.locator('script[src*="rules-assistant.js?v="]').get_attribute("src").split("?v=")[-1]
            if args.expected_bundle and args.expected_bundle != bundle:
                raise ValueError(f"Unexpected rules application bundle {bundle}")
            page.locator("#ra-modes > summary").click()
            info = page.locator("#ra-model-info")
            expect(info).to_contain_text(re.compile(r"\d.*МБ"))
            start = perf_counter()
            page.locator("#ra-download").click()
            expect(page.locator("#ra-download-status")).to_contain_text("готова", timeout=150000)
            ready = round(perf_counter() - start, 2)
            assert not network.external, "Previously verified assets should survive a browser restart"
            page.locator("#ra-modes > summary").click()
            page.locator("#ra-message").fill(device.OWNER)
            start = perf_counter()
            page.locator("#ra-send").click()
            card = page.locator("#ra-turns article").first
            expect(card).to_be_visible(timeout=150000)
            elapsed = round(perf_counter() - start, 2)
            expect(device.find_clause(card, "2.1")).to_be_visible()
            expect(card).to_contain_text("WebAssembly")
            expect(card).to_contain_text("24 ч")
            questions = card.locator(".ra-question").all_text_contents()
            assert questions and all(re.search(r"площадк|Minecraft OLYMP|в игре|Telegram|в чате", q, re.I)
                                     for q in questions), questions
            assert "Что именно сделал участник" not in card.inner_text()
            assert not network.external and not errors
            network.assert_private()
            return {"engine": args.engine, "bundle": bundle, "userAgent": page.evaluate("navigator.userAgent"),
                    "platform": "Linux; emulated phone viewport", "viewportCSS": device.SIZES["phone"],
                    "source": "built page in new process with existing real CacheStorage; all external requests denied",
                    "modelConsentDescription": info.text_content(),
                    "runtimePreparationFromDiskSeconds": ready, "ownerInferenceSeconds": elapsed,
                    "status": card.locator("[data-status]").evaluate_all("els=>els.map(e=>e.dataset.status)"),
                    "sources": card.locator("a.ra-source").evaluate_all("els=>[...new Set(els.map(e=>e.hash))]"),
                    "clarifications": questions, "noRepeatedQuestionsAboutAction": True, "externalRequests": 0}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--engine", choices=["webkit", "chromium"], default="webkit")
    cli.add_argument("--bin", help="Optional browser executable or WebKit pw_run.sh")
    cli.add_argument("--url", required=True)
    cli.add_argument("--profile", required=True, type=Path)
    cli.add_argument("--assets", type=Path, help="Static assets in another checkout on the same host")
    cli.add_argument("--expected-bundle", help="Assert the application version loaded into this tab")
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    summary = run(args)
    args.out.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
