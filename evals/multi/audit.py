"""Score raw source IDs and UTF-16 offsets using only the Python standard library."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
ARCHIVE = HERE / "records"
DIGEST = "daaa9177d4875b4bcbaaabc47e104d572ea7adaa9135e53d7eb8a06ec9275aec"
BUILDS = ("baseline", "A", "B", "C")
SERIES = {
    "development": ("dev", 3, "development", None),
    "first": ("test", 4, "sealed", "PRELOCK"),
    "second": ("field", 6, "field", "FIELDLOCK"),
    "final": ("trial", 5, "trial", "TRIALLOCK"),
}


def load(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest(file, base):
    listed = []
    for row in file.read_text(encoding="utf8").splitlines():
        digest, name = row.split("  ", 1)
        p = base / name
        assert not p.is_symlink() and p.resolve().is_relative_to(base.resolve()), name
        assert sha(p) == digest, name
        listed.append(name)
    assert len(set(listed)) == len(listed)
    return set(listed)


def labels(pack):
    docs = {d["id"]: d["text"] for d in pack["docs"]}
    assert len(docs) == len(pack["docs"])
    assert len({q["id"] for q in pack["items"]}) == len(pack["items"])
    for q in pack["items"]:
        parts = [*q["must"], *q["may"], *q["forbid"]]
        assert sorted(parts) == sorted(docs), q["id"]
        assert q["kind"] == ("abstain", "single", "multi", "multi")[len(q["must"])]
        assert q["kind"] != "abstain" or not q["may"]
        for k, excerpt in q["must"].items():
            assert excerpt and excerpt in docs[k] and units(excerpt) <= 120
    return docs


def units(text):
    return len(text.encode("utf-16-le")) // 2


def readers(file, pack, boundaries):
    # Boundaries were captured from the individual sentences before joining
    # them. They are in Unicode characters, unlike browser quote positions.
    ids = {q["id"] for q in pack["items"]}
    assert sha(file) == load(file.with_suffix(".meta"))["sha256"]
    votes = [load(file.with_suffix(".read" + str(i))) for i in range(2)]
    assert all(set(v) == ids for v in votes)
    lookup = {}
    for d in pack["docs"]:
        start = 0
        for n, length in enumerate(boundaries[d["id"]], 1):
            end = start + length
            lookup[d["id"] + "." + str(n)] = (d["id"], d["text"][start:end])
            start = end
        assert start == len(d["text"])
    agreed = set()
    for q in pack["items"]:
        expected = set(q["must"].items())
        assert not expected.difference(lookup.values())
        ballots = [{lookup[k] for k in v[q["id"]]["refs"]} for v in votes]
        if all(b == expected for b in ballots):
            agreed.add(q["id"])
    assert agreed == set(load(file.with_suffix(".strict"))), file
    return agreed


def datasets():
    checksum = DATA / "SHA256SUMS"
    assert sha(checksum) == DIGEST
    manifest(checksum, DATA)
    packs = {k: load(HERE.parent / path) for k, path in [
        ("release", "release-test/corpus.json"), ("campus", "holdout/campus-24.json"),
        ("unseen", "unseen/unseen.json")]}
    assert [len(p["items"]) for p in packs.values()] == [36, 24, 28]
    groups = {name: name for name in packs}
    votes = {}
    boundaries = load(DATA / "boundaries.json")
    protocol = (HERE / "PROTOCOL.md").read_text(encoding="utf8")
    assert sha(HERE.parent / "release-test/corpus.json") in protocol
    for group, (prefix, count, directory, lock) in SERIES.items():
        if lock:
            assert sha(DATA / lock) in protocol
            assert len(manifest(DATA / lock, DATA / directory)) == count * 5
        for i in range(1, count + 1):
            name = prefix + str(i)
            file = DATA / directory / (name + ".json")
            pack = packs[name] = load(file)
            assert Counter(q["kind"] for q in pack["items"]) == dict(multi=8, single=4, abstain=4)
            assert len(pack["docs"]) == 12
            groups[name] = group
            votes[name] = readers(file, pack, boundaries[name])
    assert set(votes) == set(boundaries)
    for name, meta in [("restatements", "paraphrases"), ("variants", "variants")]:
        file = DATA / (name + ".json")
        assert sha(file) == load(DATA / (meta + ".meta"))["sha256"]
        assert sha(file) in protocol
        phrasing = load(file)
        cases = [q for q in packs["release"]["items"] if q["kind"] == "multi"]
        assert set(phrasing) == {q["id"] for q in cases}
        variants = []
        for q in cases:
            assert len(phrasing[q["id"]]) == 2
            for i, text in enumerate(phrasing[q["id"]], 1):
                variants.append({**q, "id": q["id"] + "-" + str(i), "question": text})
        packs[name] = {"docs": packs["release"]["docs"], "items": variants}
        groups[name] = name
    assert sum(len(p["items"]) for p in packs.values()) == 424
    return packs, groups, votes


def quotes(docs, spans):
    assert type(spans) is list and len(spans) <= 3
    output = {}
    for key, start, end in spans:
        assert key in docs and key not in output
        assert type(start) is int and type(end) is int and 0 <= start < end
        assert end - start <= 120 and end <= units(docs[key])
        part = docs[key].encode("utf-16-le")[2 * start:2 * end].decode("utf-16-le")
        assert part.strip() and part in docs[key]
        output[key] = part
    return output


def measure(q, spans, docs):
    passages = quotes(docs, spans)
    must = q["must"]
    extra = set(passages) - set(must) - set(q["may"])
    missing = set(must) - set(passages)
    valid = not missing and not extra
    matched = sum(t in passages.get(k, "") for k, t in must.items())
    return dict(n=1, passed=int(valid), full=int(valid and matched == len(must)),
                correct=matched, required=len(must), shown=len(passages),
                missed=int(bool(missing)), forbidden=int(bool(extra)))


def score(run, packs, groups, votes):
    assert run["schema"] == 1 and set(run["sets"]) == set(packs)
    by_group = defaultdict(lambda: defaultdict(Counter))
    outcomes = {}
    mixed = {d["id"] if not i else f"guest{i}."+d["id"]: d["text"]
             for i, name in enumerate(("release", "unseen", "campus", "dev1", "dev2", "dev3"))
             for d in packs[name]["docs"]}
    assert len(mixed) == 84
    for name, pack in packs.items():
        docs = labels(pack)
        rows = run["sets"][name]
        assert set(rows) == {q["id"] for q in pack["items"]}
        for q in pack["items"]:
            rid, kind = q["id"], q["kind"]
            row = rows[rid]
            m = measure(q, row["spans"], docs)
            assert row["pass"] is bool(m["passed"]), (name, rid)
            for order in ("reverse", "renamed"):
                alt = measure(q, row[order], docs)
                m[order + "Changed"] = int(row[order] != row["spans"])
                m[order + "Pass"] = alt["passed"]
            m["caution"] = int(row.get("caution", False))
            assert set(row.get("removed", {})) == (set(q["must"]) if kind == "multi" else set())
            for removed, spans in row.get("removed", {}).items():
                left = quotes({k: v for k, v in docs.items() if k != removed}, spans)
                wrong = set(left) & set(q["forbid"])
                key = "badFill" if wrong else ("partial" if left else "empty")
                m[key] = m.get(key, 0) + 1
            tags = {groups[name]}
            if name in votes:
                tags.add("set." + name)
                if rid in votes[name]:
                    tags.add(groups[name] + ".agreed")
            for tag in tags:
                for label in ("all", kind):
                    by_group[tag][label].update(m)
                outcomes[tag, name, rid, kind] = m["passed"]
            if name == "release":
                assert set(row["stress"]) == {"mixed", "commonTitle", "punct", "spaces", "ascii"}
                for tag, spans in row["stress"].items():
                    probe = measure(q, spans, mixed if tag == "mixed" else docs)
                    for label in ("all", kind):
                        by_group["stress." + tag][label].update(probe)
    return by_group, outcomes


def changes(before, after):
    assert before.keys() == after.keys()
    delta = defaultdict(lambda: defaultdict(Counter))
    for key, val in before.items():
        tag, _, _, kind = key
        state = ("bothMiss", "gain", "loss", "bothPass")[val * 2 + after[key]]
        for label in ("all", kind):
            delta[tag][label][state] += 1
    return delta


def main():
    if not __debug__:
        raise SystemExit("Use Python without -O")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    packs, groups, votes = datasets()
    report, cases = {}, {}
    for name in BUILDS:
        report[name], cases[name] = score(load(ARCHIVE / (name + ".json")), packs, groups, votes)
    report["paired"] = {name: changes(cases["baseline"], cases[name]) for name in BUILDS[1:]}
    if args.check:
        assert report == load(ARCHIVE / "summary.json"), "Archive differs from recomputation"
    if args.json:
        print(json.dumps(report, sort_keys=True, ensure_ascii=False))
        return
    for tag in ["release", "campus", "unseen", "development", "first", "second", "restatements", "final",
                "final.agreed", "variants", "stress.commonTitle", "stress.mixed", "stress.spaces"]:
        print(tag, "(questions, multi, multi with all required quotes)")
        for build in BUILDS:
            r = report[build][tag]
            m, allq = r["multi"], r["all"]
            print(" ", build, f"{allq['passed']}/{allq['n']}", f"{m['passed']}/{m['n']}", f"{m['full']}/{m['n']}")
    print("PASS  4 implementations x 424 questions, all offsets, paired changes, order, ID and removal tests")


if __name__ == "__main__":
    main()
