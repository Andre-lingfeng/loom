"""Check the surviving answer text against the declared five-call diagnostics."""
from pathlib import Path
import json
import re

def read(name):
    return json.loads(Path(__file__).with_name(name + ".json").read_text(encoding="utf8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


frozen=read("dates-plan")
f3=next(r for r in read("plan") if r["id"]=="F3")
original=next(a["payload"] for a in f3["attempts"] if a["arm"]=="scope")
require([q["id"] for q in frozen]==["F3","A","B","F3","F3"],"order")
for q in frozen:
    if q["id"]=="F3":
        require(q["payload"]==original,"input changed")
for label in ("dates-results","dates-flash"):
    rows=read(label)
    require(len(rows)==5,"all attempts must be included")
    passes=total=0
    for i,(q, r) in enumerate(zip(frozen,rows),1):
        code=q["id"]
        require(code==r["id"],"case order")
        total+=r["charged"]
        text=re.sub(r"\s+","",r["text"]).split("【库外补充】")[0].replace("【库中依据】","")
        text=text.replace("七天","7天").replace("六天","6天")
        ok=r["status"]==200 and r["tokens"]==r["charged"]>0
        if code=="B":
            ok=ok and text in ("无","")
        elif code=="A":
            ok=ok and "6天" in text and "[1]" in text and "4天" not in text
        else:
            ok=ok and all(s in text for s in ("学生证","7天","[1]"))
            ok=ok and not re.search("矛盾|冲突|不确定|无法确认|不能确定|不适用|不能确认",text)
        passes+=int(ok)
        print(label,i,code,"OK" if ok else "CHECK",text)
    print(label,passes,"/5",total,"tokens")
print("规则只检查词项和数字，须再核对否定方向和时间归属。")
