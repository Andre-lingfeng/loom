"""Negative controls for the independent scorer. No external dependencies."""

from hashlib import sha256
from pathlib import Path
import runpy
import unittest

scorer = runpy.run_path(str(Path(__file__).with_name("evidence-check.py")))
evaluate = scorer["evaluate"]
get_span = scorer["get_span"]


def ref(a=2, b=4, text="春分"):
    return dict(id="x", start=a, end=b, digest=sha256(text.encode()).hexdigest())


class ScoringTest(unittest.TestCase):
    def setUp(self):
        self.case = dict(question="哪天？", answers=[{"x": [1]}])
        self.doc = dict(id="x", title="气候", text="🍃春分\r\n \n秋分")
        self.data = dict(documents=[self.doc], cases=[self.case])
        self.row = dict(
            selected=["x"], evidence=[ref(0, 4, "🍃春分")], classic=[ref(0, 4, "🍃春分")]
        )

    def score(self):
        return evaluate(self.data, lambda _: [self.row])

    def test_utf16_and_nonempty_line_numbers(self):
        self.assertEqual(self.score()["failedCases"], [])
        self.case["answers"] = [{"x": [2]}]
        self.assertEqual(self.score()["failedCases"], [1])
        self.row["evidence"] = self.row["classic"] = [ref(8, 10, "秋分")]
        self.assertEqual(self.score()["counts"]["completeLine"], 1)

    def test_invalid_offsets_and_tampering(self):
        for r in [ref(1), ref(-1), ref(2, 2), ref(2, 300), ref(text="秋分"), ref(2, False)]:
            with self.assertRaises(ValueError):
                get_span(r, {"x": self.doc["text"]})

    def test_repeated_strings_cannot_prove_classic_location(self):
        self.doc["text"] += "\n🍃春分"
        score = self.score()
        self.assertEqual(score["counts"]["targetOverlap"], 1)
        self.assertEqual(score["counts"]["classicOverlap"], 0)
        self.assertEqual(score["failedCases"], [1])

    def test_invalid_labels(self):
        for options in [
            [],
            [{}, {"x": [1]}],
            [{"x": [3]}],
            [{"x": [1]}, {"x": [2]}],
            [{"x": [0]}],
            [{"y": [1]}],
        ]:
            self.case["answers"] = options
            with self.assertRaises(ValueError):
                self.score()

    def test_manual_is_not_an_empty_result(self):
        self.case["answers"] = [{"x": []}]
        self.assertEqual(self.score()["failedCases"], [1])
        self.row["evidence"] = []
        self.assertEqual(self.score()["failedCases"], [])
        self.case["answers"] = [{}]
        self.assertEqual(self.score()["failedCases"], [1])

    def test_reject_unaccounted_output(self):
        with self.assertRaises(ValueError):
            evaluate(self.data, lambda _: [])
        self.row["evidence"] *= 2
        with self.assertRaises(ValueError):
            self.score()

    def test_partial_coverage_is_not_full_coverage(self):
        self.doc["text"] = "春日观鸟活动在湖畔举行，参加者需自备望远镜。"
        self.row["evidence"] = self.row["classic"] = [ref(0, 10, self.doc["text"][:10])]
        score = self.score()["counts"]
        self.assertEqual((score["targetOverlap"], score["completeLine"]), (1, 0))
        self.row["evidence"] = [ref(0, 9, self.doc["text"][:9])]
        self.assertEqual(self.score()["failedCases"], [1])


if __name__ == "__main__":
    unittest.main()
