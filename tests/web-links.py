"""Exercise the reading key with a keyboard and pointer. All API calls stay local."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlsplit
import os
import shutil

base=os.getenv('E2E_BASE','http://127.0.0.1:3000').rstrip('/')
assert urlsplit(base).hostname in {'127.0.0.1','localhost','::1'}


def check(browser, width):
    page=browser.new_page(viewport={'width':width,'height':860},service_workers="block",
                          reduced_motion="reduce",locale="zh-CN")
    page.set_default_timeout(10000)
    pending, errors = [], []
    page.on("pageerror", lambda err: errors.append(type(err).__name__))
    def guard(route):
        req=route.request
        if not req.url.startswith(base+'/'):
            errors.append("outside origin")
            return route.abort()
        path=urlsplit(req.url).path
        if req.method=="GET":
            if path=="/api/health":
                return route.fulfill(json={"features":{"cloud":{"generate":True,"relations":True}}})
            return route.continue_()
        if req.method=="POST" and path=="/api/generate" and req.post_data_json["task"]=="answer":
            pending.append(route)
            return
        errors.append("unexpected post")
        return route.abort()
    page.route("**/*",guard)
    page.goto(base+"/study")
    L=page.locator
    btn=lambda name:page.get_by_role("button", name=name, exact=True)
    L("main.lm-main[aria-busy=false]").wait_for()
    btn("云端分析").click()
    btn("云端问答").click()
    btn("获取回答").click()
    expect(L(".lm-cloud-wait time")).to_have_text("1 秒",timeout=4000)
    assert len(pending)==1 and not errors
    posted=pending[0].request.post_data_json
    assert len(posted["sources"])==2
    size=sum(len(s['text']) for s in posted["sources"])
    expect(L(".lm-cloud-input summary")).to_contain_text(f"正文 {size} 字符")
    text="【库中依据】一份材料记录耗时缩短 [1]。另一份估计增加 [2]。研究对象不同 [1][2]。\n【库外补充】无"
    pending[0].fulfill(json={"text":text,"tokens":175})
    refs=L(".lm-linked-sources button")
    expect(refs).to_have_count(2)
    expect(L(".lm-result-meta")).to_contain_text("秒 · 175 tokens")
    refs.first.hover()
    expect(L('.lm-citation[data-linked]')).to_have_text(["[1]","[1]"])
    page.mouse.move(0,0)
    btn("核对素材 2").first.focus()
    expect(refs.last).to_have_attribute('data-linked','true')
    expect(L('.lm-citation[data-linked]')).to_have_text(["[2]","[2]"])
    page.keyboard.press("Enter")
    expect(L("dialog[open]")).to_contain_text("METR")
    expect(L("dialog[open] mark").first).to_be_visible()
    btn("关闭").click()
    refs.first.click()
    expect(L("dialog[open]")).to_contain_text("Copilot")
    btn("关闭").click()
    assert len(pending)==1
    btn("获取回答").click()
    L(".lm-cloud-wait time").wait_for()
    page.wait_for_function('document.querySelector(".lm-cloud-wait")')
    for _ in range(50):
        if len(pending)==2: break
        page.wait_for_timeout(10)
    assert len(pending)==2
    pending[1].fulfill(status=503,json={"error":"private-provider-detail"})
    expect(L('.lm-recovery')).to_contain_text("上次的结果")
    expect(L('body')).not_to_contain_text("private-provider-detail")
    expect(refs).to_have_count(2)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert L('.lm-cloud').evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.get_by_label("云端问题",exact=True).fill("另一件事")
    expect(refs).to_have_count(0)
    expect(L(".lm-recovery")).to_have_count(0)
    assert not errors and len(pending)==2
    page.close()
    print("PASS",width,"hover, keyboard, range, wait, recovery, invalidation")


with sync_playwright() as play:
    browser=play.chromium.launch(executable_path=os.getenv("CHROME_PATH") or shutil.which("chromium"))
    for width in (1280,390,320):
        check(browser,width)
    browser.close()
