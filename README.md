# 见微 · 入企诊断｜赛道四

[下载项目源码 ZIP](https://github.com/Andre-lingfeng/loom/raw/refs/heads/jianwei-track4/jianwei-track4-source.zip) · [使用说明](https://jianwei-pilot-lab.modesthyssop256.chatgpt.site/guide/) · [直接运行](https://jianwei-pilot-lab.modesthyssop256.chatgpt.site/)

从企业访谈中找出适合 AI 的工作，比较见效速度与实施难度。核对原话、补访改判，再导出试点方案和验收记录表。

## 开始试用

1. 打开网页或解压源码包后打开 `app/见微-离线版.html`。浏览器本地规则无需登录或密钥。
2. 选择“精密制造”并点击“开始诊断”。首选为尺寸检验单转录。
3. 在“关键追问”下粘贴 `app/examples/02-补访追加.txt` 的全文，点击“补充并重新诊断”。核对撤权后的首选和引文，进入“试点方案”下载验收记录表，导出 HTML 报告。

## 从源码运行

完整解压后在 app 目录使用 Node.js 24 执行 `node server.mjs`，访问终端显示的本机地址。执行 `node --test` 和 `node scripts/verify.mjs .` 可离线复核。

可选 GPT-6.3 Astra（`gpt-6.3-astra`）需要自备权限。使用已登录的 Codex CLI 执行 `node server.mjs --codex`，或为支持严格 JSON Schema 的兼容服务配置服务端环境变量 `T4_BASE_URL`（HTTPS，以 /v1 结尾）、`T4_API_KEY` 并运行 `node server.mjs --api`。每次确认后会发送全部材料和补访，请先脱敏并核实外发许可。公开试用页未启用模型接口。

项目源码 ZIP 共 508,011 字节，SHA-256 为 `46119712985583992c6a2d1cfe724e9518913a847308b84e4ca5ae99205603de`。本分支独立存放赛道四交付文件。
