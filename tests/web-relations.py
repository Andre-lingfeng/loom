"""Reorder the public example without paying for a second analysis.
Run against a loopback build. All model responses here are local fixtures."""
import os
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("E2E_BASE", "http://127.0.0.1:3000").rstrip("/")
assert urlsplit(BASE).hostname in ("localhost", "127.0.0.1", "::1")
CHROME = os.getenv("CHROME_PATH") or shutil.which("chromium")
copilot = "尽快用 JavaScript 实现一个 HTTP 服务器"
metr = "实测结果是完成任务时间增加了 19%"


def main(browser):
    page = browser.new_page(viewport={"width": 1280, "height": 920}, service_workers="block")
    page.set_default_timeout(8500)
    sent, denied, errors = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def local(route):
        req = route.request
        if req.url.startswith(BASE + "/"):
            path = urlsplit(req.url).path
            if path == "/api/health":
                return route.fulfill(json={"features": {"cloud": {"relations": True, "generate": True}}})
            if req.method == "GET":
                return route.continue_()
            if path == "/api/relations":
                payload = req.post_data_json
                sent.append(payload)
                docs = payload["sources"]
                a = next(s for s in docs if copilot in s["text"])
                b = next(s for s in docs if metr in s["text"])
                row = dict(source=a["id"], target=b["id"], kind="related", strength=0.7,
                           reason="任务和人群不同", evidence=[copilot, metr])
                return route.fulfill(json={"relations": [row], "tokens": 320 + len(sent)})
            if path == "/api/generate":
                sent.append(req.post_data_json)
                if req.post_data_json["question"] == "平均候车时间怎样变化？":
                    raw = ("【库中依据】从12分钟缩短至8分钟，缩短4分钟[1]。"
                           "从12分钟缩短至8分钟，缩短5分钟[1]。【库外补充】无")
                    return route.fulfill(json={"text": raw, "tokens": 42})
                raw = "【库中依据】实测结果是完成任务时间增加了 19% [1]。"
                raw += "【库外补充】以下内容库中没有出处。建议采样 4 个周末，计算 95% 置信区间。"
                return route.fulfill(json={"text": raw, "tokens": 123})
        denied.append(req.method)
        return route.abort()

    def go(name):
        page.get_by_role("button", name=name, exact=True).click()

    page.route("**/*", local)
    page.goto(BASE + "/study")
    loc = page.locator
    loc("main.lm-main[aria-busy=false]").wait_for(timeout=25000)
    go("云端分析")
    go("云端重算")
    pair = loc(".lm-pair")
    expect(pair).to_contain_text("两段引文可定位")
    expect(loc(".lm-result-meta")).to_contain_text("321 tokens")
    expect(pair.locator("button b").first).to_contain_text("[1] GitHub Copilot")

    def adjust(clicks):
        go("调整素材")
        choice = loc("dialog .lm-option").filter(has_text="GitHub Copilot")
        for _ in range(clicks):
            choice.click()
        go("应用选择")
        expect(loc("dialog:visible")).to_have_count(0)

    adjust(2)  # Remove and re-add inside one uncommitted selection.
    expect(loc(".lm-cloud")).to_contain_text("没有再次调用模型")
    expect(pair.locator("button b").first).to_contain_text("[2] GitHub Copilot")
    expect(pair.locator("button b").last).to_contain_text("[1] METR")
    expect(loc(".lm-result-meta")).to_contain_text("321 tokens")
    assert len(sent) == 1
    for index, quote in enumerate([copilot, metr]):
        pair.locator(".lm-pair-sources button").nth(index).click()
        expect(loc("dialog .lm-reading mark").first).to_have_text(quote)
        go("关闭")
    go("核对这组证据")
    for quote in (copilot, metr):
        expect(loc("dialog")).to_contain_text(quote)
    go("关闭")
    for width in [1280, 390, 320]:
        page.set_viewport_size({"width": width, "height": 920})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert len(sent) == 1
    go("云端重算")
    expect(loc(".lm-result-meta")).to_contain_text("322 tokens")
    expect(loc(".lm-cloud")).not_to_contain_text("没有再次调用模型")
    assert len(sent) == 2
    assert [s["title"] for s in sent[0]["sources"]] == [s["title"] for s in sent[1]["sources"]][::-1]
    print("PASS reorder preserves evidence, endpoint indices, selected quotations and token count with zero calls. Explicit rerun sends one request.")
    go("云端问答")
    go("获取回答")
    expect(loc(".lm-cloud-results")).to_contain_text("增加了 19%")
    expect(loc(".lm-cloud-results")).not_to_contain_text("95%")
    expect(loc(".lm-claims summary")).to_contain_text("0 句需留意")
    assert len(sent) == 3
    go("关系与冲突")
    adjust(1)
    expect(pair).to_have_count(0)
    adjust(1)
    expect(pair).to_have_count(0)
    assert len(sent) == 3 and not errors and not denied, (len(sent), errors, denied)
    # Generated model opinions and estimates must not be persisted on reorder.
    assert "任务和人群不同" not in page.evaluate("JSON.stringify([localStorage,sessionStorage])")
    print("PASS unrelated warning removed. Unverified advice hidden. Changed selection clears results.")
    # Recompute only an explicit same-unit difference, without another model request.
    page.evaluate("""() => {
      const doc = {id: "timing", title: "车站记录", kind: "text", tags: [], createdAt: 10,
                   openedAt: 10, summary: "", text: "候车时间从 12 分钟缩短至 8 分钟。另一班次为 5 分钟。"};
      localStorage["loom.kb.v1"] = JSON.stringify([doc]);
      const book = JSON.parse(localStorage["loom.study.v1"]);
      book.studies[0].question = "平均候车时间怎样变化？";
      book.studies[0].ids = [doc.id];
      localStorage["loom.study.v1"] = JSON.stringify(book);
    }""")
    page.reload()
    loc("main.lm-main[aria-busy=false]").wait_for()
    go("云端分析")
    go("云端问答")
    go("获取回答")
    expect(loc(".lm-claims > summary")).to_contain_text("2 句 · 1 句需留意")
    loc(".lm-claims > summary").click()
    expect(loc(".lm-claim-list small").first).to_contain_text("12 − 8 = 4 分钟")
    expect(loc(".lm-claim-list .lm-flag")).to_contain_text("差值")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert len(sent) == 4 and not errors and not denied
    print("PASS local arithmetic and wrong differences with no additional model calls.")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=CHROME, headless=True)
        try:
            main(browser)
        finally:
            browser.close()
