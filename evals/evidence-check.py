"""Verify source selection and original offsets independently of the JS ranker.

The Node runner never receives labels. CLI output contains counts and 1-based
failure indices only. A 0 exit status means this particular set passed.
"""

from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent


def check(condition, context):
    if not condition:
        raise ValueError(context)


def get_span(item, texts, *, unique=False):
    """Validate the UTF-16 offsets and digest, then return Python indices."""
    text = texts[item["id"]]
    raw = text.encode("utf-16-le")
    a, b = item["start"], item["end"]
    check(type(a) is int and type(b) is int and 0 <= a < b <= len(raw) // 2, "out of range")
    passage = raw[2 * a : 2 * b].decode("utf-16-le")
    check(
        passage.strip() and sha256(passage.encode()).hexdigest() == item["digest"],
        "source/offset mismatch",
    )
    # The classic UI only returns a string, so a repeated occurrence cannot
    # prove a position. Never score its first occurrence as a unique hit.
    if unique and text.find(passage) != text.rfind(passage):
        return None
    start = len(raw[: 2 * a].decode("utf-16-le"))
    return start, start + len(passage)


def labels(data):
    docs, cases = data["documents"], data["cases"]
    check(isinstance(docs, list) and docs and isinstance(cases, list) and cases, "empty set")
    texts = {doc["id"]: doc["text"] for doc in docs}
    check(len(docs) == len(texts), "duplicate source id")
    lines = {}
    for doc in docs:
        text = doc["text"]
        check(
            isinstance(doc["id"], str)
            and doc["id"].strip()
            and isinstance(doc["title"], str)
            and isinstance(text, str)
            and text.strip(),
            "invalid document",
        )
        lines[doc["id"]] = [m.span() for m in re.finditer(r"[^\r\n]+", text) if m[0].strip()]
    for i, case in enumerate(cases, 1):
        options = case["answers"]
        check(
            isinstance(case["question"], str)
            and case["question"].strip()
            and isinstance(options, list)
            and options
            and all(isinstance(o, dict) for o in options),
            f"invalid case {i}",
        )
        check(all(options) or options == [{}], f"ambiguous abstention in case {i}")
        check(len({frozenset(o) for o in options}) == len(options), f"duplicate set in case {i}")
        for answer in options:
            for key, targets in answer.items():
                check(
                    key in lines
                    and isinstance(targets, list)
                    and all(type(n) is int and 1 <= n <= len(lines[key]) for n in targets)
                    and len(targets) == len(set(targets)),
                    f"invalid line in case {i}",
                )
    return texts, lines


def overlap(text, lines, targets, span):
    if span is None:
        return False, False
    a, b = span
    hit = full = False
    for n in targets:
        left, right = lines[n - 1]
        width = len(text[left:right].strip())
        portion = text[max(left, a) : min(right, b)].strip()
        hit |= len(portion) >= min(10, width)
        full |= len(portion) == width
    return hit, full


def run(data):
    inputs = {
        "documents": [
            {k: d[k] for k in ("id", "title", "text", "format") if k in d}
            for d in data["documents"]
        ],
        "questions": [case["question"] for case in data["cases"]],
    }
    job = subprocess.run(
        ["node", str(HERE / "evidence-run.mjs")],
        input=json.dumps(inputs).encode(),
        capture_output=True,
        timeout=180,
    )
    check(job.returncode == 0, "runner failed")
    return json.loads(job.stdout)


def evaluate(data, runner=run):
    texts, lines = labels(data)
    cases = data["cases"]
    results = runner(data)
    check(isinstance(results, list) and len(results) == len(cases), "missing outputs")
    counts = dict.fromkeys(
        (
            "cases",
            "exactSources",
            "emptyRequired",
            "emptyCorrect",
            "anchors",
            "verifiedAnchors",
            "lineTargets",
            "targetOverlap",
            "completeLine",
            "classicOverlap",
            "manualRequired",
            "manualCorrect",
        ),
        0,
    )
    failures = []
    for i, (case, result) in enumerate(zip(cases, results), 1):
        counts["cases"] += 1
        options = case["answers"]
        ids = result["selected"]
        check(
            isinstance(ids, list)
            and all(k in texts for k in ids)
            and isinstance(result["classic"], list)
            and isinstance(result["evidence"], list),
            f"invalid result in case {i}",
        )
        classic = {c["id"]: get_span(c, texts, unique=True) for c in result["classic"]}
        cards = {r["id"]: get_span(r, texts) for r in result["evidence"]}
        counts["anchors"] += len(result["evidence"])
        counts["verifiedAnchors"] += len(cards)
        check(
            len(cards) == len(result["evidence"]) and set(cards) <= set(ids),
            f"unselected or duplicate anchor in case {i}",
        )
        matched = next((opt for opt in options if set(ids) == set(opt) == set(classic)), None)
        exact = (
            matched is not None
            and len(ids) == len(set(ids))
            and len(result["classic"]) == len(classic)
        )
        counts["exactSources"] += int(exact)
        if options == [{}]:
            counts["emptyRequired"] += 1
            counts["emptyCorrect"] += int(exact)
        passed = exact
        for key, targets in (matched if matched is not None else options[0]).items():
            if not targets:
                counts["manualRequired"] += 1
                manual_ok = key in ids and key not in cards
                counts["manualCorrect"] += int(manual_ok)
                passed = passed and manual_ok
                continue
            counts["lineTargets"] += 1
            hit, full = overlap(texts[key], lines[key], targets, cards.get(key))
            classic_hit, _ = overlap(texts[key], lines[key], targets, classic.get(key))
            counts["targetOverlap"] += int(hit)
            counts["completeLine"] += int(full)
            counts["classicOverlap"] += int(classic_hit)
            passed = passed and hit and classic_hit
        if not passed:
            failures.append(i)
    return {"counts": counts, "failedCases": failures}


if __name__ == "__main__":
    try:
        path = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "evidence-sample.json"
        report = evaluate(json.loads(path.read_text(encoding="utf-8")))
    except Exception as exc:
        print(
            "Input or verification error ("
            + type(exc).__name__
            + "). Check the schema and local Node version.",
            file=sys.stderr,
        )
        sys.exit(2)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(1 if report["failedCases"] else 0)
