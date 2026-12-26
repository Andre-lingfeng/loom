"""Offline independent check of this run. Never makes a model request."""
from collections import Counter
from pathlib import Path
from json import loads

root=Path(__file__).resolve().parent
def require(value, message):
    if not value:
        raise ValueError(message)
def load(filename):
    return loads((root/filename).read_text(encoding="utf-8"))
def pair(edge):
    return tuple(sorted([edge["source"],edge["target"]]))
forbidden={("e1","e3"),("e1","e5"),("e3","e4"),("e3","e5"),("e3","e6"),("e3","e7")}
total=0
for group in ["audit","controls"]:
    hashes=set()
    for arm in ["main","desk"]:
        logs=load(arm+"-"+group+".json")
        hashes.add(logs["sourceHash"])
        runs=logs["runs"]
        require(len(runs)==4 and {r["round"] for r in runs}=={1,2,3,4},"rounds")
        require(len({r["bodySha"] for r in runs})==1,"request drift")
        stats=Counter()
        for run in runs:
            require(run['tokens']==run['usage']['total_tokens'] and run['model']=='deepseek-flash',"usage")
            total+=run["tokens"]
            edges={pair(e):e for e in run["relations"]}
            require(len(edges)==len(run["relations"]),"duplicate")
            stats["returned"]+=len(edges)
            if group=="audit":
                require(edges[("a1","a2")]["kind"]==("contradicts" if arm=="main" else "related"),"A")
                require(edges[("e6","e7")]["kind"]=="related","E")
                require(not forbidden.intersection(edges),"forbidden")
                stats["unjudged"]+=len(edges)-2
                stats["old_E_count"]+=sum(a.startswith("e") and b.startswith("e") for a,b in edges)
            else:
                c=edges[("x1","x2")]
                require(c["kind"]=="contradicts" and edges[("x3","x4")]["kind"]=="duplicates"
                        and edges[("x5","x6")]["kind"]=="supports" and ("x7","x8") not in edges,"controls")
                if arm=="desk":
                    require(all("不合格" in q for q in c["evidence"]),"check quotes")
                    if "合格" in c["reason"] and "不合格" not in c["reason"]:
                        print("Check explanation",arm,run["round"],c["reason"],c["evidence"])
        print(group,arm,dict(stats))
    require(len(hashes)==1,"different inputs")
demo=load("demo.json")
require(demo["result"]["pairs"][0]["kind"]=="related","example")
print("Total usage",total+demo["usage"]["total_tokens"])
