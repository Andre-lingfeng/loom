# 评测脚本

[本地原文核验与反例](EVIDENCE.md) · [范围检索与参考项目](PHASE5.md) · [网页版复验命令](../docs/WEB.md)

## 国赛复核

在仓库根目录用 Node.js 22.24 与 Python 3.10+ 运行 `python3 -B scripts/recheck-national.py`。从完整克隆可再加 `--full-history` 重建历史记录。复核在本地运行，无需密钥。逐题分数、失败样例与识别边界见[国赛索引](../docs/NATIONAL.md)、[检索](records/README.md)、[两轮问答](rag-record/RESULTS.md)、[浏览器模型记录](records/cloud/README.md)及[虚构抽检单](records/vision/README.md)。

## 关系判定评测

[DeepSeek 四轮真实对照及应用检查](RELATIONS-LIVE.md)记录了后续实测、解释错误和统计限制。

从仓库根目录运行。需要 Node 20+，离线评测无需依赖。原报告的指标及新旧差异见[复核与验证方案](RELATIONS-AUDIT.md)。

```bash
node --test evals/relations.test.mjs
python3 evals/relations-check.py
node evals/relations.mjs --replay saved.json --suite audit
node evals/relations.mjs --replay saved.json --suite bridge
```

输入支持单个 API 响应、响应数组或本工具的结果文件。每个响应需有 relations 数组，边包含 source、target、kind、strength。无输入哈希的旧文件需人工核实来源和顺序。audit 使用 20 条原材料和暂定标签，bridge 沿用五个历史正例供计分器对照。controls 使用另一组 8 条合成材料，单独运行。

以下为可选的真实请求，会消耗额度，需要先配置服务端模型。仅在明确要评测时执行。

```bash
EVAL_RUNS=4 EVAL_ENDPOINT=http://127.0.0.1:3000/api/relations node evals/relations.mjs --live --out fresh.json
node evals/relations.mjs --suite controls --live --out controls.json
```

可用 EVAL_MODEL 和 EVAL_REVISION 记录实际服务配置，仅用于日志。输出文件不覆盖，勿重复命名。程序返回 1 代表参数或文件错误，2 代表有失败轮，需检查 summary.attempts。保存的结果可能含模型生成的理由，分享前请审核。

## 其余评测

问答与性能评测要求运行中的服务，涉及云模型时会消耗额度。

### 2. 问答质量

```bash
pnpm eval:qa
```

4 个问题，覆盖库内可答、库内不可答、跨材料综合。脚本只打印输出，**判断需要人来看**：

- 有没有引用编号 `[1]`
- 有没有分成「库中依据 / 库外补充」
- 库内不可答时，是否老实说"素材里没有"

### 3. 首屏性能

```bash
pnpm eval:perf

# 指到线上，或用 CHROME_PATH 指定浏览器
EVAL_BASE=http://你的域名 pnpm eval:perf
```

模拟 **390×844 移动端 + 4G 网络 + 4 倍 CPU 降速**，输出落地页与工作台的 LCP、DCL、load。
