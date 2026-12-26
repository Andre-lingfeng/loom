"""Replay the paired source-selection experiment, without HTTP or an API key."""
import hashlib
import json
import re
from pathlib import Path
from collections import Counter

HERE = Path(__file__).resolve().parent
GOLD = {
    "F1": ["1680元"], "F2": ["1900元"], "F3": ["学生证", "7天"],
    "F4": ["签字"], "F5": ["42克"], "F6": ["30克"],
    "M1": ["1540元", "1680元"], "M2": ["7天", "3天", "学生证", "签字"],
    "M3": ["42克", "49克"], "M4": ["42克", "30克"],
    "M5": ["1680元", "1900元"], "M6": ["42克", "49克", "30克"],
}
def canonical(text):
    return re.sub(r"\s+|(?<=\d),(?=\d)", "", text).replace("七天","7天").replace("三天","3天")
def read(name):
    return json.loads((HERE/name).read_text(encoding="utf8"))
def score(id_, expected, attempt, result):
    chosen = attempt["selected"]
    if not chosen:
        return not expected, "未选材，停止生成"
    if result["status"] != 200:
        return False, "上游或应用未返回有效答案"
    grounded = result["text"].split("【库外补充】")[0].replace("【库中依据】", "").strip()
    if not expected:
        return grounded in ("", "无"), "库中依据留空" if grounded in ("", "无") else "给出文本"
    numbers = [int(x) for x in re.findall(r"\[(\d+)\]",grounded)]
    if any(n<1 or n>len(chosen) for n in numbers):
        return False, "未知编号"
    cited = {chosen[n-1] for n in numbers}
    if cited != set(expected):
        return False, "所引资料不符"
    if not all(s in canonical(grounded) for s in GOLD[id_]):
        return False, "缺少关键项"
    return True, "命中关键项与出处"

def main():
    assert __debug__, "不能在 -O 模式下执行"
    data = read("../retrieval-16.json")
    plan, receipts = read("plan.json"), read("observations.json")
    assert len(plan)==len(data["rows"])==16
    assert len(receipts)==len({r["key"] for r in receipts})
    records = {r["key"]: r for r in receipts}
    seen=set()
    counts = {k: Counter() for k in ("old","scope")}
    for (id_, question, expected),paired in zip(data["rows"],plan):
        assert paired["id"]==id_
        statuses={}
        for attempt in paired["attempts"]:
            arm, payload=attempt["arm"],attempt["payload"]
            assert arm in counts and arm not in statuses
            result = None
            if payload:
                assert payload["question"]==question and payload["task"]=="answer"
                assert len(attempt["selected"]) == len(payload["sources"]) <= 3
                for key,doc in zip(attempt["selected"],payload["sources"]):
                    assert any(key==k and doc["title"]==t and doc["text"]==s for k,t,s in data["docs"])
                h=hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
                result=records[h];seen.add(h)
                counts[arm]["nonempty"]+=1
                if result["tokens"] is not None: counts[arm]["nominal_tokens"]+=result["tokens"]
            ok,note=score(id_,expected,attempt,result)
            counts[arm]["total"]+=int(ok)
            counts[arm]["answerable" if expected else "empty"]+=int(ok)
            statuses[arm]=("通过 " if ok else "未过 ")+note
        print(id_,statuses["old"],"|",statuses["scope"])
    assert seen == set(records)
    print("分组统计（重复请求各计一次，未选材不计调用）",counts)
    print("去重后真实请求数与用量",len(records),sum((r["tokens"] or 0) for r in records.values()))
    print("以上只度量预设关键项和引用编号，完整语义与各数值归属需要另行核读。")
if __name__=="__main__":
    main()
