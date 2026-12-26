# 评测记录与版本对应

所有记录只含公开研究整理与虚构数据。每道题只记一次。不同顺序和不同实现的重复运行用于检查稳定性。

## 校园留出题的第一次测试

严格指标检查前三条引文的来源。必须覆盖全部必需文档，且不能含禁止文档。应拒答时要求零引文。本指标不评价生成文本的正确性。标注、顺序规则及异常处理见 [冻结说明](../holdout/README.md)。

| campus-24-initial.json 中的索引 | GitHub 可检出提交 | 单源 | 多源 | 应拒答 | 合计 |
| --- | --- | ---: | ---: | ---: | ---: |
| 0 交接版 | e63dc50e807892b2a80ebeb92490defec06f9ddb | 3/8 | 6/8 | 1/8 | 10/24 |
| 1 上一版网页 | 1a84c855ba96148c458db919a7af4e3618bdafbc | 5/8 | 3/8 | 1/8 | 9/24 |
| 2 第一轮修复 | b95ce8627915705aafa3c102d39537f33904ec08 | 5/8 | 3/8 | 4/8 | 12/24 |

首次比较的材料 SHA-256 为 `2843cd5192aaded0471eb3b966c0fc1e4bf9f559bf21a4bca00c45b5289bed03`。清单 SHA-256 为 `1c8f3e5b69cd4be93d0a19532eb1210f4666c4497817f937bb60e46862411d24`。保留首次记录，即使后续修正使分数变化。第一轮相对上一版 4 题改善，1 题退步。反序测试三版各自总分不变。第一轮之后这 24 题转为已知回归集。

公开分支保留每次提交的文件树、父子顺序、日期及说明。几次未公开提交在公开副本中换用 GitHub 隐私邮箱，哈希随之改变。冻结说明中的原本地编号 `c805af5` 对应上表的索引 1。请使用下面的公开编号复现，不必修改冻结材料。

~~~sh
set -eu
out=$(mktemp -d)
for rev in e63dc50 1a84c855ba96148c458db919a7af4e3618bdafbc b95ce8627915705aafa3c102d39537f33904ec08
do
  mkdir "$out/$rev"
  git archive "$rev" lib | tar -xf - -C "$out/$rev"
done
node evals/holdout/run.mjs "$out/e63dc50" "$out/1a84c855ba96148c458db919a7af4e3618bdafbc" "$out/b95ce8627915705aafa3c102d39537f33904ec08" > "$out/first.json"
python3 evals/holdout/audit.py < "$out/first.json"
# 以下逐字节比较还包括 Node 版本。原运行版本为 v22.24.0。
cmp "$out/first.json" evals/records/campus-24-initial.json
~~~

## 第二轮检索的交叉检查

第二轮冻结提交为 `d67473d73b2fc596dc7a824290a648b29eedf15d`。在前述 3 个实现之后附加它作为索引 3。用四份独立的 `lib` 目录运行，目录顺序不能改动。

| 记录 | 交接版 | 上一版网页 | 第一轮 | 第二轮 |
|---|---:|---:|---:|---:|
| [24 题再测](campus-24-retest.json)，第二轮已看过样本 | 10/24 | 9/24 | 12/24 | 24/24 |
| [新 28 题首次测量](unseen-28-initial.json)，冻结前未见这批样本 | 10/28 | 17/28 | 19/28 | 17/28 |

28 题由另一位 AI 代理在不接触实现和旧题的情况下独立编写和标注。清单摘要及评分程序在第二轮提交前固定。没有真人盲评。这是检索检查，不涉及调用模型。第二轮和上一版网页同为 17/28，具体有两题变好，两题退步。与第一轮相比，单来源均为 12/14，应拒答均为 3/6。多来源从 4/8 降至 2/8，A5 与 B4 没有返回来源。调换文档顺序没有改变这两个版本的逐题排序。这组结果表明，开发题全过也不能保证对未见表述有效。首次检查后 28 题开放诊断，后续一律标作回归。

```sh
# 接上面的脚本
v2=d67473d73b2fc596dc7a824290a648b29eedf15d
mkdir "$out/$v2"
git archive "$v2" lib | tar -xf - -C "$out/$v2"
set -- "$out/e63dc50" "$out/1a84c855ba96148c458db919a7af4e3618bdafbc" "$out/b95ce8627915705aafa3c102d39537f33904ec08" "$out/$v2"
node evals/holdout/run.mjs "$@" > "$out/retest.json"
node evals/unseen-28.mjs "$@" > "$out/28.json"
python3 evals/holdout/audit.py < "$out/retest.json"
python3 evals/audit28.py < "$out/28.json"
```
