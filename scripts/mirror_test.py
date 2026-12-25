import hashlib
import unittest
from paper_mirror import BY, digest, extract

SOURCE = f"""<article><front><article-meta>
<article-id pub-id-type="pmcid-ver">PMC12345.1</article-id>
<article-id pub-id-type="doi">10.0000/example</article-id>
<article-id pub-id-type="pmid">123</article-id>
<title-group><article-title>Title</article-title></title-group>
<contrib-group><contrib contrib-type="author"><name><given-names>A</given-names><surname>B</surname></name></contrib></contrib-group>
<permissions><copyright-statement>Authors</copyright-statement><license><license_ref>{BY}</license_ref>
<license-p>Creative Commons Attribution License</license-p></license></permissions></article-meta></front>
<body><sec><title>Results</title><p>Text<fig>Excluded</fig></p>
<table-wrap id="t"><table><tbody><tr><td colspan="2">42</td></tr></tbody></table></table-wrap>
</sec></body></article>"""


def parse(source=SOURCE, **changes):
    xml = source.encode()
    meta = dict(license_code="CC BY", is_pmc_openaccess=True, is_retracted=False, is_manuscript=False,
                pmcid="PMC12345", version=1, doi="10.0000/example", pmid=123, citation="Journal",
                xml_url="s3://pmc-oa-opendata/PMC12345.1/PMC12345.1.xml?md5="+hashlib.md5(xml).hexdigest())
    review = dict(version="PMC12345.1", doi=meta["doi"], sourceSha256=changes.pop("sha", digest(xml)))
    return extract({**meta, **changes}, xml, review)


class MirrorTest(unittest.TestCase):
    def test_allowed(self):
        article = parse()
        self.assertEqual(article["authors"], ["A B"])
        self.assertNotIn("Excluded", str(article))
        self.assertEqual(article["tables"][0]["rows"][0][0]["cols"], 2)

    def test_unlicensed_or_mismatched(self):
        for code in (None, "CC BY-NC", "TDM", "CC BY-ND", "CC BY-SA", "CC0"):
            with self.assertRaises(ValueError):
                parse(license_code=code)
        for key in ("is_retracted", "is_pmc_openaccess", "is_manuscript", "doi", "pmid", "pmcid", "version", "xml_url", "sha"):
            with self.assertRaises(ValueError):
                parse(**{key: None})
        for altered in (SOURCE.replace(BY, BY.replace("/by/", "/by-nc/")), SOURCE.replace(BY, ""),
                        SOURCE.replace("Text", "Reproduced from another study"),
                        SOURCE.replace("Text", "<permissions/>"), SOURCE.replace("License", "License CC BY-NC"),
                        SOURCE.replace("Authors", ""), SOURCE.replace("PMC12345", "PMC99999")):
            with self.assertRaises(ValueError):
                parse(altered)


if __name__ == "__main__":
    unittest.main()
