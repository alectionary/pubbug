import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"store"))
import citation_map as cm

class CitationTests(unittest.TestCase):
    def test_isolate(self):
        root=cm.parse(b'''<article><front><article-meta><article-id pub-id-type="doi">10.1000/a</article-id></article-meta></front>
        <body><sec><title>Results</title><p>GSE12345 <xref ref-type="bibr" rid="ref1"/></p>
        <table-wrap id="t1"><label>Table 1</label><table>
        <tr><td><xref ref-type="bibr" rid="ref1"/></td><td>0.41</td><td>0.87</td></tr>
        <tr><td><xref ref-type="bibr" rid="ref1 r2"/></td><td>64%</td></tr>
        <tr><td><xref ref-type="bibr" rid="r2"/></td><td>0.65</td></tr></table></table-wrap></sec></body>
        <back><ref-list><ref id="ref1"><pub-id pub-id-type="doi">10.1000/b</pub-id><pub-id pub-id-type="pmid">123</pub-id></ref></ref-list></back></article>''')
        self.assertRaises(ValueError,cm.bibliography,root,"10.1000/b")
        b=cm.bibliography(root,"10.1000/a")
        self.assertEqual(b["refs"][0]["sections"],["Results"])
        self.assertEqual(b["accessions"],["GSE12345"])
        self.assertEqual(cm.tables(root,{"doi":"10.1000/c","pmid":"123"}),[])
        rows=cm.tables(root,{"doi":"10.1000/b"})
        self.assertEqual(len(rows),2)
        self.assertEqual(rows[0]["numbers"],["0.41","0.87"])
        self.assertTrue(rows[1]["grouped"])
        self.assertFalse(rows[0]["grouped"])
        self.assertRaises(ValueError,cm.parse,b'<!ENTITY bad>')
        mem=cm.database(":memory:")
        try:
            self.assertEqual(mem.execute("PRAGMA busy_timeout").fetchone()[0],60000)
            self.assertEqual(mem.execute("PRAGMA synchronous").fetchone()[0],1)
        finally:
            mem.close()

    def test_idle_writer_and_document_fanout(self):
        import json,sqlite3,tempfile
        from literature import open_db,PMC
        with tempfile.TemporaryDirectory() as name:
            path=Path(name)/"literature.db"
            db=open_db(path)
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0],"delete")
            url=PMC+"PMC12345.1/PMC12345.1.xml"
            raw=b'''<article><front><article-meta><article-id pub-id-type="pmcid-ver">PMC12345.1</article-id></article-meta></front>
            <back><ref-list><ref><pub-id pub-id-type="pmid">123</pub-id></ref><ref><pub-id pub-id-type="pmid">123</pub-id><pub-id pub-id-type="pmid">321</pub-id></ref></ref-list></back></article>'''
            self.assertRaises(ValueError,cm.extract,raw,"PMC12345.2",[])
            _,(digest,citing,refs,_)=cm.extract(raw,"PMC12345.1",[{}])
            self.assertEqual(refs,[(1,123)])
            for d in ("first","second"):
                db.execute("INSERT INTO papers(doi,work) VALUES(?,'{}')",(d,))
                db.execute("INSERT INTO links(doi,wid,xml,state,pmc) VALUES(?,'w',?,'checked','PMC12345')",(d,url))
                db.execute("INSERT INTO extracted VALUES(?,'w',?,?,?,?,'[]')",(d,url,digest,citing,json.dumps(refs)))
            db.commit()
            db.close()
            db=cm.database(":memory:")
            db.execute("ATTACH ? AS lit",(path.as_uri()+"?mode=ro",))
            jobs=list(cm.batch(db,cm.queue(db,0)))
            self.assertEqual(len(jobs),1)
            self.assertIsNotNone(jobs[0][2])
            for _ in range(2):
                cm.save(db,jobs[0],cm.process(jobs[0]),123)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM hits").fetchone()[0],2)
            self.assertEqual(db.execute("SELECT pmid FROM edges").fetchall(),[(123,)])
            self.assertEqual(dict(db.execute("SELECT * FROM progress")),dict(versions=1,edges=1,shared=1))
            db.close()

    def test_conflicting_identifiers_and_atomic_swap(self):
        import catalog,io,tempfile,sqlite3
        from unittest.mock import patch
        header="Journal Title,ISSN,eISSN,Year,Volume,Issue,Page,DOI,PMCID,PMID\n"
        rows="A,,,2000,,,,10.1000/a,PMC123,1\nB,,,2000,,,,10.1000/b,PMC123,1\nC,,,2000,,,,10.1000/c,PMC456,2\n"
        with tempfile.TemporaryDirectory() as tmp,patch.object(catalog,"check_space"):
            dest=tmp+"/catalog.db"
            catalog.build(io.StringIO(header+rows),"today",dest,1)
            with self.assertRaises(ValueError):
                catalog.build(io.StringIO(header+rows),"tomorrow",dest,100)
            db=sqlite3.connect(dest)
            self.assertEqual(db.execute("SELECT pmc FROM papers").fetchall(),[(456,)])
            db.close()

if __name__=="__main__":
    unittest.main()
