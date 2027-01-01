from copy import deepcopy
import hashlib
from pathlib import Path
import tempfile
import time
import unittest

from mirror_feed import needs_epmc_supply
from mirror_rights import BY, PUBLISHERS, allowed_terms, block, confirm, database, digest, process_batch, record, requeue_reasons, should_abort_retries, validate_article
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
        self.assertIn(PUBLISHERS["10.1038"][1], allowed_terms("10.1007"))
        self.assertFalse(should_abort_retries(1, 10, 5000))
        self.assertTrue(should_abort_retries(12, 12, 5000))
        self.assertTrue(should_abort_retries(1, 250, 5000))
        self.assertTrue(should_abort_retries(1, 25, 120))

    def test_expanded_verified_publishers_and_guards(self):
        def check(doi, notice):
            src = ARTICLE.replace("10.1371/example", doi).replace(NOTICE, notice)
            raw = src.encode()
            meta = dict(license_code="CC BY", is_pmc_openaccess=True, is_retracted=False, is_manuscript=False,
                        is_historical_ocr=False, pmcid="PMC12345", version=1, doi=doi, pmid=123,
                        citation="Journal", title="Title",
                        xml_url="s3://pmc-oa-opendata/PMC12345.1/PMC12345.1.xml?md5="+hashlib.md5(raw).hexdigest())
            paper, fp = validate_article(meta, raw, KEY)
            pub, _ = PUBLISHERS[doi.split("/")[0]]
            cr = {"DOI": doi, "title": ["Title"], "publisher": pub, "type": "journal-article", "license": [LICENCE]}
            return confirm(paper, cr, fp, int(time.time()))

        mdpi = "Licensee MDPI, Basel, Switzerland. This article is an open access article distributed under the terms and conditions of the Creative Commons Attribution (CC BY) license (https://creativecommons.org/licenses/by/4.0/)."
        self.assertEqual(check("10.3390/jcm9113494", mdpi)["evidence"]["publisher"], "MDPI AG")

        oup = "This is an Open Access article distributed under the terms of the Creative Commons Attribution License (https://creativecommons.org/licenses/by/4.0/), which permits unrestricted reuse, distribution, and reproduction in any medium, provided the original work is properly cited."
        self.assertEqual(check("10.1093/bioinformatics/btad449", oup)["evidence"]["publisher"], "Oxford University Press (OUP)")

        self.assertNotIn("10.7554", PUBLISHERS)
        with self.assertRaises(ValueError):
            check("10.1093/bioinformatics/../btad449", oup)

    def test_rechecks_continue_when_storage_cap_blocks_fresh_ingestion(self):
        with tempfile.TemporaryDirectory() as folder:
            db_path = Path(folder)/"library.sqlite"
            db = database(db_path)
            now = int(time.time())
            paper = confirm(validate(ARTICLE)[0], CROSSREF, HASH, now)
            record(db, KEY, ("approved", paper), now - 20 * 86400)
            old_expires = db.execute("SELECT expires FROM papers WHERE version=?", (KEY,)).fetchone()[0]
            fresh_key = "PMC99999.1"
            with db:
                db.execute("INSERT INTO decisions VALUES(?,'queued',0,NULL,'')", (fresh_key,))
            seen = []

            def fake_eval(k):
                seen.append(k)
                return ("approved", paper)

            counts, capped = process_batch(db, db_path, [KEY], [fresh_key], evaluate_fn=fake_eval, storage_full_fn=lambda _: True)
            new_expires = db.execute("SELECT expires FROM papers WHERE version=?", (KEY,)).fetchone()[0]
            self.assertEqual(seen, [KEY])
            self.assertTrue(capped)
            self.assertEqual(counts["approved"], 1)
            self.assertGreater(new_expires, old_expires)
            self.assertEqual(db.execute("SELECT reason FROM decisions WHERE version=?", (fresh_key,)).fetchone()[0], "queued")
            db.close()

    def test_needs_epmc_supply_respects_queue_and_size_caps(self):
        with tempfile.TemporaryDirectory() as folder:
            db_path = Path(folder)/"library.sqlite"
            db = database(db_path)
            self.assertTrue(needs_epmc_supply(db_path, max_db_bytes=10_000_000, min_queued=2))
            with db:
                db.execute("INSERT INTO decisions VALUES('PMC10001.1','queued',0,NULL,'')")
                db.execute("INSERT INTO decisions VALUES('PMC10002.1','queued',0,NULL,'')")
            self.assertFalse(needs_epmc_supply(db_path, max_db_bytes=10_000_000, min_queued=2))
            self.assertFalse(needs_epmc_supply(db_path, max_db_bytes=1, min_queued=100))
            db.close()

    def test_requeue_reasons_skips_blocked_and_approved(self):
        with tempfile.TemporaryDirectory() as folder:
            db = database(Path(folder)/"library.sqlite")
            now = int(time.time())
            with db:
                db.execute("INSERT INTO decisions VALUES('PMC10001.1','publisher',9999999,NULL,'cc-by-text-1')")
                db.execute("INSERT INTO decisions VALUES('PMC10002.1','unknown terms',9999999,NULL,'cc-by-text-1')")
                db.execute("INSERT INTO decisions VALUES('PMC10003.1','approved',9999999,'abc','cc-by-text-1')")
                db.execute("INSERT INTO decisions VALUES('PMC10004.1','publisher',9999999,NULL,'cc-by-text-1')")
                db.execute("INSERT INTO blocked VALUES('PMC10004')")
            changed = requeue_reasons(db, ["publisher", "unknown terms"])
            self.assertEqual(changed, 2)
            rows = dict(db.execute("SELECT version, reason FROM decisions").fetchall())
            self.assertEqual(rows["PMC10001.1"], "queued")
            self.assertEqual(rows["PMC10002.1"], "queued")
            self.assertEqual(rows["PMC10003.1"], "approved")
            self.assertEqual(rows["PMC10004.1"], "publisher")
            db.close()


if __name__ == "__main__":
    unittest.main()
