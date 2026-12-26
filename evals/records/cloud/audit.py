"""Offline audit of recorded public examples, without importing application code."""
from pathlib import Path
import json
import re

root=Path(__file__).resolve().parent


def require(status, *why):
    if not status:
        raise ValueError(why)


def unique(body, quote):
    return isinstance(quote,str) and body.find(quote)==body.rfind(quote)>=0 and len(quote)>=4


def run(label, expected):
    rows=json.loads((root/(label+".json")).read_bytes())
    by={r["tag"]:r for r in rows}
    require(len(rows)==len(by)==(7 if label=="first" else 6), "row count")
    total=sum(r["quota"] for r in rows)
    require(total==expected, "usage")
    for r in rows:
        tag=r["tag"]
        failed=tag=="ui-brief" and label=="revision"
        require(r["status"]==(502 if failed else 200),tag)
        require(r["ms"]>0 and r["quota"]>0,tag)
        if failed:
            require(list(r["data"])==["error"] and r["quota"]==2188, tag)
        else:
            require(r["quota"]==r["data"]["tokens"],tag)
    texts=by["ui-qa"]["payload"]["sources"]
    require(len(texts)==2, "corpus")
    require(by["ui-brief"]["payload"]["sources"]==texts, "brief")
    rel=by["ui-rel"]
    parts=rel["payload"]["sources"]
    require(len(parts)==2 and set(rel["payload"])=={"sources"},"relation fields")
    for a,b in zip(parts,texts):
        require(set(a)==set(b)=={"id","title","text"} and a["title"]==b["title"],"source")
        require(a["text"]==" ".join(b["text"].split()),"source drift")
    source={p["id"]:p["text"] for p in parts}
    edge,=rel["data"]["relations"]
    require(edge["kind"]=="related" and edge["scope"]["task"]=="different","relation")
    require({edge["source"],edge["target"]}==source.keys(),"endpoints")
    require(len(edge["evidence"])==2, "two quotes")
    for ident,quote in zip([edge["source"],edge["target"]],edge["evidence"]):
        require(unique(source[ident],quote),"relation evidence")
    for name in ["ui-qa","ui-brief"]:
        if by[name]["status"]!=200:
            continue
        answer=by[name]["data"]["text"]
        refs=re.findall(r"\[(\d+)\]",answer)
        require(set(refs)=={"1","2"},name,"out-of-range or missing")
        for field in (["库中依据","库外补充"] if name=="ui-qa" else ["主要发现","适用范围","待核对"]):
            require(answer.count("【"+field+"】")==1, name,"missing section")
    check=by["ui-check"]
    returned=check["data"]["check"]
    for part in check["payload"]["sources"]:
        require(any(part["text"]==t["text"] and part["title"]==t["title"] for t in texts),"claim inputs")
    require(returned["evidence"],"missing quotes")
    for e in returned["evidence"]:
        n=e["source"]
        require(1<=n<=len(check["payload"]["sources"]),"claim index")
        require(unique(check["payload"]["sources"][n-1]["text"],e["quote"]),"claim evidence")
    if label=="flash":
        require("2025" in check["payload"]["question"] and "2025" not in "".join(e["quote"] for e in returned["evidence"]), "qualifier")
        require(returned["verdict"]=="insufficient" and "2025" in returned["reason"],"qualifier downgrade")
    choose=by["verified-choose"]
    review=by["verified-review"]
    p=choose["payload"]
    q=review["payload"]
    require(set(p)=={"step","statement","titles"} and p["step"]=="choose","title phase")
    require(set(q)==set(p)|{"plan","clips"} and q["step"]=="review","review fields")
    require(q["titles"]==p["titles"]==[t["title"] for t in texts], "same titles")
    require(q["statement"]==p["statement"] and "20%" in q["statement"],"same statement")
    require(q["plan"]==choose["data"]["plan"] and q["plan"]["numbers"]==[2],"plan")
    require(q["clips"]==[{"source":2,"text":texts[1]["text"]}], "only second excerpt")
    verdict=review["data"]["check"]
    require(verdict["verdict"]=="opposed" and verdict["evidence"],"verdict")
    for e in verdict["evidence"]:
        require(e["source"]==2 and unique(texts[1]["text"],e["quote"]), "selected text")
        require("20%" in e["quote"] and "19%" in e["quote"],"both measures")
    if "tool-choose" in by:
        initial=by["tool-choose"]
        require(initial["payload"]==p and initial["data"]["plan"]["numbers"]==[1,2],"first selection")
    print(label,len(rows),"records",sum(r["status"]==200 for r in rows),"HTTP 200",total,"tokens",returned["verdict"])


for name,total in [("first",6777),("revision",7494),("flash",4665)]:
    run(name,total)
print("Recorded IDs, excerpts, usage, app verdicts and two-step fields checked. No semantic or provider authentication claim.")
