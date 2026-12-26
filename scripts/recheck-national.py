"""Replay Loom's national release evidence. No HTTP, packages, browser or model keys."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
EVAL = ROOT / "evals"
COMMAND = [sys.executable, "-B", "-X", "utf8"]
REVISIONS = [
    "e63dc50e807892b2a80ebeb92490defec06f9ddb",
    "1a84c855ba96148c458db919a7af4e3618bdafbc",
    "b95ce8627915705aafa3c102d39537f33904ec08",
    "d67473d73b2fc596dc7a824290a648b29eedf15d",
    "a672a214e2524239636b60979567a7348e9ca10d",
]
PLAN_REVISION = "4dba0146cd393abb63f87e1b137bb272d876c68f"
MULTI = {
    "baseline": "fa751e73812a04832a5e8214d94a2697bd7a4fa7",
    "A": "897dc1745eb578eb56e766ea3c22de6bf8921a21",
    "B": "8ee6af1896ee53e604bbed1146b6154cd652d1f5",
    "C": "5612d4aa6a8e24eb9dd1820561f77cec02d95073",
}
SUITES = [
    ("campus-24", ["evals/holdout/run.mjs"], ["evals/holdout/audit.py"],
     [("initial", 3), ("retest", 4), ("final", 5)]),
    ("unseen-28", ["evals/unseen-28.mjs"], ["evals/audit28.py"],
     [("initial", 4), ("retest", 5)]),
    ("release-36", ["evals/unseen-28.mjs", "--release"], ["evals/audit28.py", "--release"],
     [("", 5)]),
]


def run(*cmd, data=None):
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("DEEPSEEK_", "VISION_", "EVAL_", "METRICS_", "OPENAI_"))}
    env["GIT_NO_LAZY_FETCH"] = "1"
    return subprocess.check_output(cmd, input=data, cwd=ROOT, env=env)


def archived_source(base, rev):
    # Extract only regular files below lib/ from the named local Git object.
    content = run("git", "archive", "--format=tar", rev, "lib")
    dest = base / rev
    with tarfile.open(fileobj=io.BytesIO(content), mode="r:") as archive:
        for item in archive:
            if item.isdir():
                continue
            name = PurePosixPath(item.name)
            assert item.isfile() and name.parts[0] == "lib" and ".." not in name.parts
            assert "\\" not in item.name and ":" not in item.name
            target = dest.joinpath(*name.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.extractfile(item).read())
    return dest


def compare_history(paths):
    if paths:
        plan = run("node", "evals/rag-record/plan.mjs", paths[0], paths[-1])
        assert json.loads(plan) == json.loads((EVAL / "rag-record/plan.json").read_bytes())
        print("PASS  paired generation request plan reconstructed")
    for suite, runner, audit, records in SUITES:
        last = None
        for suffix, size in records:
            filename = suite + ("-" + suffix if suffix else "") + ".json"
            expected = (EVAL / "records" / filename).read_bytes()
            run(*COMMAND, *audit, data=expected)
            last = json.loads(expected)
            assert len(last["variants"]) == size
            if paths:
                actual = run("node", *runner, *paths[:size])
                run(*COMMAND, *audit, data=actual)
                observed = json.loads(actual)
                assert observed == {**last, "node": observed["node"]}, filename
                print("PASS  history", filename, "including paired changes and both orders")
        raw = run("node", *runner, ".")
        run(*COMMAND, *audit, data=raw)
        current = json.loads(raw)
        expected = json.loads((EVAL / "records" / (suite + "-multi.json")).read_bytes())
        assert current == {**expected, "node": current["node"]}, suite
        score = current["variants"][0]["primary"]
        print("PASS ", suite, f'{score["pass"]}/{score["total"]} strict',
              "all current rankings match the record in both orders")


def compare_multi(folder=None):
    records = EVAL / "multi" / "records"
    summary = run(*COMMAND, "evals/multi/audit.py", "--check")
    print(summary.decode("utf8").splitlines()[-1])

    def replay(name, source, label):
        expected = json.loads((records / (name + ".json")).read_bytes())
        actual = json.loads(run("node", "evals/multi/run.mjs", source))
        assert actual == expected, label + ": retrieval output or implementation changed"
        print("PASS ", label, "424 paired rankings, excerpts and perturbations")

    replay("C", ".", "working tree")
    if folder:
        for name, rev in MULTI.items():
            replay(name, archived_source(folder, rev), "Git " + name + " " + rev[:12])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full-history", action="store_true",
                        help="also reconstruct every prior ranking and request plan from Git")
    full = parser.parse_args().full_history
    if not __debug__ or os.getenv("PYTHONOPTIMIZE"):
        raise SystemExit("Run with Python assertions enabled, without -O or PYTHONOPTIMIZE")
    print("Runtime", run("node", "-v").decode().strip(), "Python", sys.version.split()[0])
    for directory, manifest in [("rag-record", "FROZEN.sha256"), ("holdout", "SHA256SUMS"),
                                ("unseen", "SHA256SUMS"), ("release-test", "SHA256SUMS")]:
        base = EVAL / directory
        for row in (base / manifest).read_text(encoding="utf8").splitlines():
            sha, name = row.split("  ")
            assert (base / name).resolve().parent == base
            assert hashlib.sha256((base / name).read_bytes()).hexdigest() == sha, name
    print("PASS  4 frozen manifests")
    run("node", "--test", "evals/relations.test.mjs", "evals/holdout/score.test.mjs")
    for script in ("relations-check", "records/paired/verify", "records/prior/replay",
                   "records/cloud/audit", "records/vision/audit", "rag-record/audit",
                   "rag-record/check_dates", "rag-record/readers/review"):
        out = run(*COMMAND, "evals/" + script + ".py").decode("utf8")
        print("PASS ", script)
        for row in out.splitlines():
            if row.startswith("total ") or " mechanical " in row:
                print("     ", row)
    for mode in ([], ["--study"]):
        run("node", "evals/retrieval-16.mjs", ".", "--check", *mode)
    known = json.loads(run("node", "evals/retrieval-audit.mjs", ".", "answer"))
    assert known["summary"]["clean"] == 46 and known["summary"]["negativeEmpty"] == [10, 10]
    assert known["passages"]["matched"] == 66
    print("PASS  16 known queries in both interfaces and 66/66 historical paragraph pairs")
    if full:
        with TemporaryDirectory() as folder:
            compare_history([archived_source(Path(folder), rev) for rev in REVISIONS + [PLAN_REVISION]])
            compare_multi(Path(folder))
    else:
        # GitHub source ZIPs contain no .git. Recheck archives and the current code only.
        compare_history([])
        compare_multi()
    for line in run("node", "evals/excerpt-audit.mjs").splitlines():
        rec = json.loads(line)
        print("INFO ", rec["file"], "required-source pairs", rec["total"],
              "source shown", rec["shown"], "full annotated quote shown", rec["complete"])
    print("Done. Replays test recorded behavior, not provider identity or factual truth.")


if __name__ == "__main__":
    main()
