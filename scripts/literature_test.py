import importlib.util
import json
import sqlite3
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("literature",Path(__file__).resolve().parents[1]/"store/literature.py")
lit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lit)
case = dict(caseId="C-1",doi="10.1000/a",claimRevisionHash="v1",location="Table 6 · Diabetes coefficient",question="Which coefficient applies?",summary="The coefficient is 0.39.")
target = dict(doi=case["doi"],pmid="123")
ref = '<xref ref-type="bibr" rid="r1">1</xref>'

def context(sentence):
    xml=f'<article><body><p>{sentence}</p></body><back><ref-list><ref id="r1"><pub-id pub-id-type="pmid">123</pub-id></ref></ref-list></back></article>'
    return lit.passages(xml.encode(),target)

class Discovery(unittest.TestCase):
    def test_directory_stays_readable_between_index_runs(self):
        for previous in ("delete", "wal"):
            with self.subTest(previous=previous), tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / "literature.db"
                db = sqlite3.connect(path)
                db.execute("PRAGMA journal_mode=" + previous)
                db.close()
                db = lit.open_db(path)
                db.execute("INSERT INTO papers(doi) VALUES('10.1000/a')")
                db.commit()
                db.close()
                reader = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
                try:
                    self.assertEqual(reader.execute("PRAGMA journal_mode").fetchone()[0], "delete",
                                     "The website cannot create WAL files after the literature writer exits")
                    self.assertEqual(reader.execute("SELECT doi FROM papers").fetchone()[0], "10.1000/a")
                finally:
                    reader.close()

    def test_open_db_configures_busy_timeout_and_delete_journal(self):
        with tempfile.TemporaryDirectory() as folder:
            db = lit.open_db(Path(folder) / "literature.db")
            try:
                self.assertEqual(db.execute("PRAGMA busy_timeout").fetchone()[0], 60000)
                self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "delete")
                self.assertEqual(db.execute("PRAGMA synchronous").fetchone()[0], 1)
            finally:
                db.close()

    def test_write_tx_retries_transient_database_locked(self):
        with tempfile.TemporaryDirectory() as folder:
            db = lit.open_db(Path(folder) / "literature.db")
            try:
                attempts = []
                def flaky():
                    attempts.append(len(attempts))
                    db.execute("INSERT OR REPLACE INTO papers(doi) VALUES('10.1000/retry')")
                    if len(attempts) < 3:
                        raise sqlite3.OperationalError("database is locked")
                    return "ok"
                with patch.object(lit.time, "sleep") as sleep_mock:
                    result = lit.write_tx(db, flaky, retries=4, base_delay=0.01)
                self.assertEqual(result, "ok")
                self.assertEqual(len(attempts), 3)
                self.assertEqual(sleep_mock.call_count, 2)
                self.assertEqual(
                    db.execute("SELECT doi FROM papers WHERE doi='10.1000/retry'").fetchone()[0],
                    "10.1000/retry",
                )
                with patch.object(lit.time, "sleep"):
                    with self.assertRaises(sqlite3.OperationalError):
                        lit.write_tx(db, lambda: (_ for _ in ()).throw(sqlite3.OperationalError("database is locked")), retries=2, base_delay=0.001)
            finally:
                db.close()

    def test_update_does_not_hold_write_transaction_during_network_fetch(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "literature.db"
            db = lit.open_db(path)
            try:
                db.execute("INSERT INTO papers(doi) VALUES(?)", (case["doi"],))
                db.commit()
                observed_in_tx = []
                work = dict(id="https://openalex.org/W10", doi="https://doi.org/" + case["doi"])
                paper = dict(id="https://openalex.org/W11", title="Citing work", ids={})
                def fake_request(url, binary=False, timeout=15):
                    observed_in_tx.append(db.in_transaction)
                    if "cites%3AW10" in url or "cites:W10" in url:
                        peer = sqlite3.connect(path, timeout=2)
                        try:
                            peer.execute("INSERT OR IGNORE INTO papers(doi) VALUES('10.1000/peer')")
                            peer.commit()
                        finally:
                            peer.close()
                        return dict(meta=dict(count=1), results=[paper])
                    return work
                with patch.object(lit, "request", side_effect=fake_request):
                    lit.update(db, case["doi"], None, None, 200)
                self.assertEqual(observed_in_tx, [False, False])
                self.assertEqual(db.execute("SELECT count(*) FROM links WHERE doi=?", (case["doi"],)).fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT count(*) FROM papers WHERE doi='10.1000/peer'").fetchone()[0], 1)
            finally:
                db.close()

    def test_concurrent_readers_and_writers_succeed_without_lock_errors(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "literature.db"
            db = lit.open_db(path)
            try:
                db.execute("INSERT INTO papers(doi,work) VALUES(?,'{}')", (case["doi"],))
                db.executemany(
                    "INSERT INTO links(doi,wid,pmc,title,year,state) VALUES(?,?,?,?,?,'pending')",
                    [(case["doi"], f"W{i}", f"PMC{i}", f"Paper {i}", 2025) for i in range(40)],
                )
                db.commit()
            finally:
                db.close()

            stop = threading.Event()
            errors = []
            reads = [0]

            def reader_worker():
                conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=30)
                conn.execute("PRAGMA busy_timeout=30000")
                try:
                    while not stop.is_set():
                        conn.execute("SELECT count(*) FROM links WHERE doi=?", (case["doi"],)).fetchone()
                        conn.execute("SELECT wid,state FROM links WHERE doi=? ORDER BY year DESC,wid LIMIT 10", (case["doi"],)).fetchall()
                        reads[0] += 1
                except Exception as exc:
                    errors.append(exc)
                finally:
                    conn.close()

            threads = [threading.Thread(target=reader_worker) for _ in range(4)]
            for t in threads:
                t.start()
            writer = lit.open_db(path)
            try:
                for batch_start in range(0, 40, 5):
                    jobs = [(case["doi"], f"W{i}", f"PMC{i}", "{}") for i in range(batch_start, batch_start + 5)]
                    results = [
                        ("checked", ["context"], f"https://pmc-oa-opendata.s3.amazonaws.com/PMC{i}.1/PMC{i}.1.xml",
                         ("digest", "10.1000/citing", [(1, 123)], [[{"anchor": "t1"}]]))
                        for i in range(batch_start, batch_start + 5)
                    ]
                    lit.save_article_batch(writer, jobs, results, 500 + batch_start)
                    time.sleep(0.005)
            finally:
                stop.set()
                for t in threads:
                    t.join(timeout=10)
                checked = writer.execute("SELECT count(*) FROM links WHERE state='checked'").fetchone()[0]
                extracted = writer.execute("SELECT count(*) FROM extracted").fetchone()[0]
                writer.close()

            self.assertEqual(errors, [])
            self.assertGreater(reads[0], 0)
            self.assertEqual(checked, 40)
            self.assertEqual(extracted, 40)

    def test_request_passes_custom_timeout(self):
        seen = []
        class FakeResponse:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self, _n):
                return b'{"cases":[]}'
        def fake_urlopen(req, timeout=None):
            seen.append((req.full_url, timeout))
            return FakeResponse()
        with patch.object(lit.urllib.request, "urlopen", side_effect=fake_urlopen):
            lit.request("https://example.org/default")
            lit.request("https://pubbug.org/api/cases", timeout=60)
        self.assertEqual(seen, [("https://example.org/default", 15), ("https://pubbug.org/api/cases", 60)])

    def test_reference_and_scope(self):
        sentences=context("We used the diabetes coefficient from Table 6 "+ref+".")
        self.assertEqual(lit.classify(sentences,case)["kind"],"result_candidate")
        other=dict(case,location="Figure 1",question="How many participants?",summary="")
        self.assertEqual(lit.classify(sentences,other)["kind"],"paper_candidate")
        self.assertEqual(lit.classify(context("The dataset that Smith et al. "+ref+" gathered was used in this paper."),case)["kind"],"paper_candidate")
        for text in ["Smith et al. "+ref+" used a dataset of 50 images.",
                     "Smith et al. "+ref+" achieved 75% accuracy using GPS data, lower than our model.",
                     "Smith et al. "+ref+" achieved 75% accuracy using GPS data, matching our estimates.",
                     "An earlier population.("+ref+") Second, the data are derived from administrative codes.",
                     "The initial study. "+ref+" Second, our data were derived from another database.",
                     "We did not use the coefficient "+ref, "The authors used the coefficient "+ref,
                     "We used the coefficient "+ref.replace("r1","other"),"We used the coefficient "+ref.replace("r1","r1 r2"),
                     "We used the coefficient "+ref+', <xref ref-type="bibr" rid="r2">2</xref>',
                     "We used the coefficient. Other papers disagree "+ref,
                     "We used the coefficient; this paper gives background "+ref,
                     "This score "+ref+" is based on the risk of illness.",
                     "The score is described here "+ref]:
            self.assertIsNone(lit.classify(context(text),case),text)

    def test_exclusion_is_not_use(self):
        for phrase in ["removing", "omitting", "excluding", "dropping", "leaving out"]:
            with self.subTest(phrase=phrase):
                sentence="After "+phrase+" Smith et al. "+ref+" through sensitivity analysis, we used a fixed model to combine results."
                self.assertIsNone(lit.classify(context(sentence),case))
        self.assertIsNone(lit.classify(context("We used pooled estimates with Smith "+ref+" left out."),case))

    def test_exact_doi_fallback_and_large_sets(self):
        links=[{"cited":"doi:10.1000/a","citing":"omid:br/123 doi:10.1123/other","creation":"2025"},
               {"cited":"doi:10.1000/a.2","citing":"omid:br/456"}]
        with patch.object(lit,"request",return_value=links):
            self.assertEqual([x["id"] for x in lit.citation_fallback("10.1000/a")],["br/123"])
        page={"meta":{"count":10500},"results":[]}
        groups={"group_by":[{"key":"2025"},{"key":"2024"}]}
        with patch.object(lit,"request",side_effect=[page,groups,{"meta":{"count":1},"results":[{}]}]) as fetch:
            _,total,cursor=lit.citation_page("W123",None)
            self.assertEqual(total,10500)
            _,_,cursor=lit.citation_page("W123",cursor)
            self.assertIn("publication_year%3A2025",fetch.call_args.args[0])
            self.assertEqual(json.loads(cursor)["years"],["2024"])

    def test_pagination_and_duplicate_edges(self):
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)
            db=lit.open_db(path/"fixture.db")
            db.execute("INSERT INTO papers(doi) VALUES(?)",(case["doi"],))
            work=dict(id="https://openalex.org/W1",doi="https://doi.org/"+case["doi"])
            paper=dict(id="https://openalex.org/W2",title="Later work",ids={"pmcid":"https://www.ncbi.nlm.nih.gov/pmc/articles/456"})
            page=dict(meta=dict(count=201),results=[paper]*200)
            last=dict(meta=dict(count=2),results=[paper,dict(id="https://openalex.org/W3")])
            with patch.object(lit,"request",side_effect=[work,page,last]) as fetch:
                lit.update(db,case["doi"],None,None,100)
                lit.export(db,[case],path)
                read=lambda:json.loads((path/"C-1.json").read_text())
                self.assertTrue(read()["partial"])
                stored,cursor=db.execute("SELECT work,cursor FROM papers").fetchone()
                lit.update(db,case["doi"],stored,cursor,101)
                self.assertIn("page=2",fetch.call_args.args[0])
            db.execute("UPDATE links SET state='checked',contexts=? WHERE pmc='PMC456'",(json.dumps(context("We used the diabetes coefficient from Table 6 "+ref)),))
            lit.export(db,[case],path)
            result=read()
            self.assertFalse(result["partial"])
            self.assertEqual((result["indexed"],result["checked"],result["candidates"]),(2,1,1))
            self.assertEqual(result["examples"][0]["kind"],"result_candidate")
            db.close()

if __name__=="__main__":
    unittest.main()
