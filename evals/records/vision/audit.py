"""Check archived bytes and field agreement, without trusting response.checks."""
import hashlib
import json
from pathlib import Path
import re

root = Path(__file__).resolve().parent
record = json.loads((root / "response.json").read_bytes())
for name, key in (("input.png", "input_sha256"), ("sent.jpg", "jpeg_sha256")):
    assert hashlib.sha256((root / name).read_bytes()).hexdigest() == record[key]
assert record["status"] == 200 and record["quota"] == record["data"]["tokens"] == 682
rows = [re.sub(r"[\s#*：:]+", "", t) for t in record["data"]["text"].splitlines()]
expected = ["织识测试记录L17", "抽检日期2026-12-26", "样品总数100件", "不合格12件", "复检结论未通过"]
assert [row for row in rows if row.strip("-")] == expected
print("Vision archive: 2 file digests, 5 fields including both negations, 1 synthetic document")
