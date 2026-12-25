from copy import deepcopy
import hashlib
from pathlib import Path
import tempfile
import time
import unittest

from mirror_rights import BY, PUBLISHERS, allowed_terms, block, confirm, database, digest, record, should_abort_retries, validate_article
from mirror_test import SOURCE

NOTICE = ("This is an open access article distributed under the terms of the Creative Commons Attribution License, "
          "which permits unrestricted use, distribution, and reproduction in any medium, provided the original author and source are credited.")
ARTICLE = (SOURCE.replace("<article>", '<article article-type="research-article" xml:lang="en">')
           .replace("10.0000", "10.1371").replace("Creative Commons Attribution License", NOTICE)
           .replace("Authors", "© 2022 Example").replace("<p>Text", "<p>Results</p><p>Text"))
KEY = "PMC12345.1"
PUBLISHER, HASH = PUBLISHERS["10.1371"]
LICENCE = {"content-version": "vor", "URL": BY, "delay-in-days": 0, "start": {"timestamp": 1}}
CROSSREF = {"DOI": "10.1371/example", "title": ["Title"], "publisher": PUBLISHER, "type": "journal-article", "license": [LICENCE]}


def validate(source):
    raw = source.encode()
    meta = dict(license_code="CC BY", is_pmc_openaccess=True, is_retracted=False, is_manuscript=False,
                is_historical_ocr=False, pmcid="PMC12345", version=1, doi="10.1371/example", pmid=123,
                citation="Journal", title="Title", xml_url="s3://pmc-oa-opendata/PMC12345.1/PMC12345.1.xml?md5="+hashlib.md5(raw).hexdigest())
    return validate_article(meta, raw, KEY)


class AutoRights(unittest.TestCase):
    def test_require_exact_template_and_no_exclusions(self):
        for changed in [ARTICLE.replace(NOTICE, NOTICE+" Except for the abstract."),
                        ARTICLE.replace("Text", "Used with permission"),
                        ARTICLE.replace("<table-wrap", "<attrib>Example</attrib><table-wrap"),
                        ARTICLE.replace("</article-meta>", "<abstract>© third party</abstract></article-meta>"),
                        ARTICLE.replace("</article-meta>", "<custom-meta-group><custom-meta><meta-name>pmc-license-ref</meta-name><meta-value>CC BY-NC</meta-value></custom-meta></custom-meta-group></article-meta>")]:
            with self.assertRaises(ValueError):
                validate(changed)
        paper, fingerprint = validate(ARTICLE.replace("Text", "“Quoted”"))
        self.assertNotIn("Quoted", str(paper))
        self.assertEqual(paper["tables"], [])
        self.assertEqual(fingerprint, HASH)

    def test_verify_crossref_vor(self):
        paper, fingerprint = validate(ARTICLE)
        for change in ({"publisher": "Other"}, {"DOI": "10.1371/other"}, {"title": ["Other"]}, {"license": []},
                       {"update-to": ["correction"]}, {"license": [{**LICENCE, "content-version": "tdm"}]},
                       {"license": [LICENCE, {**LICENCE, "URL": BY.replace("/by/", "/by-nd/")}]},
                       {"license": [{**LICENCE, "start": {"timestamp": 99999999999999}}]}):
            with self.assertRaises(ValueError):
                confirm(paper, {**CROSSREF, **change}, fingerprint, int(time.time()))
        self.assertEqual(confirm(paper, CROSSREF, fingerprint, int(time.time()))["evidence"]["publisher"], PUBLISHER)

    def test_change_withdrawal_block_and_retry(self):
        with tempfile.TemporaryDirectory() as folder:
            db = database(Path(folder)/"library.sqlite")
            now = int(time.time())
            paper = confirm(validate(ARTICLE)[0], CROSSREF, HASH, now)
            approved = ("approved", paper)
            self.assertEqual(record(db, KEY, approved, now), "approved")
            record(db, KEY, ("retry", None), now+200)
            self.assertEqual(db.execute("SELECT expires FROM papers").fetchone()[0], now+30*86400)
            altered = deepcopy(paper)
            altered["sourceSha256"] = digest(b"changed")
            self.assertEqual(record(db, KEY, ("approved", altered), now), "source changed")
            self.assertFalse(db.execute("SELECT 1 FROM papers").fetchall())
            record(db, KEY, approved, now)
            block(db, "PMC12345")
            self.assertEqual(record(db, KEY, approved, now), "blocked")
            self.assertFalse(db.execute("SELECT 1 FROM terms").fetchall())
            db.close()

    def test_bmc_allows_springer_nature_terms_and_retry_breaker(self):
        self.assertIn(PUBLISHERS["10.1038"][1], allowed_terms("10.1186"))
        self.assertIn(PUBLISHERS["10.1186"][1], allowed_terms("10.1186"))
        self.assertFalse(should_abort_retries(1, 10, 5000))
        self.assertTrue(should_abort_retries(12, 12, 5000))
        self.assertTrue(should_abort_retries(1, 250, 5000))
        self.assertTrue(should_abort_retries(1, 25, 120))


if __name__ == "__main__":
    unittest.main()
