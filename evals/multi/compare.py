"""Inspect a pair of archived outputs and their literal source passages, without a model."""
import argparse

import audit


def show(dataset, name, case, row, docs):
    spans = row["spans"]
    metrics = audit.measure(case, spans, docs)
    assert row["pass"] is bool(metrics["passed"])
    passages = audit.quotes(docs, spans)
    print(name, "选材通过" if metrics["passed"] else "选材未通过",
          "指定原句", f'{metrics["correct"]}/{metrics["required"]}')
    for source, start, end in spans:
        text = next(d["title"] for d in dataset["docs"] if d["id"] == source)
        role = ("必需" if source in case["must"] else
                "可选" if source in case["may"] else "禁选")
        print(f"  {role} {source} [{start},{end}) {text}")
        print("    " + passages[source])
    if not passages:
        print("  空选")
    for source, quote in case["must"].items():
        if source not in passages:
            print("  漏选", source)
        elif quote not in passages[source]:
            print("  已选但缺完整原句", source)
    for source, left in row.get("removed", {}).items():
        remaining = audit.quotes({k: v for k, v in docs.items() if k != source}, left)
        flags = ["!" + k if k in case["forbid"] else k for k in remaining]
        print("  撤除", source, "→", " ".join(flags) or "空选")


def main():
    if not __debug__:
        raise SystemExit("Use Python without -O")
    packs, _, votes = audit.datasets()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", choices=packs)
    parser.add_argument("question", nargs="?", help="例如 Q06。省略时列出本组全部题目。")
    parser.add_argument("--candidate", choices=audit.BUILDS[1:], default="C")
    args = parser.parse_args()
    pack = packs[args.dataset]
    docs = audit.labels(pack)
    runs = {name: audit.load(audit.ARCHIVE / (name + ".json"))["sets"][args.dataset]
            for name in ("baseline", args.candidate)}
    for question in pack["items"]:
        key = question["id"]
        if not args.question:
            states = ["通过" if row[key]["pass"] else "未过" for row in runs.values()]
            print(key, question["kind"], " → ".join(states), question["question"])
        elif args.question.upper() == key:
            print(args.dataset, key, question["question"])
            print("原标签", question["kind"], "可选", ",".join(question["may"]) or "无")
            for source, quote in question["must"].items():
                print("  要求", source, quote)
            if args.dataset in votes:
                print("两次核读均与原标注一致" if key in votes[args.dataset] else "另有核读分歧")
            print("以下位置按 UTF-16 计算，左闭右开。撤除实验中的 ! 标记原禁选项。")
            for name, rows in runs.items():
                show(pack, name, question, rows[key], docs)
            return
    if args.question:
        parser.error("该数据集中没有这个题号")


if __name__ == "__main__":
    main()
