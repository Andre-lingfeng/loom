"""只读复核织识的应用层记录。仅依赖 Python 3.9+ 标准库，离线运行。"""
import copy
import json
from collections import Counter
from pathlib import Path


def require(test, why):
    if not test:
        raise ValueError(why)


def pair(a, b):
    return tuple(sorted((a, b)))


def unique(text, quote):
    i = text.find(quote)
    return bool(quote.strip()) and i >= 0 and text.find(quote, i + 1) == -1


def check_run(group, run):
    docs = group["documents"]
    expected = {pair(a, b): k for a, b, k in group["labels"]}
    require(len(expected) == len(group["labels"]), "同一对材料有重复标注")
    require(sorted(run["order"]) == sorted(docs), "材料集合变了")
    got, degrees = {}, Counter()
    for row in run["relations"]:
        a, b = row["source"], row["target"]
        p = pair(a, b)
        require(a in docs and b in docs and a != b and p not in got, "端点或去重有误")
        q1, q2 = row["evidence"]
        require(unique(docs[a], q1) and unique(docs[b], q2), "引文无法在各自原文唯一定位")
        degrees.update((a, b))
        got[p] = row["kind"]
        if p == ("x5", "x6"):
            require((a, b) == ("x6", "x5"), "支持方向错误")
    require(max(degrees.values(), default=0) <= 3, "单篇关系上限超出")
    for p, truth in expected.items():
        require(got.get(p, "none") == truth, "标签不符 " + str(p))
    return set(got) - set(expected)


def compare(runs):
    # 有类型的无向材料对。漏掉的未标注关系不计作正确拒绝。
    sets = [{(pair(r["source"], r["target"]), r["kind"]) for r in run["relations"]} for run in runs]
    return [len(s) for s in sets], len(set.intersection(*sets)), len(set.union(*sets))


def check_claims(claims):
    require(len(claims) == 6, "缺少合成单句用例")
    for claim in claims:
        require(claim["verdict"] == claim["expected"], "单句结论不符")
        if claim["verdict"] != "insufficient":
            require(claim["evidence"], "缺少单句证据")
        for e in claim["evidence"]:
            index = e["source"] - 1
            require(0 <= index < len(claim["materials"]), "单句来源越界")
            require(unique(claim["materials"][index], e["quote"]), "单句引文有误")


def self_test(audit):
    # 用故意改坏的副本检查评分器是否会报错。
    for label in ("误标支持", "误标矛盾", "破坏引文", "复制关系"):
        bad = copy.deepcopy(audit["runs"][0])
        rows = bad["relations"]
        if label == "误标支持":
            next(r for r in rows if pair(r["source"], r["target"]) == ("e6", "e7"))["kind"] = "supports"
        elif label == "误标矛盾":
            next(r for r in rows if pair(r["source"], r["target"]) == ("a1", "a2"))["kind"] = "contradicts"
        elif label == "破坏引文":
            rows[0]["evidence"][0] += "一段不属于原文的文字"
        else:
            rows.append(rows[0])
        try:
            check_run(audit, bad)
        except ValueError:
            continue
        raise ValueError("评分器漏检 " + label)


def main():
    data = json.loads(Path(__file__).with_name("cases.json").read_text(encoding="utf-8"))
    audit = data["audit"]
    required = {pair(a, b): k for a, b, k in audit["labels"]}
    require(len(required) == 8 and required[("a1", "a2")] == required[("e6", "e7")] == "related", "关键标注有误")
    require(list(required.values()).count("none") == 6, "禁连标注有误")
    for name in ("audit", "controls"):
        group = data[name]
        runs = group["runs"]
        require(len(runs) == 3 and len({tuple(r["order"]) for r in runs}) == 3, "三种排列不齐全")
        unjudged = set()
        for run in runs:
            unjudged.update(check_run(group, run))
        print(name, "每次通过的标注对", len(group["labels"]), "返回关系", [len(r["relations"]) for r in runs])
        print("待人工核对", sorted(unjudged))
    for field in ("previous", "runs", "alternative"):
        counts, common, total = compare(audit[field])
        print(field, counts, "三次共有 / 三次合并", common, "/", total)
    check_claims(data["claims"])
    self_test(audit)
    print("合成单句 6 题通过，评分器识别了 4 组人为注入的错误。")
    print("只验证随包数据及标注的一致性。引文位置正确，不能证明结论正确。")


if __name__ == "__main__":
    main()
