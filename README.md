# 织识 Loom · 个人知识库助手

> 把碎片织成结构：带引用的检索、可追问的关联图谱、写到一半会告诉你缺什么的缺口检测。

一个面向真实资料库的 AI 知识助手。核心主张：**知识管理的价值不在「存」，而在「连接」和「输出」**。

**在线演示**：http://8.163.104.134 · **技术报告**：[docs/TECH-REPORT.md](docs/TECH-REPORT.md) · **演示稿**：[docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md)

---

## 快速开始

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

**本地功能无需 API Key。** 可以直接检索、对照证据、写判断，也可以在经典工作台使用缺口检测、本地简报与图谱。研究台的云端功能需要可用的模型配置。

```bash
pnpm verify   # 工程健康度 8 项 + 类型检查 + 单元测试
pnpm build
node tests/study-cloud.mjs   # 构建后用两个本机服务验证云端接口和额度，不访问真实模型
```

---

## 主要页面

| 路由 | 作用 |
|---|---|
| `/` | 落地页：品牌主张 + 黑洞星云主视觉（three.js 着色器实时绘制） |
| `/study` | 研究台，支持证据对照、原文选段、个人判断与云端分析 |
| `/kb` | 作品主体：知识库 / 收件箱 / 问答 / 缺口 / 冲突 / 文件夹 / 关联图谱 / 简报（共 8 个视图） |
| `/kb/settings` | 模型接入：填任意 OpenAI 兼容端点，可测试连接 |

### 在研究台使用云端分析

1. 打开 `/study`，通过「调整素材」选择当前研究的材料，再进入「云端分析」。可以在「模型接入」里临时使用自己的模型，刷新页面后临时配置即清除。研究台依次优先使用本页临时配置、同一站点 `/kb/settings` 保存的文本模型、服务端共享模型。服务端可用 `DEEPSEEK_API_KEY` 配置共享能力，密钥请留在服务器环境变量中。
2. 展开「核对发送内容」。关系与冲突分析接收 2 到 24 份材料，每份发送标题及压缩空白后的正文开头，最多 520 个 UTF-16 单位。问答与研究简报接收问题和 1 到 8 份材料，每份发送标题及最多 900 个 UTF-16 单位的正文。不会发送其他材料、私人笔记、历史判断或来源链接字段。
3. 只有点击相应运行按钮才会把材料通过织识服务器发送给模型。测试连接只发送测试消息。模型服务可能按量计费，停止等待不保证服务商取消计费。使用个人模型时，服务地址、模型名和 Key 随请求交给织识服务器转发。仅在可信的 HTTPS 站点和服务上使用自己的密钥。
4. 「云端重算」给出成对关系，疑似冲突需核对两份摘录。点击问答或简报中的编号可查看来源。编号校验只能检查编号是否合法。保存个人判断前仍需亲自选择摘录。切换研究、修改问题、更换对照材料或刷新页面会清除当前云端结果。需要留存时可复制简报。

研究台和经典版在浏览器中分别保存研究记录与素材。研究台只在当前对照范围内分析，经典工作台的全库图谱、归档和日报继续独立使用。

![落地页](docs/screenshots/landing-1-desktop.png)
![知识库](docs/screenshots/kb-1-library.png)
![关联图谱](docs/screenshots/kb-10-graph.png)

---

## 核心能力

| 能力 | 说明 |
|---|---|
| **入库** | 粘贴 / `.md`·`.txt` / **PDF（服务端抽取，兼容区汉字自动归一）** / 链接抓取 / 截图与论文页（视觉模型转录） |
| **意图门** | 入库必须写「为什么存它」，留空进「收件箱」等补 |
| **检索问答** | 短语切分 + IDF + 词根回退；回答**强制带引用**；可再交模型生成综述 |
| **缺口检测** | 写下一句写作目标 → 逐条查证据覆盖度 → 「有支撑 / 偏薄 / 空白」+ 结论 |
| **关联图谱** | 3D 力导向图；本地算法或**云端模型**建联，点一条关系只亮这一对 |
| **冲突处理** | 模型判出「矛盾」后进入待办；**必须写下判断**才能关闭，未处理则简报锁定 |
| **简报** | 今日新增、待消化、7 天未打开、单一来源主题；总结可**由云端模型生成** |
| **库外补充** | 库里答不了时，模型用自己的知识补一段，**单独成块标注「没有出处」**，不与引用混在一起 |
| **补材料** | 发现缺口后，让模型推荐真实存在的材料，**用户点一下才抓取入库**，自动写入收藏理由 |

### 冲突为什么必须处理



这不是「提示一下」：只要还有未处理冲突，**简报整页锁定**——因为同时引用两条互相矛盾的素材，写出来的总结一定是错的。

---

## 两条建联路径

| | 本地算法 | 云端模型 |
|---|---|---|
| 判据 | IDF 加权余弦相似度 + 标签加成 | LLM 语义判断 |
| 输出 | 强度等级（强/中/弱） | **关系类型**（支持 / 矛盾 / 重复 / 相关）+ 一句理由 |
| 成本 | 0 | 约 ¥0.01 / 次（24 条素材） |
| 触发 | 默认 | `/kb/settings` 配 Key 后点「云端重算」 |
| 降级 | — | 调用失败自动回退本地，图不清空 |

> 百分数是**本文库内的强度排名**，不是相似度评分——同一对素材换一批邻居，排名就会变。

> 预置的 8 条素材全部是**真实公开材料**（Fortune / Anthropic / arXiv / APS），标题、日期、链接均可核对；正文为中文整理稿，引用以原文为准。
> 其中 **s7（Copilot 提效 55.8%）与 s8（METR 实测慢 19%）是刻意选的一对矛盾证据**，用于演示冲突检测。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 框架 | Next.js 15 App Router + TypeScript strict |
| 样式 | Tailwind v4（Aurora 色阶，颜色统一走 `--kb-*` 变量） |
| 状态 | Zustand 单 store |
| 3D | three.js（**按需加载**，不进首屏）+ 自定义片元着色器 / 点精灵着色器 |
| 模型 | 任意 OpenAI 兼容端点（默认 DeepSeek-V4.1-Flash，**本身支持图片**）；也可另配视觉模型（GLM-4V / qwen-vl） |

### 几个关键决定

1. **知识图谱用 three.js，落地页主视觉用片元着色器**，两者都通过 `dynamic(ssr: false)` 隔离，`/kb` 首屏仍只有 126KB。
2. **颜色只有一个来源**：`app/kb/kb.css` 的 `--kb-*` 变量，组件里禁止写裸 hex（`pnpm audit:ui` 强制）。
3. **云端失败不阻塞**：关系分析失败回退本地算法并提示原因，而不是白屏。
4. **出错可诊断**：错误条带「复制」，一键拿到时间、接口、状态码、浏览器，便于定位。

---

## 目录结构

```
app/
  page.tsx                 落地页（Server Component）
  kb/page.tsx              知识库主体
  kb/settings/page.tsx     模型接入
  api/ingest               链接抓取
  api/relations            云端建联
  api/llm/test             连接测试
components/
  landing/                 星云画布 + 客户端挂载点
  kb/                      知识库全部视图与组件
lib/
  kb/graph.ts              建图与 3D 布局（含单元测试）
  kb/text.ts               分词 / 排序 / 摘要
  kb/gaps.ts               缺口检测
  kb/relations.ts          云端建联客户端
  kb/store.ts              Zustand 状态机
docs/                      架构、设计系统、约定、路线图、产品规格
```

---

## 工程自检

```bash
pnpm verify
```

```
工程健康度  8/8 项通过
  ✓ 裸字号 0 处        ✓ 裸 hex 色值 0 处
  ✓ any/ts-ignore 0 处  ✓ 组件直连 store 0 个文件
  ✓ 卡片配方集中        ✓ console.log 0 处
  ✓ 测试文件 4 个
```

---

## 文档

| 文档 | 内容 |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 分层、状态边界、两条建联路径、降级策略 |
| [DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | Aurora 色阶、字号、组件规范、无障碍 |
| [CONVENTIONS.md](docs/CONVENTIONS.md) | 目录归属、命名、复用、Git、DoD |
| [ROADMAP.md](docs/ROADMAP.md) | 阶段计划与验收物 |
| [PRODUCT-SPEC.md](docs/PRODUCT-SPEC.md) | 产品定位、功能清单、演示脚本 |
| [ENGINEERING-STANDARDS.md](docs/ENGINEERING-STANDARDS.md) | 八维审计快照与待办 |
| [REFERENCES.md](docs/REFERENCES.md) | 可借鉴的开源项目与合规红线 |
| [DEPLOY.md](docs/DEPLOY.md) | 部署步骤、环境变量、上线回归清单 |
| [TECH-REPORT.md](docs/TECH-REPORT.md) | 技术报告（问题、取舍、架构、实现、评测） |
| [PROJECT-INTRO.md](docs/PROJECT-INTRO.md) | 作品介绍（按提交要求的 7 个小节） |
| [SUBMISSION.md](docs/SUBMISSION.md) | 提交信息表（可复制粘贴） |
| [VIDEO-SCRIPT.md](docs/VIDEO-SCRIPT.md) | 演示视频分镜脚本（逐字口播 + 操作顺序） |
| [DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md) | 现场演示稿 + 可能被问到的问题 |

### 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 开发模式 |
| `pnpm demo` | 构建后启动演示实例 |
| `pnpm verify` | 设计规则 + 类型 + 单元测试 |
| `pnpm test:e2e` | 浏览器冒烟测试（需先启动服务） |
| `pnpm eval:relations` | 关系判定质量评测（20 条素材） |
| `pnpm eval:qa` | 问答质量抽测 |
| `pnpm eval:perf` | 首屏性能测量（4G + 降速） |
| `pnpm build:pdf` | 把技术报告渲染成 PDF |
| `pnpm build:pdf:all` | 技术报告 + 演示稿 + 分镜脚本，三份 PDF |
| `pnpm verify:full` | 以上全部 |

---

## 部署

单实例 Next 应用，无需数据库（数据在浏览器 localStorage）。把 Key 放在**服务端环境变量**里，浏览器永远拿不到。

```bash
# .env.local（或平台的环境变量配置）
DEEPSEEK_API_KEY=sk-...
DEEPSEEK_BASE_URL=https://api.deepseek.com/v1
DEEPSEEK_MODEL=deepseek-flash

# 视觉模型（可选）：主模型支持图片时，下面三行全部留空即可复用
VISION_API_KEY=sk-...
VISION_BASE_URL=https://open.bigmodel.cn/api/paas/v4
VISION_MODEL=glm-4v-flash

# 演示额度（防止共享 Key 被刷）
DEMO_QUOTA_PER_IP=20
DEMO_QUOTA_GLOBAL=300
```

规则：

1. **用户自己的 Key 优先**：在 `/kb/settings` 填了 Key 就用他的，不限流
2. **没有才用服务端 Key**：按 IP 每天 20 次 + 全局每天 300 次，超了提示「填自己的 Key」
3. 任何失败都回退本地算法，页面不会失去已有能力

按 100 位评审每人点 3 次估算，整个评审期成本约 **¥3**。
