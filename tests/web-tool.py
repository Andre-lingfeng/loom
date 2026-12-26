"""Browser consent tests with intercepted local fixtures. No external model calls."""
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
import os,shutil

base=os.getenv('E2E_BASE','http://127.0.0.1:3000').rstrip('/')
assert urlsplit(base).hostname in {'127.0.0.1','localhost','::1'}
statement="METR 实测任务用时缩短 20%。"
quote="实测结果是完成任务时间增加了 19%"
plan={"id":"call_preview","numbers":[1,2]}


def run(browser,width):
    page=browser.new_page(viewport={'width':width,'height':855},service_workers="block",locale="zh-CN")
    page.set_default_timeout(12000)
    sent,errors=[],[]
    page.on("pageerror",lambda e: errors.append(type(e).__name__))
    def guard(route):
        req=route.request
        if not req.url.startswith(base+'/'):
            errors.append("nonlocal");return route.abort()
        path=urlsplit(req.url).path
        if req.method=='GET':
            if path=='/api/health':
                return route.fulfill(json={'features':{'cloud':{'generate':True,'relations':True}}})
            return route.continue_()
        if path!='/api/evidence' or req.method!='POST':
            errors.append("unexpected POST");return route.abort()
        data=req.post_data_json
        sent.append(data)
        if data.get('step')=='choose':
            if data['statement'].startswith("空选"):
                return route.fulfill(json={"plan":{**plan,"numbers":[]},"tokens":28})
            if data['statement'].startswith("错误"):
                return route.fulfill(json={"plan":{**plan,"numbers":[3]},"tokens":26})
            return route.fulfill(json={"plan":plan,"tokens":30})
        return route.fulfill(json={"check":{"verdict":"opposed","reason":"自评与实测不同",
            "evidence":[{"source":2,"quote":quote}]},"tokens":38})
    page.route("**/*",guard)
    L=page.locator
    btn=lambda name: page.get_by_role("button",name=name,exact=True)
    box=lambda name: page.get_by_role("checkbox",name=name,exact=True)
    def size():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert L('.lm-cloud').evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.goto(base+'/study')
    L('main.lm-main[aria-busy=false]').wait_for()
    before=page.evaluate("JSON.stringify([localStorage,sessionStorage])")
    btn('云端分析').click();btn('云端问答').click()
    L('.lm-claims > summary').click()
    field=page.get_by_label("待核对的结论")
    field.fill(statement)
    box("先让模型按标题选材").check()
    expect(L(".lm-read-steps [aria-current=step]")).to_contain_text("暂不发正文")
    L(".lm-check-preview summary").click()
    expect(L(".lm-check-preview")).not_to_contain_text(quote)
    assert not sent
    btn("只发结论和标题").click()
    confirm=btn("发送选段并核对")
    expect(confirm).to_be_enabled()
    expect(L(".lm-read-steps [aria-current=step]")).to_contain_text("确认范围")
    assert len(sent)==1 and set(sent[0])=={'statement','step','titles'}
    assert sent[0]['statement']==statement and len(sent[0]['titles'])==2
    assert '71.17' not in str(sent) and quote not in str(sent)
    size()
    allow=lambda i:box(f"允许发送素材 {i} 的正文")
    allow(1).uncheck();allow(2).uncheck()
    expect(confirm).to_be_disabled()
    expect(L(".lm-read-steps")).to_contain_text("已勾选 0 份")
    allow(2).check()
    expect(L(".lm-check-preview")).not_to_contain_text('71.17')
    expect(L(".lm-check-preview")).to_contain_text(quote)
    assert len(sent)==1
    confirm.click()
    expect(L('.lm-verdict')).to_contain_text('有相反线索')
    expect(L('.lm-read-steps')).to_contain_text("共 68 tokens")
    expect(L('.lm-read-steps [data-complete]')).to_have_count(3)
    assert len(sent)==2
    body=sent[1]
    assert set(body)=={'statement','step','titles','plan','clips'} and body['plan']==plan
    assert body['titles']==sent[0]['titles'] and body['statement']==statement
    assert len(body['clips'])==1 and body['clips'][0]['source']==2 and '71.17' not in str(body)
    size()
    L(".lm-verdict button").first.click()
    expect(L('dialog .lm-reading mark').first).to_have_text(quote)
    btn("关闭").click()
    for prefix in ["空选","错误"]:
        field.fill(prefix+statement)
        expect(L('.lm-verdict')).to_have_count(0)
        expect(L('.lm-tool-plan')).to_have_count(0)
        box("先让模型按标题选材").check()
        btn("只发结论和标题").click()
        if prefix=="空选":expect(L(".lm-tool-plan")).to_contain_text("未发送正文")
        else:expect(L('.lm-claims [role=alert]')).to_be_visible()
        expect(confirm).to_have_count(0)
        size()
    assert len(sent)==4 and not errors
    assert page.evaluate("JSON.stringify([localStorage,sessionStorage])")==before
    page.close()
    print("PASS",width,"title-only, veto, two-step consent, sparse source [2], empty/invalid stopped")


with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROME_PATH") or shutil.which("chromium"))
    for w in (1280,390,320):run(b,w)
    b.close()
