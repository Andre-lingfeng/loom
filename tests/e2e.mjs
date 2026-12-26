/**
 * 端到端冒烟测试：真实浏览器里验证入库、判断与备份恢复。
 * 需要本地已启动服务（默认 http://127.0.0.1:3000）与 Chrome。
 *
 *   pnpm test:e2e
 *
 * 与单元测试分开：单元测试跑在 node 里、不依赖浏览器，可以随时跑；
 * 这里验证的是「页面能打开、能加素材、能处理冲突」这三件事。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.E2E_BASE ?? "http://127.0.0.1:3000";
const CHROME =
  process.env.CHROME_PATH ??
  [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((candidate) => fs.existsSync(candidate));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? " — " + detail : ""}`);
};

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(500);
  }
  return false;
}

async function connect() {
  const port = 12100 + Math.floor(Math.random() * 200);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "loom-e2e-"));

  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--hide-scrollbars",
      "--remote-allow-origins=*",
      `--remote-debugging-port=${port}`,
      "--window-size=1440,900",
      `--user-data-dir=${profile}`,
      `${BASE}/kb`,
    ],
    { stdio: "ignore" },
  );

  let target = null;
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const list = await res.json();
      // 只认当前被测站点，不写死端口（本地 3000 / 线上 80 都适用）
      const host = new URL(BASE).host;
      target = list.find((item) => item.type === "page" && item.url.includes(host));
      if (target?.webSocketDebuggerUrl) break;
    } catch {
      /* 启动中 */
    }
    await sleep(300);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error("连不上 Chrome 调试端口");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });

  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.result?.value;
  };

  /** 轮询等待条件成立，避免直接睡眠导致的竞态 */
  const waitFor = async (expression, timeout = 8000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const value = await evaluate(expression);
      if (value) return value;
      await sleep(200);
    }
    return null;
  };

  const close = () => {
    ws.close();
    chrome.kill();
    setTimeout(() => {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
      } catch {
        /* 占用时忽略 */
      }
    }, 500);
  };

  return { send, evaluate, waitFor, close };
}

async function main() {
  if (!CHROME) {
    console.error("找不到 Chrome，可用 CHROME_PATH 指定路径");
    process.exit(1);
  }

  if (!(await waitForServer())) {
    console.error(`服务没启动：${BASE}（先运行 pnpm start）`);
    process.exit(1);
  }

  const page = await connect();
  await page.send("Page.enable");
  await page.send("Runtime.enable");

  // 干净起点
  await sleep(1500);
  await page.evaluate("localStorage.clear(); location.reload(); true");
  await sleep(3000);

  /* ---------- 1. 三个页面能打开且关键元素在 ---------- */
  const hydrated = await page.waitFor(
    `JSON.parse(localStorage.getItem("loom.kb.v1") ?? "[]").length > 0`,
    10000,
  );
  check("本地数据已就绪", Boolean(hydrated));

  const libraryCount = await page.evaluate(`
    (() => {
      const buttons = [...document.querySelectorAll("button")];
      const nav = document.querySelectorAll("aside nav button");
      return { nav: nav.length, hasAdd: !!buttons.find(b => b.textContent.includes("添加素材")) };
    })()
  `);
  check(
    "页面渲染：导航 8 项 + 添加入口",
    libraryCount.nav === 8 && libraryCount.hasAdd,
    `导航 ${libraryCount.nav} 项`,
  );

  /* ---------- 2. 粘贴一条素材，知识库 +1 ---------- */
  const before = await page.evaluate(`JSON.parse(localStorage.getItem("loom.kb.v1") ?? "[]").length`);

  await page.evaluate(`
    (() => {
      const add = [...document.querySelectorAll("button")].find(b => b.textContent.includes("添加素材"));
      add?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return true;
    })()
  `);
  await sleep(700);

  // 显式切到「粘贴」页签，避免默认页签变化导致用例不稳
  await page.evaluate(`
    (() => {
      const tab = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "粘贴");
      tab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return true;
    })()
  `);
  await sleep(400);

  const filled = await page.evaluate(`
    (() => {
      const textarea = document.querySelector("textarea");
      if (!textarea) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(textarea, "端到端测试素材：这是一段用于验证入库流程的正文，长度足够参与检索与关联计算。");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()
  `);

  await page.evaluate(`
    (() => {
      const confirm = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "入库");
      confirm?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return true;
    })()
  `);
  const after = await page.waitFor(
    `(() => {
      const count = JSON.parse(localStorage.getItem("loom.kb.v1") ?? "[]").length;
      return count > ${before} ? count : 0;
    })()`,
    8000,
  );
  check("添加素材：数量 +1", filled && after === before + 1, `${before} → ${after}`);

  /* ---------- 3. 冲突视图：注入一条待处理冲突，验证处理入口 ---------- */
  await page.evaluate(`
    (() => {
      const sources = JSON.parse(localStorage.getItem("loom.kb.v1") ?? "[]");
      const a = sources[0]?.id;
      const b = sources[1]?.id;
      if (!a || !b) return false;
      localStorage.setItem("loom.conflicts.v1", JSON.stringify([
        { id: "e2e-conflict", aId: a, bId: b, reason: "端到端测试注入的冲突", status: "pending" },
      ]));
      return true;
    })()
  `);
  await page.evaluate("location.reload(); true");
  // Storage is populated before reload. The badge only appears once the new
  // page has hydrated and actually loaded the injected pending conflict.
  const pendingButton = `[...document.querySelectorAll("aside nav button")].find(b => b.textContent.replace(/\\s/g,"")==="冲突1")`;
  if (await page.waitFor(`!!(${pendingButton})`, 15000)) {
    await page.evaluate(`(${pendingButton})?.click()`);
    const card = `[...document.querySelectorAll("button")].find(b => b.textContent.includes("端到端测试注入的冲突"))`;
    if (await page.waitFor(`!!(${card})`)) {
      await page.evaluate(`(${card})?.click()`);
      await page.waitFor(`[...document.querySelectorAll("main button")].some(b => b.textContent.trim() === "采纳前者")`);
    }
  }

  const conflictView = await page.evaluate(`
    (() => {
      const labels = [...document.querySelectorAll("button")].map(b => b.textContent.trim());
      return {
        opened: document.body.innerText.includes("端到端测试注入的冲突"),
        hasResolution: labels.some(t => /采纳|并入|改判|让模型说清/.test(t)),
      };
    })()
  `);
  check(
    "冲突视图：可打开并给出处理选项",
    conflictView.opened && conflictView.hasResolution,
    conflictView.opened ? "" : "冲突卡片没打开",
  );

  /* ---------- 4. 真实点击完成判断，刷新后再从旧格式备份合并 ---------- */
  const clicked = await page.evaluate(`
    (() => {
      const pick = [...document.querySelectorAll('main button')].find(b => b.textContent.trim() === '采纳前者');
      pick?.click();
      return !!pick;
    })()
  `);
  const hasInput = await page.waitFor("!!document.querySelector('main textarea')");
  if (clicked && hasInput) {
    await page.evaluate(`
      (() => {
        const textarea = document.querySelector('main textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea, "区分实验条件后再引用");
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()
    `);
    await page.waitFor(`[...document.querySelectorAll('main button')].some(b => b.textContent.includes("记录判断并关闭") && !b.disabled)`);
    await page.evaluate(`[...document.querySelectorAll('main button')].find(b => b.textContent.includes("记录判断并关闭"))?.click()`);
  }
  const saved = await page.waitFor(`JSON.parse(localStorage.getItem("loom.conflicts.v1"))[0]?.status === 'resolved'`);
  check("写下判断并保存", !!saved);
  if (saved) {
    // 本用例运行于独立临时浏览器。保留同 ID 素材，移除归档字段，模拟新设备首次加载。
    await page.evaluate(`
      (() => {
        const sources = JSON.parse(localStorage.getItem("loom.kb.v1"));
        const conflicts = JSON.parse(localStorage.getItem("loom.conflicts.v1"));
        sessionStorage.setItem("test.backup", JSON.stringify({format:"loom-backup",version:1,sources,conflicts,edges:null}));
        for (const s of sources) {
          delete s.absorbed;
          delete s.absorbedBy;
          delete s.supersededBy;
        }
        localStorage.setItem("loom.kb.v1", JSON.stringify(sources));
        localStorage.removeItem("loom.conflicts.v1");
        location.reload();
        return true;
      })()
    `);
    await page.waitFor(`!!document.querySelector('aside input[type=file]') && !!document.querySelector("main input")`);
    await page.evaluate(`
      (() => {
        const input = document.querySelector('aside input[type=file]');
        const transfer = new DataTransfer();
        transfer.items.add(new File([sessionStorage.getItem("test.backup")],"backup.json",{type:"application/json"}));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", {bubbles:true}));
        return true;
      })()
    `);
    const preview = await page.waitFor(`!!document.querySelector('aside dialog[open]')`);
    if (preview) {
      await page.evaluate(`[...document.querySelectorAll('aside dialog button')].find(b=>b.textContent.includes("合并导入"))?.click()`);
    }
    const merged = await page.waitFor(`
      (() => {
        const [c] = JSON.parse(localStorage.getItem('loom.conflicts.v1') ?? '[]');
        const sources = JSON.parse(localStorage.getItem('loom.kb.v1'));
        return c?.note === "区分实验条件后再引用"
          && sources.find(s => s.id === c.aId)?.absorbed?.includes(c.bId)
          && sources.find(s => s.id === c.bId)?.absorbedBy === c.aId;
      })()
    `);
    check("同 ID 备份导入恢复判断和双向归档", !!merged);
  }

  /* ---------- 5. 研究台与经典版共享素材，修改研究记录不应改写素材 ---------- */
  const classic = await page.evaluate('localStorage.getItem("loom.kb.v1")');
  await page.send("Page.navigate", { url: BASE + "/study" });
  const deskReady = await page.waitFor(
    `document.querySelector('main.lm-main[aria-busy="false"]') && document.querySelectorAll(".lm-card").length === 2`,
  );
  if (deskReady) {
    await page.evaluate(`document.querySelector(".lm-card-end")?.click()`);
  }
  const paper = await page.waitFor(
    `document.querySelector('dialog[open] blockquote')?.textContent.includes("71.17") && document.querySelector('dialog[open] a')?.href.endsWith("#page=5")`,
  );
  check("研究台展示两项对照并可追溯到论文页码", Boolean(paper));
  if (paper) {
    await page.evaluate(`document.querySelector('dialog [aria-label="关闭"]')?.click()`);
    await page.waitFor(`!document.querySelector('dialog[open]')`);
    await page.evaluate(`document.querySelector('[aria-label="星标当前研究"]')?.click()`);
  }
  const marked = await page.waitFor(
    `JSON.parse(localStorage.getItem("loom.study.v1"))?.studies[0].starred`,
  );
  if (marked) {
    await page.evaluate(`(() => {
      const textarea = document.querySelector(".lm-editor textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea, "先按任务分类。");
      textarea.dispatchEvent(new Event("input", {bubbles: true}));
    })()`);
  }
  const needsRef = await page.waitFor(
    `JSON.parse(localStorage.getItem("loom.study.v1"))?.studies[0].draft === "先按任务分类。" &&
      document.querySelector(".lm-editor .lm-primary")?.disabled`,
  );
  if (needsRef) {
    await page.evaluate(`document.querySelector('.lm-cite [aria-label="引用 1"]')?.click()`);
    await page.waitFor(`document.querySelector(".lm-peek")?.textContent.includes("71.17")`);
    await page.evaluate(`document.querySelector(".lm-editor .lm-primary")?.click()`);
  }
  const cited = await page.waitFor(
    `(() => {
       const h = JSON.parse(localStorage.getItem("loom.study.v1"))?.studies[0].history[0];
       return h?.ids.length === 2 && h.refs.length === 1 && h.refs[0].sourceId === "s7" &&
              h.refs[0].kind === "paper" && h.text === "先按任务分类。";
    })()`,
  );
  check("未选摘录时不能保存，判断只引用手动选定的一项", Boolean(needsRef && cited));
  if (cited) {
    await page.evaluate(`document.querySelector(".lm-saved .lm-outline")?.click()`);
    await page.waitFor(`document.querySelector(".lm-defer")`);
    await page.evaluate(`document.querySelector(".lm-defer")?.click()`);
  }
  const deferred = await page.waitFor(
    `(() => {
      const study = JSON.parse(localStorage.getItem("loom.study.v1"))?.studies[0];
      return study?.deferred && study.history.length === 1;
    })()`,
  );
  check("暂不判断保留待补标记，不写入第二条判断", Boolean(deferred));
  await page.evaluate(`Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="核对证据")?.click()`);
  const sideBySide = await page.waitFor(
    `document.querySelectorAll("dialog[open] .lm-check-card mark").length===2 && document.querySelector(".lm-review-form [type=submit]").disabled`,
  );
  if (sideBySide) {
    await page.evaluate(`document.querySelector(".lm-verdicts button").click()`);
    await page.evaluate(`(() => {
      const textarea = document.querySelector(".lm-review-form textarea");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea, "两组开发者的任务不同。");
      textarea.dispatchEvent(new Event("input", {bubbles:true}));
    })()`);
    await page.waitFor(`!document.querySelector(".lm-review-form [type=submit]").disabled`);
    await page.evaluate(`document.querySelector(".lm-review-form [type=submit]").click()`);
  }
  const reviewed = await page.waitFor(`(() => {
    const s = JSON.parse(localStorage.getItem("loom.study.v1")).studies[0];
    const r = s.reviews?.[0];
    return r?.note==="两组开发者的任务不同。" && r.decision==="different" &&
      r.refs.length===2 && r.refs.every(x=>x.kind==="paper") &&
      s.history.length===1 && s.history[0].refs.length===1 && s.deferred;
  })()`);
  check("并排核对两份论文，保存核对不会覆盖已有判断和引用", Boolean(sideBySide && reviewed));
  // Use the same deferred question, now with an explicit, separate research gap.
  if (reviewed) {
    await page.evaluate(`(() => {
      const field=document.getElementById("lm-missing");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, "团队维护记录");
      field.dispatchEvent(new Event("input",{bubbles:true}));
    })()`);
    await page.waitFor(`JSON.parse(localStorage.getItem("loom.study.v1")).studies[0].followUp?.gap==="团队维护记录"`);
    await page.evaluate(`document.querySelector(".lm-gap-note button")?.click()`);
  }
  const revisitOpen = await page.waitFor(
    `document.querySelector("dialog[open] .lm-return-card")?.textContent.includes("团队维护记录")`,
  );
  if (revisitOpen) {
    await page.evaluate(`document.querySelector(".lm-end-return").click()`);
    await page.waitFor(`!!document.querySelector(".lm-return-empty")`);
    await page.evaluate(`document.querySelector(".lm-return-tabs button:last-child").click()`);
    await page.waitFor(`!!document.querySelector(".lm-return-card .lm-outline")`);
    await page.evaluate(`document.querySelector(".lm-return-card .lm-outline")?.click()`);
    await page.waitFor(`!!document.querySelector(".lm-return-empty")`);
    await page.evaluate(`document.querySelector('dialog [aria-label="关闭"]')?.click()`);
  }
  const restored = await page.waitFor(`(() => {
    const s=JSON.parse(localStorage.getItem("loom.study.v1")).studies[0];
    return !s.closedAt && s.deferred && s.followUp?.gap==="团队维护记录" &&
      s.history.length===1 && s.history[0].text==="先按任务分类。" && s.reviews.length===1;
  })()`);
  check("结束再恢复回顾，待补说明与原判断、核对记录分开保存", Boolean(revisitOpen && restored));
  const beforeSearch = await page.evaluate('localStorage.getItem("loom.study.v1")');
  await page.evaluate(`Array.from(document.querySelectorAll('aside nav button')).find(b=>b.textContent.includes("素材库"))?.click()`);
  const openedLibrary = await page.waitFor(`!!document.querySelector('dialog[open] .lm-finder input')`);
  const searchFor = (term) => page.evaluate(`(() => {
    const input=document.querySelector(".lm-finder input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(term)});
    input.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  let clue, foundText;
  if (openedLibrary) {
    await searchFor("分清哪些条件不同");
    clue = await page.waitFor(`document.querySelector(".lm-library-preview b")?.textContent === "收藏理由"`);
    await searchFor("55.8%");
    await page.waitFor(`document.querySelector(".lm-library-preview b")?.textContent === "正文"`);
    await page.evaluate(`document.querySelector(".lm-library-row .lm-option")?.click()`);
    foundText = await page.waitFor(`document.querySelector(".lm-reading mark")?.textContent==="55.8%" &&
      document.querySelector(".lm-match-tools")?.textContent.includes("第 3 段")`);
    await page.evaluate(`document.querySelector('dialog [aria-label="关闭"]')?.click()`);
    await page.waitFor(`!document.querySelector("dialog[open]")`);
  }
  const afterSearch = await page.evaluate('localStorage.getItem("loom.study.v1")');
  check("收藏理由单列，正文搜索定位到第 3 段，浏览不修改判断", Boolean(clue && foundText && beforeSearch === afterSearch));
  const beforeCloud = await page.evaluate('localStorage.getItem("loom.study.v1")');
  await page.evaluate(`[...document.querySelectorAll(".lm-tabs button")].find(b=>b.textContent==="云端分析")?.click()`);
  const cloudOpen = await page.waitFor(
    `document.querySelector(".lm-cloud")?.offsetWidth > 0 &&
    document.querySelector(".lm-cloud-input")?.textContent.includes("2 份素材") &&
    document.querySelector(".lm-cloud")?.textContent.includes("云端重算")`,
  );
  await page.evaluate(`document.querySelector(".lm-switch button:nth-child(2)")?.click()`);
  const questionReady = await page.waitFor(`document.querySelector(".lm-ask textarea")?.value.includes("编程")`);
  await page.evaluate(`document.querySelector(".lm-switch button:nth-child(3)")?.click()`);
  const briefReady = await page.waitFor(`document.querySelector(".lm-send")?.textContent.includes("生成简报")`);
  const unchanged = await page.evaluate('localStorage.getItem("loom.study.v1")');
  check("云端分析三个入口就绪，切换功能不改研究记录", Boolean(cloudOpen && questionReady && briefReady && beforeCloud===unchanged));
  const afterDesk = await page.evaluate('localStorage.getItem("loom.kb.v1")');
  check("研究台星标不覆盖经典版知识库", Boolean(marked && classic && classic === afterDesk));
  // Fill this isolated browser profile with enough records to force scrolling.
  await page.evaluate(`(() => {
    const b = JSON.parse(localStorage.getItem("loom.study.v1"));
    for (let i=0; i<70; i++) b.studies.push({id:"test-"+i,question:"测试研究 "+i,ids:[],history:[]});
    localStorage.setItem("loom.study.v1",JSON.stringify(b));
    location.reload();
  })()`);
  const rail = await page.waitFor(`(() => {
    const scroller = document.querySelector("aside .lm-scroll");
    if (document.querySelectorAll("aside .lm-records button").length<70 ||
        !scroller || scroller.scrollHeight<=scroller.clientHeight) return false;
    const r = scroller.getBoundingClientRect();
    return {x:Math.round(r.left+45), y:Math.round(r.top+55),
      top:document.querySelector("aside .lm-create").getBoundingClientRect().top,
      foot:document.querySelector("aside .lm-foot").getBoundingClientRect().top,body:scrollY};
  })()`);
  const scroller = 'document.querySelector("aside .lm-scroll")';
  async function wheel(deltaY) {
    await page.send("Input.dispatchMouseEvent", {
      type: "mouseWheel", x: rail.x, y: rail.y, deltaX: 0, deltaY,
    });
  }
  let independent = false;
  let dragged = false;
  if (rail) {
    const stationary = `scrollY===${rail.body}
      && document.querySelector("aside .lm-create").getBoundingClientRect().top===${rail.top}
      && document.querySelector("aside .lm-foot").getBoundingClientRect().top===${rail.foot}`;
    await wheel(700);
    const down = await page.waitFor(`${scroller}.scrollTop>200`);
    const pinned = await page.evaluate(stationary);
    await wheel(-900);
    const back = await page.waitFor(`${scroller}.scrollTop===0`);
    independent = !!(down && pinned && back);

    const initial = await page.evaluate('localStorage.getItem("loom.study.v1")');
    const row = await page.evaluate(`(() => {
      const b = document.querySelectorAll("aside .lm-records button")[2].getBoundingClientRect();
      return {x: Math.round(b.left+40), y: Math.round(b.top+b.height/2)};
    })()`);
    const mouse = (type, dy) => page.send("Input.dispatchMouseEvent", {
      type, x: row.x, y: row.y-dy, button: "left",
      buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1,
    });
    await mouse("mousePressed", 0);
    for (let dy = 10; dy <= 130; dy += 10) await mouse("mouseMoved", dy);
    await mouse("mouseReleased", 130);
    const panned = await page.waitFor(`${scroller}.scrollTop>100 && ${stationary}`);
    const afterDrag = await page.evaluate('localStorage.getItem("loom.study.v1")');
    dragged = !!(panned && initial === afterDrag);
  }
  check("长侧栏可独立上下滚动，正文、新建入口和底部工具保持原位", independent);
  check("按住研究记录拖动侧栏不会误切换研究", dragged);
  page.close();

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 通过`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("E2E 失败：", error.message);
  process.exit(1);
});
