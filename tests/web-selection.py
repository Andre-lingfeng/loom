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


def suite_inputs(browser, suite, reverse=False, width=1280):
    titles={d["title"]: d["id"] for d in suite["docs"]}
    docs=[(d["title"],d["text"]) for d in suite["docs"]]
    return titles,setup(browser,docs[::-1] if reverse else docs,width)


def captured(page, titles, sources, case, registered):
    page.locator("dialog textarea").fill(case["question"])
    status=page.locator(".lm-match-summary")
    expect(status).to_contain_text(re.compile("找到 [0-9]+ 份相关素材|暂未找到匹配"))
    shown=[titles[t.strip()] for t in status.locator("li span").all_text_contents()]
    excerpts=status.locator("li blockquote").all_text_contents()
    assert len(excerpts)==len(shown)<=3
    assert shown==[s[0] for s in registered],(case["id"], shown, registered)
    for excerpt, (key,start,end) in zip(excerpts,registered):
        original=sources[key].encode("utf-16-le")[start*2:end*2].decode("utf-16-le")
        assert excerpt==original and 0<end-start<=120,(case["id"],key,excerpt,original)
    assert page.locator("dialog[open]").evaluate("d=> d.scrollWidth<=d.clientWidth+1")
    clips=dict(zip(shown,excerpts))
    selected=(set(case["must"])<=set(shown) and not set(case["forbid"]).intersection(shown))
    hits=sum(text in clips.get(key,"") for key,text in case["must"].items())
    return selected,hits,excerpts


def preview_and_reload(page,button,suite,titles,sources,records,index):
    case=suite["items"][index]
    _,_,clips=captured(page,titles,sources,case,records[case["id"]]["spans"])
    status=page.locator(".lm-match-summary")
    assert len(clips)==len(case["must"])>=2
    for i,excerpt in enumerate(clips):
        item=status.locator("li").nth(i)
        item.locator("summary").click()
        expect(item.locator("blockquote")).to_be_visible()
        expect(item.locator(".lm-match-clue")).to_be_visible()
        assert item.locator("blockquote").text_content()==excerpt
    button("开始研究").click()
    page.locator("dialog[open]").wait_for(state="hidden")
    for reload in (False,True):
        if reload:
            page.reload()
            page.locator("main.lm-main[aria-busy=false]").wait_for()
        expect(page.locator(".lm-personal-copy")).to_have_count(len(clips))
        assert page.locator(".lm-personal-copy blockquote").all_text_contents()==clips
        active=page.evaluate("""()=>{
            const b=JSON.parse(localStorage['loom.study.v1']);
            return b.studies.find(s=>s.id===b.active);
        }""")
        assert len(active["preview"])==len(clips)
        assert not active.get("refs") and not active["history"]
        assert all(t not in json.dumps(active,ensure_ascii=False) for t in clips)
        assert not page.locator('.lm-cite [aria-pressed="true"]').count()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    button("引用 1").click()
    expect(button("取消引用 1")).to_be_visible()
    page.reload()
    page.locator("main.lm-main[aria-busy=false]").wait_for()
    expect(button("取消引用 1")).to_be_visible()
    expect(button("引用 2")).to_be_visible()
    assert page.locator(".lm-personal-copy blockquote").all_text_contents()==clips


def release(browser,reverse):
    raw=(EVAL/"release-test/corpus.json").read_bytes()
    audit=json.loads((EVAL/"records/release-36.json").read_bytes())
    assert hashlib.sha256(raw).hexdigest()==audit['dataSHA256']
    suite=json.loads(raw)
    sources={d['id']:d['text'] for d in suite['docs']}
    width=390 if reverse else 1280
    titles,(page,button,blocked)=suite_inputs(browser,suite,reverse,width)
    output=json.loads((EVAL/"multi/records/C.json").read_bytes())["sets"]["release"]
    expected="reverse" if reverse else "spans"
    passed=quotes=multi=0
    for case in suite["items"]:
        ok,hits,_=captured(page,titles,sources,case,output[case["id"]][expected])
        passed+=int(ok)
        multi+=int(ok and case["kind"]=="multi")
        quotes+=hits
    # Judge against the original sealed labels, independently of the recorded offsets.
    assert (passed,multi,quotes)==(36,12,41),(passed,multi,quotes)
    preview_and_reload(page,button,suite,titles,sources,output,27 if reverse else 5)
    assert not blocked,blocked
    page.close()
    print("PASS",width,"reverse" if reverse else "forward","36/36, multi 12/12, quotes 41/41, original preview, reload, explicit citation")


def fresh(browser):
    records=json.loads((EVAL/"multi/records/C.json").read_bytes())["sets"]
    passed=complete=multi=0
    for i in range(1,6):
        name="trial"+str(i)
        suite=json.loads((EVAL/"multi/data/trial"/(name+".json")).read_bytes())
        sources={d['id']:d['text'] for d in suite['docs']}
        titles,(page,_,blocked)=suite_inputs(browser,suite,width=390 if i%2 else 1280)
        for case in suite["items"]:
            ok,hits,_=captured(page,titles,sources,case,records[name][case["id"]]["spans"])
            passed+=int(ok)
            multi+=int(ok and case["kind"]=="multi")
            complete+=int(ok and case["kind"]=="multi" and hits==len(case["must"]))
        assert not blocked,blocked
        page.close()
    # Check the frozen behavior, including misses. Do not reinterpret this as 80 passes.
    assert (passed,multi,complete)==(48,30,29),(passed,multi,complete)
    print("PASS new 80 browser selections and excerpts matched frozen output, strict 48/80, multi 30/40, full multi 29/40")


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chrome)
        for w in [1280,390,320]:editing(browser,w)
        for rev in [False,True]:release(browser,rev)
        fresh(browser)
        browser.close()
