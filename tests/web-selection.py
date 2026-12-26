"""Verify voluntary corrections, clearing, empty selection and the frozen 36-question output."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

EVAL=Path(__file__).resolve().parents[1]/'evals'
SERVER=os.getenv("E2E_BASE","http://127.0.0.1:3000").rstrip("/")
FILE=os.getenv("LOOM_LOCAL_FILE")
assert urlsplit(SERVER).hostname in ("localhost","127.0.0.1","::1")
URL="https://local.loom.test/loom.html" if FILE else SERVER+"/study"
chrome=os.getenv('CHROME_PATH') or shutil.which("chromium")


def setup(browser,docs,width):
    page=browser.new_page(viewport={"width":width,"height":880},locale="zh-CN",service_workers="block")
    page.set_default_timeout(10000)
    blocked=[]
    def guard(route):
        req=route.request
        if req.method=="GET":
            if FILE and req.url==URL:
                return route.fulfill(path=FILE,content_type="text/html;charset=utf-8")
            if not FILE and req.url.startswith(SERVER+"/"):
                return route.continue_()
        blocked.append(req.method)
        return route.abort()
    page.route("**/*",guard)
    page.on("pageerror",lambda exc:blocked.append(type(exc).__name__))
    page.goto(URL)
    page.locator('main.lm-main[aria-busy=false]').wait_for(timeout=25000)
    button=lambda t:page.get_by_role("button",name=t,exact=True)
    button("添加素材").click()
    button("文件").click()
    page.locator('dialog input[type=file]').set_input_files([
        {"name":t+".txt","mimeType":"text/plain","buffer":body.encode()} for t,body in docs
    ])
    button(f"保存 {len(docs)} 份素材").click()
    page.locator("dialog[open]").wait_for(state="hidden")
    if button("打开菜单").is_visible():
        button("打开菜单").click()
    button("新建研究").click()
    expect(button("我的资料")).to_have_attribute("aria-pressed","true")
    return page,button,blocked


def editing(browser,width):
    data=json.loads((EVAL/"retrieval-16.json").read_bytes())
    docs=[(t,s) for k,t,s in data['docs']]
    page,button,blocked=setup(browser,docs,width)
    L=page.locator
    field=L("dialog textarea")
    status=L(".lm-match-summary")
    before=page.evaluate('localStorage["loom.study.v1"]')
    first=data["rows"][0][1]
    field.fill(first)
    expect(status).to_contain_text("找到 1 份")
    L(".lm-match-summary summary").first.click()
    expect(L(".lm-match-summary blockquote")).to_contain_text("1680")
    button("手动选材").click()
    pick=lambda i:page.get_by_role('checkbox',name="选择素材 "+docs[i][0],exact=True)
    pick(0).uncheck()
    expect(status).to_contain_text("手动选择 0 份")
    button("恢复推荐").click()
    expect(pick(0)).to_be_checked()
    search=page.get_by_label("在本次范围查找原文")
    search.fill("春季")
    search.press("Enter")
    expect(L('.lm-pick-option')).to_have_count(1)
    expect(L('.lm-pick-option mark')).to_contain_text('春季')
    pick(1).check()
    expect(status).to_contain_text("手动选择 2 份")
    assert L('dialog[open]').evaluate("d=> d.scrollWidth<=d.clientWidth+1")
    button("全部素材").click()
    expect(status).to_contain_text("找到 1 份")
    button("我的资料").click()
    expect(status).to_contain_text("找到 1 份")
    button("手动选材").click()
    pick(1).check()
    field.fill(data["rows"][-1][1])
    expect(status).to_contain_text("暂未找到匹配")
    button("手动选材").click()
    expect(L('.lm-pick-option input:checked')).to_have_count(0)
    pick(3).check()
    expect(status).to_contain_text("手动选择 1 份")
    assert page.evaluate('localStorage["loom.study.v1"]')==before
    assert not blocked
    button("开始研究").click()
    L('dialog[open]').wait_for(state='hidden')
    page.reload()
    L('main.lm-main[aria-busy=false]').wait_for()
    saved=page.evaluate("""()=>{
       const b=JSON.parse(localStorage["loom.study.v1"]);
       const s=b.studies.find(i=>i.id===b.active),docs=JSON.parse(localStorage["loom.kb.v1"]);
       return s.ids.map(id=>docs.find(d=>d.id===id)?.title)
    }""")
    assert saved==[docs[3][0]] and not blocked,(saved,blocked)
    page.close()
    print("PASS",width,"preview, remove, reset, keyboard, scope, empty result, deliberate choice, reload")


def release(browser,reverse):
    raw=(EVAL/"release-test/corpus.json").read_bytes()
    audit=json.loads((EVAL/"records/release-36.json").read_bytes())
    assert hashlib.sha256(raw).hexdigest()==audit['dataSHA256']
    suite=json.loads(raw)
    titles={d["title"]:d["id"] for d in suite["docs"]}
    docs=[(d["title"],d["text"]) for d in suite['docs']]
    page,button,blocked=setup(browser,docs[::-1] if reverse else docs,1280)
    output=audit["variants"][-1]["rows"]
    assert len(output)==len(suite["items"])==36
    status=page.locator(".lm-match-summary")
    matched=passed=0
    for row,case in zip(output,suite["items"]):
        assert row['id']==case['id']
        page.locator("dialog textarea").fill(case["question"])
        expect(status).to_contain_text(re.compile("找到 [0-9]+ 份相关素材|暂未找到匹配"))
        observed=[titles[t.strip()] for t in status.locator("li span").all_text_contents()[:3]]
        key="reverse" if reverse else "forward"
        matched+=int(observed==row[key]["top3"])
        ok=(set(case["must"])<=set(observed) and not set(case["forbid"]).intersection(observed))
        passed+=int(ok)
    assert not blocked,blocked
    page.close()
    print("new research","reverse" if reverse else "forward","identical to recorded top 3",matched,
          "/36, full strict match to labels",passed,"/36")
    assert matched==36 and passed==18


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chrome)
        for w in [1280,390,320]:editing(browser,w)
        for rev in [False,True]:release(browser,rev)
        browser.close()
