import concurrent.futures
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "ops"))
import review_budget as budget


class BudgetTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = pathlib.Path(directory.name) / "usage.sqlite"
        self.now = 1800000000

    def run_job(self, kind, check=lambda: True):
        return budget.reserve(kind, self.path, check, lambda: self.now)

    def test_simultaneous_workers_and_failed_attempts(self):
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            jobs = list(pool.map(self.run_job, ["preprint"] * 20))
        self.assertEqual(sum(r["allowed"] for r in jobs), 6)
        self.assertEqual(self.run_job("status")["used"]["all"], [12, 12])
        self.assertFalse(self.run_job("moderation")["allowed"])
        self.now += budget.day - 1
        self.assertFalse(self.run_job("editorial")["allowed"])
        self.now += 1
        self.assertTrue(self.run_job("editorial")["allowed"])

    def test_rolling_month(self):
        start = self.now
        for _ in range(10):
            for _ in range(6):
                self.assertTrue(self.run_job("preprint")["allowed"])
            self.now += budget.day
        self.assertFalse(self.run_job("preprint")["allowed"])
        self.now = start + 30 * budget.day
        self.assertTrue(self.run_job("preprint")["allowed"])
        self.assertEqual(self.run_job("status")["used"]["all"], [2, 110])

    def test_background_jobs_leave_room(self):
        for kind in ("editorial", "moderation"):
            self.assertTrue(self.run_job(kind)["allowed"])
            self.assertTrue(self.run_job(kind)["allowed"])
            self.assertFalse(self.run_job(kind)["allowed"])
        self.assertTrue(self.run_job("preprint")["allowed"])
        self.assertFalse(self.run_job("preprint")["allowed"])

    def test_missing_allowance_and_cooldown(self):
        self.assertFalse(self.run_job("preprint", lambda: 1 / 0)["allowed"])
        self.assertFalse(self.run_job("editorial")["allowed"])
        self.assertEqual(self.run_job("status")["used"]["all"], [0, 0])
        self.now += 600
        self.assertTrue(self.run_job("preprint")["allowed"])

    def test_plan_guard(self):
        window = {"usedPercent": 74, "resetsAt": self.now + 300}
        rate = {"limitId": "codex", "primary": window, "spendControlReached": False}
        result = {"ordinaryUsageAllowed": True, "rateLimits": rate}
        self.assertTrue(budget.included(result, self.now))
        self.assertFalse(budget.included(dict(result, ordinaryUsageAllowed=False), self.now))
        for change in ({"primary": None}, {"primary": dict(window, usedPercent=75)},
                       {"secondary": dict(window, usedPercent=99)}, {"spendControlReached": True},
                       {"primary": dict(window, resetsAt=self.now)}, {"rateLimitReachedType": "limit"}):
            self.assertFalse(budget.included(dict(result, rateLimits={**rate, **change}), self.now))


if __name__ == "__main__":
    unittest.main()
