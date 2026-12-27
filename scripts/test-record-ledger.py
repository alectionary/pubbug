import copy
import json
import tempfile
import unittest
from pathlib import Path

from record_ledger import index, refresh_metadata, summary, write_ledger

ROOT = Path(__file__).resolve().parents[1]
LEDGER = json.loads((ROOT / "data/ledger.json").read_text())
PAPER = index(LEDGER["cases"])["BSN-P-D61AEB14"]
PROOFS = ROOT / "public/proof"


class RecordLedgerTests(unittest.TestCase):
    def test_summary_is_rebuilt_from_records(self):
        self.assertEqual(LEDGER["summary"], summary(LEDGER["cases"]))
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "ledger.json"
            write_ledger(target, {"summary": {}, "cases": [PAPER]})
            self.assertEqual(
                json.loads(target.read_text())["summary"], summary([PAPER])
            )

    def test_duplicate_and_unknown_revisions_fail_closed(self):
        with self.assertRaises(ValueError):
            index([PAPER, PAPER])
        for field in ("caseId", "doi", "publishedAt", "claimRevisionHash", "type"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                refresh_metadata(PAPER, dict(PAPER, **{field: "changed"}), PROOFS)
        with self.assertRaises(ValueError):
            refresh_metadata(None, PAPER, PROOFS)

    def test_requires_existing_archive_hash(self):
        wrong = dict(PAPER, publication=dict(PAPER["publication"], sha256="0" * 64))
        with self.assertRaisesRegex(ValueError, "checksum"):
            refresh_metadata(wrong, PAPER, PROOFS)

    def test_preserves_publication_history_and_eligibility(self):
        incoming = copy.deepcopy(PAPER)
        incoming.update(publication={}, history=[], title="unreviewed", tiers={})
        incoming["triage"]["impactRank"] = 0
        updated = refresh_metadata(PAPER, incoming, PROOFS)
        self.assertEqual(updated, dict(PAPER, triage=incoming["triage"]))

    def test_retired_calculator_does_not_assert_effect_size_change(self):
        answers = json.loads((ROOT / "data/editorial-answers.json").read_text())
        answer = next(
            row
            for row in answers
            if row["caseId"] == PAPER["caseId"]
            and row["revision"] == PAPER["claimRevisionHash"]
        )
        self.assertEqual(PAPER["triage"]["impactNote"], answer["next"])
        self.assertEqual(
            PAPER["triage"]["impactOutcome"], "untestable-without-raw-data"
        )
        self.assertEqual(
            PAPER["proofStandard"]["impactTest"]["outcome"],
            PAPER["triage"]["impactOutcome"],
        )


if __name__ == "__main__":
    unittest.main()
