"""Arithmetic cross-check using only the Python standard library and the public CLI."""
from itertools import combinations, product
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import json

HERE = Path(__file__).resolve().parent
TYPES = ("related", "duplicates", "supports", "contradicts")
CARDS = "a1 a2 b1 b2 c1 c2 d1 d2 e1 e2 e3 e4 e5 e6 e7 f1 f2 f3 f4 f5".split()
# This transcription is intentionally independent of the JS label loader.
N = ["e1 e3", "e1 e5", "e3 e4", "e3 e5", "e3 e6", "e3 e7"]
SCHEMES = {
    "audit": (CARDS, {"a1 a2":"related", "e6 e7":"related"}, N),
    "bridge": (CARDS, {"a1 a2":"contradicts", "b1 b2":"contradicts",
                "c1 c2":"duplicates", "d1 d2":"supports", "e6 e7":"supports"}, N),
    "controls": ("x1 x2 x3 x4 x5 x6 x7 x8".split(), {"x1 x2":"contradicts",
                 "x3 x4":"duplicates", "x5 x6":"supports"}, ["x7 x8"])
}

def check(scheme, ids, positives, negatives):
    gold = set(positives.items())
    judged = set(positives) | set(negatives)
    inputs = [{"relations":[]}]
    for (a,b), kind, strength in product(combinations(ids,2), TYPES, (0.45,0.699,0.70,1.0)):
        inputs.append({"relations":[dict(source=b,target=a,kind=kind,strength=strength)]})
    with TemporaryDirectory() as tmp:
        path = Path(tmp)/"attempts.json"
        path.write_text(json.dumps(inputs),encoding="utf-8")
        output = subprocess.check_output(["node",str(HERE/"relations.mjs"),"--suite",scheme,
                                          "--replay",str(path)])
    attempts = json.loads(output)["summary"]["attempts"]
    if len(inputs)!=len(attempts):
        raise ValueError("attempt count")
    for case, item in zip(inputs,attempts):
        got = item["score"]
        edges = {(" ".join(sorted((r["target"],r["source"]))),r["kind"]) for r in case["relations"]}
        pred = {p for p in edges if p[0] in judged}
        for label in [None,*TYPES]:
            actual = got["typedMicro"] if label is None else got["perKind"][label]
            g = {x for x in gold if label is None or x[1]==label}
            p = {x for x in pred if label is None or x[1]==label}
            tp,fp,fn = len(g&p),len(p-g),len(g-p)
            want = dict(tp=tp,fp=fp,fn=fn,precision=tp/len(p) if p else None,
                        recall=tp/len(g) if g else None,f1=2*tp/(len(p)+len(g)) if p or g else None)
            if actual!=want:
                raise AssertionError((scheme,case,label,want,actual))
        if len(got["review"])!=len(edges-pred):
            raise AssertionError(("review",case))
        for field,limit in (("eForbiddenStrong",0.7),("eForbiddenAny",0.45)):
            covered = set(negatives)&set(N)
            hits = sum(k in covered and case["relations"][0]["strength"]>=limit for k,_ in pred)
            e = got[field]
            if (e["count"],e["denominator"],e["rate"])!=(hits,len(covered),hits/len(covered) if covered else None):
                raise AssertionError((field,case))
    print(scheme, len(inputs), "cases passed")
    return len(inputs)

if __name__=="__main__":
    print("total",sum(check(s,*values) for s,values in SCHEMES.items()))
