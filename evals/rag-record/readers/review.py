"""Rebuild blinded reading packets and recheck ratings against method assignments."""
import argparse
import hashlib
import json
from pathlib import Path
import random
import sys
from collections import Counter

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parent))
from audit import score

flags=("answerable","core","unsupported","extraneous")
panel={"first":{"north":12050,"west":67891},"repeat":{"east":7124,"south":234955}}


def require(value, *why):
    if not value:
        raise ValueError(why)


def read(path):
    return json.loads((root/path).read_bytes())


def material(round_id):
    docs=read("../../retrieval-16.json")
    requests=read("../plan.json")
    receipts=read("../"+("observations" if round_id=="first" else "repeat")+".json")
    results={r['key']:r for r in receipts}
    require(len(results)==len(receipts)==25,"receipts")
    require(len(docs["rows"])==len(requests)==16,"paired questions")
    raw={}
    rule=Counter()
    used=set()
    for (idx,q,gold),row in zip(docs["rows"],requests):
        require(row["id"]==idx and {a["arm"] for a in row["attempts"]}=={"scope","old"},"order")
        for att in row["attempts"]:
            p=att["payload"]
            result=None
            if p:
                h=hashlib.sha256(json.dumps(p,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
                used.add(h)
                result=results[h]
            outcome=score(idx,gold,att,result)[0]
            rule[att["arm"]]+=int(outcome)
            raw[(idx,att["arm"])]={
              "question":q,"response":result["text"] if result else None,
              "references":{str(i+1):d for i,d in enumerate(att["selected"])}}
    require(set(results)==used and len(raw)==32,"rows")
    print(round_id,"mechanical",dict(rule),"tokens",sum((r["tokens"] or 0) for r in receipts),
          "HTTP OK",sum(r["status"]==200 for r in receipts))
    return docs,raw


def blinded(docs,raw,seed):
    order=list(raw)
    random.Random(seed).shuffle(order)
    packet={"docs":docs["docs"],"cases":[dict(n=i+1,**raw[k]) for i,k in enumerate(order)]}
    return order,packet


def tally(docs, raw, reader, seed):
    order,_=blinded(docs,raw,seed)
    ratings=read(reader+"-rating.json")
    require(len(ratings)==len(order) and {r["n"] for r in ratings}==set(range(1,33)),"incomplete")
    by_case={order[r["n"]-1]:r for r in ratings}
    for k,r in by_case.items():
        require(all(type(r[field]) is bool for field in flags) and r["note"],"rating",k)
        if raw[k]["response"] is None:
            require(not r["unsupported"],"empty response",k)
    for arm in ("old","scope"):
        subset=[r for (idx,method),r in by_case.items() if method==arm]
        print(reader,arm,{f:sum(r[f] for r in subset) for f in flags},
              "complete and no unsupported additions",sum(r["core"] and not r["unsupported"] for r in subset))
        for (idx,method),r in sorted(by_case.items()):
            if method==arm and (not r['core'] or r["unsupported"]):
                print(" ",idx,r["note"])
    return by_case


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export",type=Path,help="create independent packets in a new directory")
    parser.add_argument("--round",choices=list(panel))
    args=parser.parse_args()
    if args.export: args.export.mkdir(exist_ok=False)
    for rnd,readers in panel.items():
        if args.round and args.round!=rnd: continue
        docs,raw=material(rnd)
        if args.export:
            for j,seed in enumerate(readers.values()):
                # Separate fresh reading orders from the archived AI records.
                order,data=blinded(docs,raw,seed+100000)
                out=args.export/(rnd+"-"+str(j+1))
                for tail,obj in [("-blind.json",data),("-private-key.json",order)]:
                    Path(str(out)+tail).write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
            continue
        a,b=(tally(docs,raw,reader,seed) for reader,seed in readers.items())
        for key in flags:
            different=[k for k in a if a[k][key]!=b[k][key]]
            print(key,"agreement",len(a)-len(different),"/",len(a),"disagreements",different)


if __name__=="__main__":
    main()
