import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"store"))
import citation_map as cm

class CitationTests(unittest.TestCase):
    def test_isolate(self):
        root=cm.parse(b'''<article><front><article-meta><article-id article-id-type="doi">10.1000/a</article-id></article-meta></front>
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
        cm.database(":memory:").close()

if __name__=="__main__":
    unittest.main()
