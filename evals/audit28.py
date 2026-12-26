"""Recompute holdout scores from the recorded citation identifiers, without Node."""
import hashlib
import json
import sys
from collections import Counter
from itertools import combinations
from pathlib import Path


def require(condition, *info):
    if not condition:
        raise ValueError(info)


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


base = Path(__file__).resolve().parent / "unseen"
report = json.loads(sys.stdin.buffer.read())
manifest = base / "SHA256SUMS"
corpus = base / "unseen.json"
require(report["manifestSHA256"] == digest(manifest) ==
        "4ece5e17d9eeda6b7dbc99f767c9f7ededf68bc1ae6c435bad8b8c79d77ad63e", "manifest")
require(report["dataSHA256"] == digest(corpus), "data")
for line in manifest.read_text(encoding="utf-8").splitlines():
    expected, name = line.split("  ")
    require(Path(name).name == name and digest(base / name) == expected, name)
suite = json.loads(corpus.read_bytes())
docs = {doc["id"]: doc["text"] for doc in suite["docs"]}
items = {q["id"]: q for q in suite["items"]}
require(len(docs) == 16 and len(items) == 28, "dimensions")
for name, item in items.items():
    must, may, banned = set(item["must"]), set(item["may"]), set(item["forbid"])
    require((must | may) == docs.keys() - banned and not must & may, name)
    require(all(quote and quote in docs[key] for key, quote in item["must"].items()), name)


def inspect_order(rows, order, published):
    by_type, failures, diagnostics, passed = Counter(), Counter(), Counter(), set()
    for row in rows:
        key, result = row["id"], row[order]
        item = items[key]
        kind = item["kind"]
        require(row["kind"] == kind, key)
        if "error" in result:
            failures["errors"] += 1
            require(result["pass"] is False and "top3" not in result, key)
            continue
        top = result["top3"]
        require(isinstance(top, list) and len(top) <= 3 and set(top) <= docs.keys(), key)
        cited, needed, extra = set(top), set(item["must"]), set(item["may"])
        ok = needed <= cited <= needed | extra
        require(ok is result["pass"], key, order, top)
        require(set(result["missing"]) == needed - cited, key)
        require(set(result["forbidden"]) == cited - needed - extra, key)
        if ok:
            passed.add(key)
            by_type[kind] += 1
        if kind == "abstain":
            failures["falseCitationOnAbstain"] += bool(top)
        else:
            diagnostics["allRequired"] += needed <= cited
            diagnostics["anyForbidden"] += bool(cited - needed - extra)
            diagnostics["empty"] += not top
    require((len(passed), len(rows)) == (published["pass"], published["total"]), order)
    for category, size in (("single", 14), ("multi", 8), ("abstain", 6)):
        require(published["byKind"][category] == {"pass": by_type[category], "total": size}, category)
    for field in ("errors", "falseCitationOnAbstain"):
        require(published[field] == failures[field], field)
    require(published["answerable"]["total"] == 22, order)
    for field in ("allRequired", "anyForbidden", "empty"):
        require(published["answerable"][field] == diagnostics[field], field)
    return passed


answers = []
require(report["variants"], "no variants")
for i, run in enumerate(report["variants"]):
    data = run["rows"]
    require(i == run["index"] and [row["id"] for row in data] == list(items), "order")
    primary = inspect_order(data, "forward", run["primary"])
    reverse = inspect_order(data, "reverse", run["reversed"])
    pairs = [(r["forward"]["top3"], r["reverse"]["top3"]) for r in data
             if "top3" in r["forward"] and "top3" in r["reverse"]]
    require(run["stability"] == {
        "total": 28, "bothPass": len(primary & reverse),
        "sameSourceSet": sum(set(a) == set(b) for a, b in pairs),
        "sameRanking": sum(a == b for a, b in pairs),
    }, "stability")
    answers.append(primary)
    print(f"variant {i}  forward {len(primary)}/28  reverse {len(reverse)}/28"
          f"  errors {run['primary']['errors']} + {run['reversed']['errors']}")

indices = list(combinations(range(len(answers)), 2))
require(sorted((p["before"], p["after"]) for p in report["pairedForward"]) == indices, "pairs")
for change in report["pairedForward"]:
    before, after = answers[change["before"]], answers[change["after"]]
    require(change["delta"] == len(after) - len(before) and change["total"] == 28, "delta")
    for field, group in (("bothPass", before & after), ("bothFail", items.keys() - before - after),
                         ("improved", after - before), ("regressed", before - after)):
        require(change[field] == [q for q in items if q in group], field)
print("Recorded top-3 labels and aggregate counts agree.")
