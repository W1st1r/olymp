"""Capture the visible quick-mode responses to a fixed set of ordinary messages.

Public baseline capture is opt-in. For candidate captures pass the local Pages URL.
No mock responses or programmatic engine calls are used.
"""
import argparse
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("device", Path(__file__).with_name("v2-device.py"))
device = importlib.util.module_from_spec(spec)
spec.loader.exec_module(device)
TURN_SETS = [
    ["Чел мою мать шлюхой назвал", "А если он это написал в личку?", "А если это уже третий раз?"],
    ["Он мою мамку обосрал"], ["Тип написал, что я дебил"], ["Он сказал матом, но никого не оскорблял"],
    ["Я цитирую оскорбление из жалобы"], ["Он меня убил, значит он читер"],
    ["Админ забрал мои вещи без объяснений"],
    ["Меня убили возле базы и забрали шмот", "А если это было во время разрешённой осады?"],
    ["Игрок меня оскорбил, а я ему в ответ угрожал"],
    ["Игрок убил меня около дома, забрал вещи, потом обозвал мою мать, а я в ответ начал ему угрожать"]
]


def capture(context, url, first_screen=None):
    page = context.new_page()
    requests = []
    context.on("request", lambda req: requests.append((req.method, urlsplit(req.url).netloc, bool(req.post_data))))
    response = page.goto(url, wait_until="domcontentloaded")
    assert response.status == 200
    bundle = page.locator('script[src*="rules-assistant.js"]').get_attribute("src")
    page.locator("#ra-open").click()
    requests.clear()
    results = []
    for messages in TURN_SETS:
        if results:
            device.clear(page)
        rows = []
        for turn, message in enumerate(messages, 1):
            card, elapsed = device.ask(page, message, turn)
            if first_screen and not results and turn == 1:
                device.screenshot(page, first_screen, card)
            rows.append({"input": message, "elapsedMs": elapsed,
                         "summary": card.locator(".ra-summary").first.inner_text(),
                         "status": card.locator("[data-status]").evaluate_all("els=>els.map(e=>e.dataset.status)"),
                         "anchors": card.locator("a.ra-source").evaluate_all("els=>[...new Set(els.map(e=>e.hash))]"),
                         "text": card.inner_text()})
        results.append(rows)
    assert all(method == "GET" and host == urlsplit(url).netloc and not has_body
               for method, host, has_body in requests), requests
    return {"bundle": bundle, "turns": results, "networkRequestsDuringDialogs": len(requests),
            "unexpectedRequests": 0}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", action="store_true", help="Capture 1.0.1 from the existing public site")
    parser.add_argument("--url", help="Built site on loopback")
    parser.add_argument("--out", required=True)
    parser.add_argument("--baseline-screenshot", action="store_true")
    args = parser.parse_args()
    if not args.before and not args.url:
        parser.error("Use --before or --url")
    url = device.REPORT_URL if args.before else args.url
    if not args.before and urlsplit(url).hostname not in ("localhost", "127.0.0.1", "::1"):
        parser.error("Candidate must use loopback")
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage", "--no-sandbox"])
        context = b.new_context(ignore_https_errors=True, viewport=device.SIZES["desktop"], reduced_motion="reduce")
        result = {"capturedAt": datetime.now(timezone.utc).isoformat(),
                  "source": url if args.before else "candidate on loopback",
                  "browser": "Chromium " + b.version, **capture(context, url, "desktop-before" if args.before and args.baseline_screenshot else None)}
        if args.before and "74535af10b06" not in result["bundle"]:
            raise RuntimeError("Public site is no longer the 1.0.1 baseline; existing capture remains valid")
        if not args.before:
            addressed, private, repeat = result["turns"][0]
            assert "#rule-2-1" in addressed["anchors"] and "24 ч" in addressed["text"]
            assert not re.search(r"Что именно сделал|Что именно сказали", addressed["text"], re.I)
            assert "#rule-2-1" in private["anchors"] and re.search(r"личн.{0,20}(переписк|сообщен)", private["text"], re.I)
            assert {"#section-1-11", "#section-1-12"} <= set(repeat["anchors"])
            assert result["turns"][3][0]["status"] == ["allowed"]
            assert result["turns"][4][0]["status"] == ["allowed"]
            assert result["turns"][5][0]["status"] == ["insufficient"]
            staff = result["turns"][6][0]
            assert {"#rule-4-1", "#rule-7-2"} <= set(staff["anchors"])
            assert not re.search(r"Какое основание.{0,30}указал", staff["text"], re.I)
            siege = result["turns"][7][1]["text"]
            assert re.search(r"противоположн|противобор|состав|разны.{0,9}клан", siege, re.I), siege
            assert re.search(r"крепост", siege, re.I)
            assert not re.search(r"Какой режим действовал", siege, re.I), siege
            assert {"#rule-2-1", "#rule-2-5"} <= set(result["turns"][8][0]["anchors"])
            assert len(result["turns"][-1][0]["status"]) == 4
        Path(args.out).write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
        print([(len(rows), rows[0]["status"], rows[0]["anchors"]) for rows in result["turns"]])
        context.close()
        b.close()
