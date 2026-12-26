# 网页版开发与交接

主入口见 [README](../README.md)。正式运行包含 Next.js 服务、静态资源和浏览器本地数据三部分。模型、网址提取和运行指标依赖服务端。访问网页的设备保有自己的资料。发布另一台服务器不会自动迁移这些资料。

## 目录分工

| 变更意图 | 从这里开始 | 边界 |
| --- | --- | --- |
| 修改研究台布局或交互 | `components/study/StudyDesk.tsx`、`desk/` | 外层组合导航、当前研究、对话框和证据面板。`useWorkspace` 接管载入、保存失败和跨页变化，`studyCommands` 组织显式操作 |
| 新增一种文档 | `lib/kb/importing/`、`components/study/intake/` | 读取正文、批次预检、生成入库计划分开。`planImport` 接收时间与 ID 生成函数。失败或重复的项目不影响其他预览 |
| 调整检索 | `lib/kb/search/`、`lib/kb/retrieval.ts` | 候选、问题限制、近邻词、评分、选材和摘录分离。两种工作台共用规则。在改评分前添加反例 |
| 调整原文锚点 | `lib/kb/anchors.ts`、`structure.ts`、`pdf-pages.ts`、`components/study/reader/` | 来源、版本、起止偏移共同确定摘录，偏移按 UTF-16 计算。相同句子多次出现时交给用户选择。PDF 页号是导入文件中的物理页 |
| 调整判断、比较和回顾 | `lib/kb/study.ts`、`research.ts`、`review.ts`、`revisit.ts` | 保存结果要能回到当时的素材集合与原句。旧判断不随当前对照列表变更 |
| 修改数据格式 | `lib/kb/storage/`、`backup/`、`checkpoint.ts` | 解析、校验、合并预案和实际持久化分开。保留旧版导入样例，先检查失效引用、编号冲突和替换风险，再写入 |
| 经典工作台 | `lib/kb/store.ts`、`lib/kb/classic/` | Zustand 负责组装。问答、建议、简报的请求生命周期通过接口注入。自动重算在触发前再次核对授权。局部重算保留范围外待办 |
| 模型与网页读取 | `lib/kb/cloud-analysis.ts`、`cloud-client.ts`、`lib/server/`、`app/api/` | 本地决定发送窗口、校验返回引用。请求适配器负责网络。`study-cloud.ts` 保留旧评测接口。网页读取与模型请求分别校验目标 |
| 网页和离线差异 | `components/study/runtime.ts`、`scripts/local/entry.tsx` | 共用研究台与数据结构。离线入口内嵌 worker，内容安全策略阻止网络连接。不要为两个入口维护两套业务实现 |
| 使用手册 | `components/study/guide.ts`、`app/guide/` | 快速说明和完整手册共用文案。更新章节或分页时同步检查打印版 |

`pnpm check:boundaries` 解析 TypeScript 的运行时导入链。它会检查纳入名单的领域模块是否直接使用浏览器、存储、进程和网络接口，检查循环依赖与部分界面越界。新增领域入口请同步更新 `scripts/check-boundaries.mjs`。静态规则无法捕获所有动态行为，涉及数据流的修改还要跑浏览器用例。

## 安装与验收

已使用 Node.js 22.24.0 与 pnpm 11.25.0。建议从没有 `node_modules`、`.next` 和本地环境文件的源码目录开始。以下命令在项目根目录运行。

~~~sh
pnpm install --frozen-lockfile
pnpm verify
pnpm test:evidence
node --test evals/relations.test.mjs
python3 evals/relations-check.py
pnpm build:local
pnpm build
node tests/study-cloud.mjs
node tests/tool-api.mjs
python3 -B scripts/recheck-national.py
pnpm start -H 127.0.0.1 -p 3000
~~~

`pnpm verify` 包括模块边界、界面约束、类型检查和 Node 单元测试。`pnpm test:evidence` 使用 Python 3.10+ 标准库与合成标注。`tests/study-cloud.mjs` 在临时回环端口运行真实路由和模拟模型，只验证协议、拒绝路径、计费计数和解析逻辑，无法评定真实模型质量。

另开终端运行浏览器用例。建议使用独立 Python 虚拟环境，安装 Playwright 和支持中文的 Chrome 或 Chromium。按系统修改浏览器路径。若 Playwright 使用其托管 Chromium，Python 脚本也可以不设置 `CHROME_PATH`。`verify:full` 的 CDP 测试需本机 Chrome 可执行文件。

~~~sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install playwright==1.62.0
export E2E_BASE=http://127.0.0.1:3000
export CHROME_PATH=/usr/bin/chromium
pnpm verify:full
pnpm test:web
python3 scripts/guide-pdf.py
LOOM_LOCAL_FILE=out/loom-local.html LOOM_RESTORE_WEB=1 python3 tests/workbench.py
~~~

- `pnpm test:web` 还会用两种导入顺序核对已知 16 题与原 36 题，并逐条对照最后 80 道新题的建议和原文偏移，检查桌面与窄屏上的原文预览、手动修正、改题清空和重载。另检验编号交互、逐项撤回、两步工具请求、失败恢复和无额外发送。工具路由与模型响应采用受控替身，真实调用记录单列在 [国赛说明](NATIONAL.md)。
- CDP 测试会在专用测试浏览器中变更本地演示数据。使用隔离的测试服务，切勿把环境变量指向公共实例或生产环境。Python 用例要求回环地址。网络测试在浏览器中截获模拟请求。
- 对禁止浏览器导航到 `file:` 的环境，离线测试可额外设置 `LOOM_MEMORY_ORIGIN=1`，在内存中提供同一份 HTML 字节并阻止其他网络请求。该方式不覆盖操作系统双击行为和实际本地文件的存储策略。
- `scripts/guide-pdf.py` 从运行中的 `/guide` 打印 `out/loom-web-guide.pdf`。Linux 建议安装 Noto CJK 字体。验收时检查 4 页均有标题、正文与练习，末页无底色异常。
- 检索实验见 [第五阶段](../evals/PHASE5.md) 和 [独立核验方法](../evals/EVIDENCE.md)。关系判定应另查 [原始实验及评测口径](../evals/RELATIONS-AUDIT.md)。历史分数不能代表当前模型或任何私人资料。

## 云端分析的复查方法

- **联网。** DeepSeek 官方地址 `https://api.deepseek.com` 和 `https://api.deepseek.com/v1` 在服务进程设置了 `HTTPS_PROXY` 时使用该代理。小写变量优先。用 `NO_PROXY=api.deepseek.com` 可指定该域名直连。未设代理时沿用直连。重启进程让配置生效。如果运行环境提供可信 CA 文件，启动 Node 前用 `NODE_EXTRA_CA_CERTS` 指向该文件，始终保留 TLS 验证。代理只由运维配置，勿把代理密码或模型密钥写进代码和构建。其他模型地址和网页读取仍使用原有直连校验，不跟随模型重定向。
- **连接测试。** 「测试连接」会发送一次简短的生成请求。鉴权通过后还须取得完整、非空的可见输出。返回超长截断或只有推理内容时，界面会提示核对模型设置。共享模型健康字段仅表示已经配置。
- **关系重排。** `lib/server/relation-batch.ts` 对已选范围的标题、正文片段进行稳定排序，每次只向模型发送临时编号。先核对摘录与适用条件，再按证据、冲突、强度和固定顺序去重、限制每份最多三条关系，最后还原来访请求的编号。相同材料对的类型不一致时只提示相关并要求核对。超过 24 份时返回 400，避免顺序决定哪些素材被静默丢弃。
- **结果生命周期。** 在同一研究页仅改变顺序时，`lib/kb/relation-session.ts` 根据材料 ID、标题、正文和选段绑定上一次关系与两端引文，沿用当时的时间和用量。临时结果不会写入本地存储、备份或服务端缓存。调序后需重新获取问答和简报。换题、增删材料、换片段或刷新后不能沿用旧关系。显式重算仍是独立请求，模型可能增减弱关联，温度为零也不能保证每次生成相同。
- **问答和核查。** 有材料时，`lib/kb/answer-policy.ts` 在 API 返回前和浏览器显示前验证区段与引用，把缺少的实测、时段、范围、口径或来源映射为固定补证提示。库外的自由文本建议不会进入证据。经典工作台无材料时仍允许主动请求概念背景。背景缺少出处，不能用于引用。`claim-checks.ts` 依据数值、局部用词和否定对象比对分句，检查单位和范围。该检查不能独立证明原文蕴含某项判断。
- **无付费回归。** 生产构建后运行 `node tests/study-cloud.mjs`。本机模拟服务会检查前后调序的模型输入是否相同，核对源编号、错引和截断拒绝、去除无依据建议及额度计数。运行 `pnpm test:web` 会用浏览器调换示例顺序，点击双方引文并核验无新增请求，再检查手动重算和增删后的行为。
- **有付费复核。** 在隔离的回环服务设置自有模型后可用 `EVAL_RUNS=3 node evals/relations.mjs --live --suite audit` 复查历史集，改为 `--suite controls` 单独复查合成对照。只使用公开或获准发送的材料。比较同一组输入的多次关系时应分别报告有标注的逐对判断、未标注的连线和重复运行的交集，不能把未标注的边算对或算错。

## 发布选择

### 常规 Node 服务

运行 `pnpm build` 后启动 `pnpm start -H 127.0.0.1 -p 3000`。在可信反向代理后提供 HTTPS。需要保留安装目录及依赖。构建输出归当前工作目录使用，不在承载访问的目录原地重建。

### 便携服务和容器

在与目标系统相同的 Linux 架构上构建。依赖安装使用冻结的锁文件。请勿将私密文件放入 `public/`。专用构建脚本拒绝项目根目录中的本地环境文件，只允许 `.env.example`。共享 Key 仅在运行时注入。

~~~sh
pnpm build:server
HOSTNAME=127.0.0.1 PORT=3010 node .next/standalone/server.js
~~~

`build:server` 会复制 `public/` 和 `.next/static/`。部署整个 `.next/standalone/`，保留隐藏目录和符号链接。运行时仅需兼容版本的 Node，不能只复制 `server.js`。独立构建与普通 `pnpm build` 复用 `.next`，请在不同副本中进行。

也可直接把该输出封装成镜像。以下例子从仓库根目录运行，端口只绑定本机。

~~~sh
docker build -f deploy/runtime.Dockerfile -t loom-web:local .next/standalone
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  -p 127.0.0.1:3010:3000 loom-web:local
~~~

没有预构建产物时，根目录 `Dockerfile` 提供多阶段路径。它需要在 Docker 构建网络内下载 Corepack 指定的 pnpm 和依赖。若容器无法访问软件包仓库，使用已装好依赖的同平台构建机执行上面的独立构建，再使用 `deploy/runtime.Dockerfile`。运行镜像仍需可用的 `node:22-slim` 基础镜像。

### 离线文件

`pnpm build:local` 输出 `out/loom-local.html`。用近期桌面浏览器打开，保留本地存储权限。按文件路径隔离的浏览器中，重命名或移动文件也可能切换存储空间。先用无敏感内容的样例确认刷新后能读回数据，无法持久保存时改用本机 Node 服务。使用完整 JSON 在两个模式间迁移，不能直接同步。

## 发布前后的核对

1. 记录当前版本、反向代理配置和健康状态。已有站点的用户应先导出浏览器完整 JSON。在原域名、协议和端口下验证升级。生产接入参考 [维护与回退](../deploy/OPERATIONS.md)。
2. 在不同目录和端口启动候选版。访问 `/api/health`、`/`、`/guide`、`/kb`、`/pdf.worker.mjs` 与 `/third-party-licenses.txt`。健康接口的 `ok` 和共享模型是否可用分开判断。若出现 503，分别检查服务进程、监听端口、本机健康接口、反向代理和入口域名。
3. 用公开样例验证新增研究、摘录回跳、保存、刷新、备份、空白浏览器恢复。检查 `/api/health` 的模型能力开关与实际配置。经明确授权再用合成材料在目标供应商上做一次计费调用。勿用个人笔记做连通性测试。
4. 只有候选版验收成功后才切换代理。保留上一版本。异常时先切回原服务，并保留新导出的备份。回退网页代码不会回退浏览器里的数据格式。不要删除站点数据来排查故障。

## 数据与接入清单

- 素材、研究和模型设置都属于当前浏览器站点。可用空间由浏览器决定。恢复点保存在本机 IndexedDB，不能代替外部备份。写入异常时优先导出本页副本，再刷新或更换设备。
- 网页提取发送去除片段标记后的地址。带私有查询参数的网址同样会发给服务器，请先删除敏感参数。图片识别只在主动请求后发送压缩图。Word、Markdown、TXT 和文字 PDF 在研究台本地读取。
- 「模型接入」的临时配置刷新后失效。经典设置「测试连接」不持久化，主动保存会把 Key 以明文留在本站浏览器存储。调用经织识服务器转发。个人接入限公网 HTTPS，切换地址应重新填写凭据。视觉模型使用独立服务地址时须单独配置。
- 共享模型配置名见 [环境变量示例](../.env.example)。先确认供应商支持的模型名。`DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL` 控制文本服务。`VISION_MODEL` 等控制共享视觉服务。自行配置的服务器地址属于部署者信任范围，不接受用户提供的内网目标。
- 逐句核对会对照否定词、实测与预测、数字单位和变化方向。例如原文与回答都写明「从 12 分钟缩短至 8 分钟」，回答紧接「缩短 4 分钟」时可在本机显示「12 − 8 = 4 分钟」。仅复算同一处引文里明确起止值的同单位加减变化，不做跨材料相减、比例或单位换算。算式吻合仍需核对对象和上下文。
- 研究台选中 2 至 24 份素材可分析关系。问答、简报为 1 至 8 份。每份正文上限分别为 520、900 个 UTF-16 单位。逐句核对另行请求。经典工作台自动重算默认关闭，开启且已保存个人模型时可能发送前 24 份可用素材的标题及开头片段。
- 本机额度与指标按服务进程计数，重启会重置，多副本之间不共享。公开服务建议在可信代理处理访问控制、流量和费用上限，重写转发 IP 头，关闭请求正文日志。不要把此版本当成带多用户身份隔离、集中审计或团队同步功能的系统。
