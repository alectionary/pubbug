import gzip
import hashlib
import io
import re
import sqlite3
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET

def verify(db, part):
    name, digest = db.execute("SELECT file,sha256 FROM parts WHERE part=?", (part,)).fetchone()
    raw = subprocess.check_output(["curl","-fsSL","--retry","2","--max-time","150","https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/"+name])
    if hashlib.sha256(raw).hexdigest()!=digest:
        raise ValueError("source changed")
    expected = dict(db.execute("SELECT pmid,refs FROM papers WHERE part=?",(part,)))
    size = len(expected)
    positions = 0
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
        for _, article in ET.iterparse(stream):
            if article.tag!="PubmedArticle":
                continue
            key = int(article.findtext("MedlineCitation/PMID"))
            if key in expected:
                if "Journal Article" not in [node.text for node in article.findall("MedlineCitation/Article/PublicationTypeList/PublicationType")]:
                    raise ValueError(key)
                links = []
                for number,ref in enumerate(article.findall(".//PubmedData//Reference"),1):
                    ids={int(i.text) for i in ref.findall('ArticleIdList/ArticleId[@IdType="pubmed"]') if re.fullmatch("[1-9][0-9]*",i.text or "")}
                    if len(ids)==1 and key not in ids:
                        links.append((ids.pop(),number))
                if not links or list(struct.iter_unpack("<IH",expected.pop(key)))!=links:
                    raise ValueError((key,links[:3]))
                positions+=len(links)
            article.clear()
    if expected or not positions:
        raise ValueError("missing sources")
    print("XML MATCH",name,size,positions,flush=True)

if __name__=="__main__":
    for n in sys.argv[1:]:
        verify(sqlite3.connect("file:snapshot.next?mode=ro",uri=True),int(n))
