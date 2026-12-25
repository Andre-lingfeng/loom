"""Offline browser acceptance with generated files, isolated profiles and denied egress.

Start Loom locally, then run python3 tests/workbench.py with Playwright installed.
Set LOOM_LOCAL_FILE=out/loom-local.html for a network-disabled file test.
Set LOOM_MEMORY_ORIGIN=1 to feed the exact HTML bytes in memory on managed browsers
where file: navigation is disabled. Every other network request is still blocked.
Set LOOM_RESTORE_WEB=1 too for an additional restore across the two modes.
The browser test never needs a model key or a real personal document.
"""

import io
import json
import os
import shutil
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from xml.sax.saxutils import escape

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("E2E_BASE", "http://127.0.0.1:3000").rstrip("/")
assert urlsplit(BASE).hostname in ("localhost", "127.0.0.1", "::1")
CHROME = os.getenv("CHROME_PATH") or shutil.which("chromium")
SHOTS = os.getenv("LOOM_TEST_SCREENSHOTS")
FILE = os.getenv("LOOM_LOCAL_FILE")
MEMORY = os.getenv("LOOM_MEMORY_ORIGIN") == "1"
FILE_URL = (
    ("https://local.loom.test/loom.html" if MEMORY else Path(FILE).resolve().as_uri())
    if FILE
    else None
)
WIDTHS = (1366, 768, 390, 320)
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
QUESTION = "白鹭洲的水位为什么会上升？"
ANSWER = "上游的水闸检修期间集中放水，白鹭洲的水位因此上升。"


def docx():
    """Synthetic document with a remote relationship, table, and a deleted run."""

    def paragraph(text):
        return "<w:p><w:r><w:t>" + escape(text) + "</w:t></w:r></w:p>"

    content = [
        paragraph("白鹭洲巡河日志"),
        paragraph("一、入春"),
        paragraph("巡查时沿两岸拍照，记录草木发芽的日期。"),
        "<w:p><w:del><w:r><w:t>不保留修订</w:t></w:r></w:del></w:p>",
        "<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>不保留隐藏字</w:t></w:r></w:p>",
        "<w:tbl><w:tr><w:tc>"
        + paragraph("水尺")
        + "</w:tc><w:tc>"
        + paragraph("2.7 米")
        + "</w:tc></w:tr></w:tbl>",
        *[paragraph(f"沿岸记录 {n}，巡查石阶与木栈道。") for n in range(94)],
        paragraph("二、闸口观测"),
        paragraph(ANSWER),
        paragraph("🌿 观察结束，水流逐渐平稳。"),
        paragraph("不要复制这条备注。"),
    ]
    xml = f'<w:document xmlns:w="{W_NS}"><w:body>' + "".join(content) + "</w:body></w:document>"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as doc:
        doc.writestr("word/document.xml", xml)
        doc.writestr("word/comments.xml", "不保留批注")
        doc.writestr(
            "word/_rels/document.xml.rels",
            '<Relationship Target="https://invalid.example/" TargetMode="External"/>',
        )
    return buf.getvalue()


def upload(name, content, mime="text/markdown"):
    return {"name": name, "mimeType": mime, "buffer": content}


def screenshot(page, name):
    if SHOTS:
        folder = Path(SHOTS)
        folder.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=folder / f"{name}.png", animations="disabled")


def browser_test(browser):
    denied, errors = [], []

    def open_page(local=bool(FILE)):
        def guard(route):
            req = route.request
            ok = req.url == FILE_URL if local else req.url.startswith(BASE + "/")
            if req.method == "GET" and ok:
                if local and MEMORY:
                    return route.fulfill(path=FILE, content_type="text/html; charset=utf-8")
                return route.continue_()
            denied.append((req.method, urlsplit(req.url).hostname))
            return route.abort()

        context = browser.new_context(
            viewport={"width": 1366, "height": 930},
            permissions=["clipboard-read", "clipboard-write"],
            offline=local,
            service_workers="block",
        )
        context.route("**/*", guard)
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)[:200]))
        page.on("console", lambda m: errors.append(m.text[:260]) if m.type == "error" else None)
        page.set_default_timeout(14000)
        page.goto(FILE_URL if local else BASE + "/study")
        page.locator("main.lm-main[aria-busy=false]").wait_for(timeout=60000)
        return page

    p = open_page()

    def button(label):
        return p.get_by_role("button", name=label, exact=True)

    def click(label):
        button(label).click()

    def state():
        return p.evaluate(
            "['loom.kb.v1','loom.study.v1'].map(k=>JSON.parse(localStorage.getItem(k)))"
        )

    def active():
        book = state()[1]
        return next(s for s in book["studies"] if s["id"] == book["active"])

    def screen_sizes(name):
        for w in WIDTHS:
            p.set_viewport_size({"width": w, "height": 875})
            p.evaluate(
                "() => new Promise(r => requestAnimationFrame(()=>requestAnimationFrame(r)))"
            )
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (name, w)
            for modal in p.locator("dialog[open]").all():
                assert modal.evaluate("el=>el.scrollWidth<=el.clientWidth+1"), (name, w)
            screenshot(p, f"{name}-{w}")
        p.set_viewport_size({"width": 1366, "height": 930})

    def reload():
        p.reload()
        p.locator("main.lm-main[aria-busy=false]").wait_for()

    def save_file(label):
        with p.expect_download() as result:
            click(label)
        return Path(result.value.path()).read_bytes()

    def choose_text(start, end, begin=0, finish=0):
        p.evaluate(
            """([i,j,a,b])=>{
          const paragraph=n=>document.querySelector('[data-part="'+n+'"] [data-text-offset]');
          const first=paragraph(i),last=paragraph(j);
          document.getSelection().setBaseAndExtent(first.firstChild,a,last.firstChild,b);
        }""",
            [start, end, begin, finish],
        )
        click("引用选中文字")
        p.locator("dialog[open]").wait_for(state="hidden")

    if FILE:
        expect(p.locator(".lm-version")).to_have_text("离线文件版")
        expect(button("模型接入")).to_have_count(0)
        expect(p.locator("a[href^='/']")).to_have_count(0)
    baseline = state()
    click("添加素材")
    click("文件")
    if FILE:
        expect(button("网页")).to_have_count(0)
        expect(button("图片")).to_have_count(0)
    md = "# 春日徒步\r\n## 北岸\r\n河道封闭，绕行木桥。\r\n## 南岸\r\n河道封闭，绕行木桥。\r\n观察结束。".encode()
    files = [
        upload("巡河日志.docx", docx(), W_TYPE),
        upload("未命名笔记_001.md", md),
        upload("第二份.md", md),
        upload("损坏.docx", b"not-a-docx", W_TYPE),
    ]
    p.locator("dialog input[type=file]").set_input_files(files)
    expect(p.locator("dialog .lm-skipped")).to_have_count(2)
    assert baseline == state()
    screen_sizes("batch")
    click("保存 2 份素材")
    p.locator("dialog[open]").wait_for(state="hidden")
    docs, book = state()
    assert book == baseline[1] and len(docs) == len(baseline[0]) + 2
    word, note = docs[:2]
    assert word["format"] == "docx" and word["title"] == "白鹭洲巡河日志"
    assert "水尺\t2.7 米" in word["text"] and "不保留" not in word["text"]
    assert note["title"] == "春日徒步" and note["text"] == md.decode().replace("\r\n", "\n")
    print(
        "PASS DOCX content, Markdown normalized line endings, bad file isolation, duplicate guard"
    )
    reload()
    click("新建研究")
    expect(button("我的资料")).to_have_attribute("aria-pressed", "true")
    click("全部素材")
    expect(button("全部素材")).to_have_attribute("aria-pressed", "true")
    expect(p.locator(".lm-match-summary")).to_contain_text("包含示例资料")
    click("我的资料")
    p.locator("dialog textarea").fill(QUESTION)
    expect(p.locator(".lm-match-summary li")).to_have_count(1)
    screen_sizes("research")
    click("开始研究")
    expect(p.locator("main h1")).to_contain_text(QUESTION)
    assert active()["ids"] == [word["id"]]
    expect(p.locator(".lm-personal-copy blockquote")).to_contain_text(ANSWER)
    screen_sizes("evidence")
    click("引用卡片摘录 1")
    p.get_by_label("写下我的判断").fill("整理闸口记录，核对放水时间。")
    click("查看素材详情")
    expect(p.locator(".lm-reading mark").first).to_contain_text(ANSWER)
    screen_sizes("reader")
    select = p.get_by_label("跳到章节")
    select.select_option(label="　一、入春")
    expect(p.locator('[data-part="1"]')).to_be_focused()
    click("回到定位处")
    expect(p.locator('[data-part="99"]')).to_be_focused()
    # Select a contiguous passage across a marked sentence and a paragraph boundary.
    p.evaluate(
        """()=>{
       const mark=document.querySelector('.lm-reading mark');
       const next=document.querySelector('[data-part="100"] p');
       document.getSelection().setBaseAndExtent(mark.firstChild,3,next.firstChild,7);
    }"""
    )
    click("引用选中文字")
    p.locator("dialog[open]").wait_for(state="hidden")
    quote = ANSWER[3:] + "\n\n🌿 观察结束"
    expect(p.locator(".lm-excerpts li span")).to_have_text(quote)
    click("保存判断")
    expect(p.locator(".lm-saved")).to_be_visible()
    reload()
    click("复制并附出处")
    text = p.evaluate("navigator.clipboard.readText()")
    assert quote in text and "不要复制这条备注" not in text
    assert "第 100–101 段" in text
    export = save_file("导出研究笔记").decode("utf-8")
    assert quote in export and QUESTION in export
    print("PASS chapter jump, page crossing, exact selection, reload, copy and Markdown")
    click("新建研究")
    expect(button("我的资料")).to_have_attribute("aria-pressed", "true")
    p.locator("dialog textarea").fill("河道封闭时怎么绕行木桥？")
    click("开始研究")
    expect(p.locator(".lm-personal-copy small").last).to_contain_text("未定位到唯一相关段落")
    click("查看素材详情")
    choose_text(4, 4, 1, 8)
    ref = active()["refs"][0]
    assert ref["start"] == note["text"].rindex("河道封闭") + 1
    assert ref["end"] - ref["start"] == 7
    p.get_by_label("写下我的判断").fill("只引用第二处。")
    click("保存判断")
    p.locator(".lm-saved .lm-peek").click()
    expect(p.locator('.lm-reading [data-part="4"] mark')).to_have_text("道封闭，绕行木")
    click("关闭")
    print("PASS repeated text is never guessed, exact second occurrence survives save")

    # A two-page PDF created locally, not a mocked parser response.
    printer = browser.new_page(offline=True)
    printer.set_content('<p style="break-after:page">Marsh records</p><p>Water depth 1.27 m</p>')
    pdf = printer.pdf()
    printer.close()
    click("添加素材")
    click("文件")
    p.locator("dialog input[type=file]").set_input_files(
        upload("marsh.pdf", pdf, "application/pdf")
    )
    p.locator("dialog textarea:not(:placeholder-shown),dialog [role=alert]").first.wait_for()
    assert p.locator("dialog [role=alert]").count() == 0, (
        p.locator("dialog").inner_text(),
        errors,
        denied,
    )
    p.get_by_label("加入当前研究").check()
    click("保存素材")
    p.locator("dialog[open]").wait_for(state="hidden")
    doc = state()[0][0]
    assert doc["format"] == "pdf" and "Marsh records" in doc["text"]
    assert doc["pageStarts"] == [
        {"page": 1, "start": 0},
        {"page": 2, "start": doc["text"].index("Water depth")},
    ]
    print("PASS real two-page PDF, text layer and original page offsets")

    expect(p.locator(".lm-saved .lm-warning")).to_be_visible()
    click("修改判断")
    expect(button("保存判断")).to_be_enabled()
    click("保存判断")
    expect(p.locator(".lm-saved")).to_be_visible()
    versions = active()["history"]
    assert [v["ids"] for v in versions] == [[note["id"], doc["id"]], [note["id"]]]
    assert (
        versions[0]["text"] == versions[1]["text"] and versions[0]["refs"] == versions[1]["refs"]
    )
    print("PASS changing just the comparison list creates a new version, no change to quoted text")
    originals = state()
    click("数据与备份")
    backup = save_file("导出完整备份")
    p.context.close()
    modes = [bool(FILE)]
    if FILE and os.getenv("LOOM_RESTORE_WEB") == "1":
        modes.append(False)
    for is_file in modes:
        p = open_page(is_file)
        before = state()
        click("数据与备份")
        field = p.locator("dialog input[type=file]")
        fake = json.loads(backup)
        fake["version"] = 1
        for doc in fake["sources"]:
            if doc["id"] == "s7":
                doc["text"] = "A changed record with the same id."
        invalid = {k: fake[k] for k in ("format", "version", "sources", "conflicts")}
        field.set_input_files(upload("old.json", json.dumps(invalid).encode(), "application/json"))
        expect(p.locator(".lm-review-backup")).to_contain_text("无法合并")
        expect(button("合并导入")).to_be_disabled()
        expect(button("完整恢复")).to_be_disabled()
        assert state() == before
        field.set_input_files(upload("backup.json", backup, "application/json"))
        expect(p.locator(".lm-review-backup")).to_contain_text("新增 3 条素材、2 项研究")
        expect(button("合并导入")).to_be_enabled()
        assert state() == before
        if is_file == modes[0]:
            screen_sizes("backup")
        p.once("dialog", lambda d: d.accept())
        with p.expect_navigation():
            click("完整恢复")
        p.locator("main.lm-main[aria-busy=false]").wait_for()
        assert state() == originals
        print(
            "PASS fresh profile backup restore to", "disconnected file" if is_file else "web app"
        )
        click("数据与备份")
        p.once("dialog", lambda d: d.accept())
        with p.expect_navigation():
            button("回退").first.click()
        p.locator("main.lm-main[aria-busy=false]").wait_for()
        assert state() == before
        p.context.close()
        print(
            "PASS mismatched legacy backup blocked, no early write, correct merge preview, exact undo"
        )

    # Fail only notebook writes, as happens at the browser storage quota.
    p = open_page()
    before = state()
    draft = p.get_by_label("写下我的判断")
    p.evaluate(
        """()=>{
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='loom.study.v1') throw new DOMException('full','QuotaExceededError');
        return put.call(this,k,v)
      };
      window.releaseStorage = ()=>{Storage.prototype.setItem=put};
    }"""
    )
    draft.fill("Test draft while writes are blocked.")
    expect(p.locator(".lm-meta")).to_contain_text("未保存")
    assert state() == before
    assert p.evaluate("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
    emergency = json.loads(save_file("导出本页副本"))
    assert emergency["notebook"]["studies"][0]["draft"] == draft.input_value()
    assert state() == before
    p.evaluate("releaseStorage()")
    click("重试保存")
    expect(button("重试保存")).to_have_count(0)
    assert active()["draft"] == "Test draft while writes are blocked."
    assert p.evaluate("window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
    reload()
    expect(draft).to_have_value("Test draft while writes are blocked.")
    print("PASS simulated quota, unload warning, recoverable JSON, retry and reload")

    # A second live tab wins the race. Preserve edits on the stale page
    # without allowing that page to overwrite the newer storage snapshot.
    other = p.context.new_page()
    other.on("pageerror", lambda e: errors.append(str(e)[:200]))
    other.goto(p.url)
    other.locator("main.lm-main[aria-busy=false]").wait_for()
    other.get_by_label("写下我的判断").fill("New draft in second tab.")
    expect(p.locator("main [role=alert]").first).to_contain_text("另一页面")
    draft.fill("Unsaved text on stale page.")
    expect(button("重试保存")).to_have_count(0)
    rescue = save_file("导出本页副本")
    assert json.loads(rescue)["notebook"]["studies"][0]["draft"] == draft.input_value()
    assert active()["draft"] == "New draft in second tab."
    assert "Unsaved text on stale page." in save_file("导出研究笔记").decode()
    p.close()
    p = other
    click("数据与备份")
    p.locator("dialog input[type=file]").set_input_files(
        upload("recovery.json", rescue, "application/json")
    )
    expect(p.locator(".lm-review-backup")).to_contain_text("新增 0 条素材、1 项研究")
    with p.expect_navigation():
        click("合并导入")
    p.locator("main.lm-main[aria-busy=false]").wait_for()
    restored = state()[1]["studies"]
    assert len(restored) == len(before[1]["studies"]) + 1
    assert restored[0]["draft"] == "New draft in second tab."
    assert restored[-1]["draft"] == "Unsaved text on stale page."
    print("PASS two tabs, no stale overwrite, Markdown recovery, merge retains both versions")
    p.context.close()
    assert not errors and not denied, (errors, denied)
    print("PASS 4 widths, no console errors, uncaught errors or data egress")


if __name__ == "__main__":
    with sync_playwright() as runtime:
        chromium = runtime.chromium.launch(executable_path=CHROME, headless=True)
        try:
            browser_test(chromium)
        finally:
            chromium.close()
