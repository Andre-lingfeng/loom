"""Run the frozen 16-question regression via the actual import and research dialogs.

Set E2E_BASE to a loopback production build, or set LOOM_LOCAL_FILE to the
standalone HTML. Every profile is new. No model keys or personal files are used.
"""
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("E2E_BASE", "http://127.0.0.1:3000").rstrip("/")
assert urlsplit(BASE).hostname in ("localhost", "127.0.0.1", "::1")
FILE = os.getenv("LOOM_LOCAL_FILE")
START = "https://local.loom.test/loom.html" if FILE else BASE + "/study"
CHROME = os.getenv("CHROME_PATH") or shutil.which("chromium")
DATA = (Path(__file__).resolve().parents[1] / "evals" / "retrieval-16.json").read_bytes()
assert hashlib.sha256(DATA).hexdigest() == "883e6c278a2584a52b6807ee7b089fcfe3dd5021d15e6a1f261363b1afcf1b9d"
SUITE = json.loads(DATA)
IDS = {title: key for key, title, _ in SUITE["docs"]}


def run(browser, reverse):
    page = browser.new_page(viewport={"width": 1320, "height": 910}, service_workers="block")
    page.set_default_timeout(10000)
    errors, denied, wrong = [], [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def guard(route):
        req = route.request
        if req.method == "GET":
            if FILE and req.url == START:
                return route.fulfill(path=FILE, content_type="text/html; charset=utf-8")
            if not FILE and req.url.startswith(BASE + "/"):
                return route.continue_()
        denied.append((req.method, urlsplit(req.url).hostname))
        return route.abort()

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    page.route("**/*", guard)
    page.goto(START)
    page.locator("main.lm-main[aria-busy=false]").wait_for(timeout=25000)
    files = [
        {"name": title + ".txt", "mimeType": "text/plain", "buffer": text.encode()}
        for _, title, text in SUITE["docs"]
    ]
    button("添加素材").click()
    button("文件").click()
    page.locator("dialog input[type=file]").set_input_files(files[::-1] if reverse else files)
    button("保存 8 份素材").click()
    page.locator("dialog[open]").wait_for(state="hidden")
    stored = page.evaluate('JSON.parse(localStorage["loom.kb.v1"])')
    assert all(any(d["title"] == t and d["text"] == v for d in stored) for _, t, v in SUITE["docs"])
    button("新建研究").click()
    expect(button("我的资料")).to_have_attribute("aria-pressed", "true")
    summary = page.locator(".lm-match-summary")
    for code, question, expected in SUITE["rows"]:
        page.locator("dialog textarea").fill(question)
        expect(summary).to_contain_text(re.compile(r"找到 \d+ 份相关素材|暂未找到匹配"))
        shown = sorted(IDS[t.strip()] for t in summary.locator("li span").all_text_contents()[:3])
        if shown != sorted(expected):
            wrong.append((code, expected, shown))
        shots = os.getenv("LOOM_TEST_SCREENSHOTS")
        if shots and not reverse:
            Path(shots).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=Path(shots) / f"retrieval-{code}.png", animations="disabled")
    page.close()
    assert not errors and not denied, (errors, denied)
    print("reverse" if reverse else "regular", len(SUITE["rows"]) - len(wrong), "/ 16", wrong)
    return wrong


if __name__ == "__main__":
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=CHROME, headless=True)
        try:
            failed = [run(browser, reverse) for reverse in (False, True)]
            assert not any(failed), failed
        finally:
            browser.close()
