import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mirror_batch import run, scan


class BatchTest(unittest.TestCase):
    def test_denied_metadata_never_downloads_xml(self):
        with patch("mirror_batch.fetch", return_value=b'{"license_code":"CC BY-NC"}') as fetch:
            self.assertEqual(scan("PMC1000.1")["status"], "excluded")
            fetch.assert_called_once()
            self.assertTrue(fetch.call_args.args[0].endswith(".json"))

    def test_resume_rechecks_only_transient_failures(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            first = dict(version="PMC1000.1", status="needs_review")
            second = dict(version="PMC1001.1", status="retry")
            keys = [first["version"], first["version"], second["version"]]
            with patch("mirror_batch.scan", side_effect=[first, second]) as mock:
                run(keys, folder, 1)
                self.assertEqual(mock.call_count, 2)
            with patch("mirror_batch.scan", return_value={**second, "status": "excluded"}) as mock:
                run(keys, folder, 1)
                mock.assert_called_once_with(second["version"])
            with patch("mirror_batch.scan") as mock:
                run(keys, folder, 1)
                mock.assert_not_called()
            self.assertEqual(json.loads((folder/"summary.json").read_bytes())["reused"], 2)


if __name__ == "__main__":
    unittest.main()
