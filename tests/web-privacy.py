"""Synthetic network boundaries for the web UI. Only a loopback app and
in-process Playwright fixtures are allowed. No real account or token required.
"""

import json
import os
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("E2E_BASE", "http://127.0.0.1:3000").rstrip("/")
assert urlsplit(BASE).hostname in ("localhost", "127.0.0.1", "::1")
CHROME = os.getenv("CHROME_PATH") or shutil.which("chromium")


def main(browser):
    ctx = browser.new_context(viewport={"width": 1300, "height": 900}, service_workers="block")
    sent, denied, errors = [], [], []

    def guard(route):
        req = route.request
        path = urlsplit(req.url).path
        if req.url.startswith(BASE + "/"):
            if req.method == "GET":
                return route.continue_()
            if req.method == "POST":
                sent.append((path, req.post_data_json))
                if path == "/api/relations":
                    return route.fulfill(json={"relations": [], "tokens": 15})
                if path == "/api/llm/test":
                    return route.fulfill(
                        json={"ok": True, "model": "server-alias", "latencyMs": 35}
                    )
                if path == "/api/ingest":
                    return route.fulfill(
                        json={"title": "江畔纪事", "text": "测试网页正文。", "truncated": True}
                    )
                if path == "/api/vision":
                    return route.fulfill(json={"text": "测试图片转录", "model": "vision"})
        denied.append((req.method, path))
        return route.abort()

    ctx.route("**/*", guard)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errors.append(str(e)[:100]))
    p.set_default_timeout(18000)

    def btn(name):
        return p.get_by_role("button", name=name, exact=True)

    def click(name):
        btn(name).click()

    def model():
        return p.evaluate("JSON.parse(localStorage.getItem('loom.llm.v1'))")

    def stored():
        return p.evaluate("JSON.parse(localStorage['loom.kb.v1'])")

    p.goto(BASE + "/kb/settings", timeout=60000)
    key = p.get_by_placeholder("sk-…", exact=True)
    key.fill("dummy-browser-token")
    click("测试连接")
    expect(p.get_by_text("连接成功", exact=False).first).to_be_visible()
    assert model() is None
    endpoint, payload = sent.pop(0)
    assert endpoint == "/api/llm/test" and set(payload) == {"apiKey", "model", "baseUrl"}
    assert payload["apiKey"] == "dummy-browser-token" and payload["model"] != "server-alias"
    p.evaluate(
        """()=>{
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='loom.llm.v1')throw new DOMException('blocked','QuotaExceededError');
        return put.call(this,k,v)
      };
      window.allowConfig=()=>{Storage.prototype.setItem=put};
    }"""
    )
    click("保存配置")
    expect(p.locator("p[role=alert]")).to_contain_text("配置未保存")
    assert model() is None
    p.evaluate("allowConfig()")
    click("保存配置")
    expect(p.get_by_text("已保存", exact=True)).to_be_visible()
    assert model()["model"] == payload["model"]
    click("OpenAI")
    expect(key).to_have_value("")
    assert model()["apiKey"] == "dummy-browser-token"
    key.fill("dummy-new-token")
    click("智谱 GLM-4V-Flash")
    expect(btn("测试视觉模型")).to_be_disabled()
    click("清除")
    assert model() is None and sent == []
    print(
        "PASS test without persistence, rejected writes, explicit save, service change, separate visual key, clear"
    )

    p.goto(BASE + "/study")
    p.locator("main.lm-main[aria-busy=false]").wait_for()
    initial = stored()
    click("添加素材")
    click("网页")
    p.get_by_label("网页地址").fill("https://example.org/record#section-12")
    p.get_by_label("收藏理由", exact=False).fill("local-only detail")
    assert sent == []
    click("提取网页正文")
    expect(p.get_by_label("素材正文")).to_have_value("测试网页正文。")
    expect(p.locator("dialog .lm-ingest-note")).to_contain_text("2 万字")
    assert sent == [("/api/ingest", {"url": "https://example.org/record"})] and stored() == initial
    sent.clear()
    click("保存素材")
    p.locator("dialog[open]").wait_for(state="hidden")
    assert stored()[0]["url"].endswith("#section-12")
    print(
        "PASS address-only extraction, fragment and intent stay local, truncation notice and explicit save"
    )

    # A synthetic screenshot is sufficient to exercise the real image codec.
    png = p.locator(".lm-hero").screenshot(animations="disabled")
    click("添加素材")
    click("图片")
    p.locator("dialog input[type=file]").set_input_files(
        {"name": "local-only.png", "mimeType": "image/png", "buffer": png}
    )
    expect(p.locator("dialog img")).to_be_visible()
    assert sent == []
    click("识别文字")
    expect(p.get_by_label("素材正文")).to_have_value("测试图片转录")
    path, data = sent.pop(0)
    assert path == "/api/vision" and set(data) == {"image", "baseUrl", "model", "apiKey"}
    assert data["image"].startswith("data:image/jpeg") and not data["apiKey"]
    assert "local-only" not in json.dumps(data)
    click("保存素材")
    p.locator("dialog[open]").wait_for(state="hidden")
    image = stored()[0]
    assert image["kind"] == "image" and image["text"] == "测试图片转录"
    assert image["thumbnail"].startswith("data:image/jpeg") and data["image"] not in json.dumps(
        image
    )
    assert not sent and not denied and not errors, (denied, errors)
    print("PASS image stays local until explicit consent, stores thumbnail and text only")
    # Seed synthetic items in front of the real sample library, including a
    # non-BMP boundary, private metadata and more rows than the server accepts.
    p.evaluate(
        """() => {
      const old=JSON.parse(localStorage["loom.kb.v1"]);
      const docs=Array.from({length:27},(_,i)=>({
        id:"batch-"+i,title:"观测 "+i,kind:"text",tags:["local-only"],
        summary:"local-only",intent:"local-only",createdAt:20+i,openedAt:30+i,
        text:"天".repeat(519)+"🌊local-only"
      }));
      localStorage["loom.kb.v1"]=JSON.stringify([...docs,...old]);
      localStorage["loom.llm.v1"]=JSON.stringify({apiKey:"dummy-browser-token",model:"mock",baseUrl:"https://example.org/v1"});
    }"""
    )
    p.goto(BASE + "/kb", timeout=60000)
    p.locator("aside").get_by_role("button", name="关联", exact=True).click()
    expect(btn("云端重算")).to_be_enabled(timeout=25000)
    assert sent == []
    click("云端重算")
    expect(p.get_by_text("本次 15 tokens", exact=True)).to_be_visible()
    path, data = sent.pop(0)
    assert path == "/api/relations" and set(data) == {"sources", "baseUrl", "apiKey", "model"}
    assert [s["id"] for s in data["sources"]] == ["batch-" + str(i) for i in range(24)]
    assert all(
        set(s) == {"id", "title", "text"} and s["text"] == "天" * 519 for s in data["sources"]
    )
    assert "local-only" not in json.dumps(data)
    assert not sent and not denied and not errors, (denied, errors)
    print(
        "PASS classic relation transport limits the request to 24 documents, three fields and complete characters"
    )
    ctx.close()


if __name__ == "__main__":
    with sync_playwright() as runtime:
        b = runtime.chromium.launch(executable_path=CHROME, headless=True)
        try:
            main(b)
        finally:
            b.close()
