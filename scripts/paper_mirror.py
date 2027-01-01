import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import urllib.request
import xml.etree.ElementTree as ET

BASE = "https://pmc-oa-opendata.s3.amazonaws.com/"
BY = "https://creativecommons.org/licenses/by/4.0/"
MANIFEST = Path(__file__).resolve().parents[1] / "data/mirror.json"
MAX = 8_000_000


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def text(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""


def extract(meta, xml, review):
    key = review["version"]
    require(re.fullmatch(r"PMC[1-9]\d*\.[1-9]\d*", key), "invalid version")
    pmc, version = key.split(".")
    require(meta.get("license_code") == "CC BY" and meta.get("is_pmc_openaccess") is True
            and meta.get("is_retracted") is False and meta.get("is_manuscript") is False, "metadata rights")
    require(meta.get("pmcid") == pmc and str(meta.get("version")) == version and
            meta.get("doi") == review["doi"] and meta.get("pmid"), "metadata identity")
    require(meta.get("xml_url") == f"s3://pmc-oa-opendata/{key}/{key}.xml?md5=" + hashlib.md5(xml).hexdigest(),
            "PMC checksum")
    require(digest(xml) == review["sourceSha256"] and b"<!ENTITY" not in xml
            and len(xml) <= MAX, "unreviewed source")
    root = ET.fromstring(xml)
    article = root.find("./front/article-meta")
    require(root.tag == "article" and article is not None and root.find("body") is not None, "article")
    for kind, expected in (("pmcid-ver", key), ("doi", review["doi"]), ("pmid", str(meta["pmid"]))):
        require([text(n) for n in article.findall(f"article-id[@pub-id-type='{kind}']")] == [expected], kind)
    permissions = article.find("permissions")
    require(permissions is not None and len(list(root.iter("permissions"))) == 1
            and len(list(root.iter("license"))) == 1, "ambiguous permissions")
    license_node = permissions.find("license")
    require(license_node is not None and [text(n) for n in license_node.findall("{*}license_ref")] == [BY], "license URL")
    statement = text(license_node.find("license-p"))
    require(re.search(r"Creative Commons Attribution (?:(?:4\.0 International|\(CC BY\)) )?[Ll]icen[cs]e", statement)
            and not re.search(r"non[- ]?commercial|no derivatives|share[- ]?alike|rights reserved|CC BY-", statement, re.I),
            "conflicting terms")
    for node in license_node.iter():
        href = node.get("{http://www.w3.org/1999/xlink}href")
        if href:
            require(href.replace("http://", "https://") in (BY, "https://creativecommons.org/publicdomain/zero/1.0/"), "conflicting URL")
    require(not any(n.tag in {"sub-article", "attrib", "disp-quote", "license-p"} for n in root.find("body").iter())
            and not re.search(r"permission|reprinted|adapted from|reproduced from|copyright|©|courtesy|third.party|rights reserved|under licen[cs]e",
                              text(root.find("body")), re.I), "check third-party content")
    authors = [text(c.find("name/given-names")) + " " + text(c.find("name/surname"))
               for c in article.findall("contrib-group/contrib[@contrib-type='author']")]
    copyright_text = text(permissions.find("copyright-statement"))
    require(authors and all(a.strip() == a and a for a in authors) and copyright_text, "missing attribution")
    def prose(node):
        parts = [node.text or ""]
        for c in node:
            if c.tag in ("table-wrap", "fig", "supplementary-material", "media", "graphic", "disp-formula", "inline-formula", "inline-graphic", "email"):
                parts.append(" [see original] ")
            elif c.tag in ("sub", "sup"):
                parts.append(("^" if c.tag == "sup" else "_") + "(" + text(c) + ")")
            else:
                parts.append(prose(c))
            parts.append(c.tail or "")
            if c.tag in ("title", "p", "break"):
                parts.append(" ")
        return "".join(parts)
    def formatted(node):
        return " ".join(prose(node).split()) if node is not None else ""

    tables = []
    for wrap in root.findall("body//table-wrap"):
        rows = []
        for row in wrap.findall(".//table//tr"):
            rows.append([dict(value=" ".join(prose(c).split()), rows=int(c.get("rowspan", 1)), cols=int(c.get("colspan", 1)),
                              heading=c.tag == "th") for c in row if c.tag in ("th", "td")])
        require(rows and all(rows) and wrap.get("id"), "table structure")
        tables.append(dict(id=f"table-{len(tables)+1}", originalId=wrap.get("id"), label=text(wrap.find("label")),
                           caption=formatted(wrap.find("caption")), rows=rows, notes=formatted(wrap.find("table-wrap-foot"))))
    sections = []
    def section(node, depth=0):
        if node is None:
            return
        title = text(node.find("title")) or ("Abstract" if node.tag == "abstract" else "Section")
        if title.lower() in ("supporting information", "supplementary information"):
            return
        paragraphs = []
        item = dict(depth=depth, id=f"section-{len(sections)+1}", originalId=node.get("id"), title=title, paragraphs=paragraphs)
        sections.append(item)
        for c in node:
            if c.tag == "p":
                line = " ".join(prose(c).split())
                if re.search(r'[“"][^“”"]{40,}[”"]', line):
                    line = "[Quoted material omitted. See original.]"
                if line:
                    paragraphs.append(line)
            if c.tag == "sec":
                section(c, depth+1)
    section(article.find("abstract"))
    for node in root.findall("body/sec"):
        section(node)
    require(any(s["paragraphs"] for s in sections), "empty text")
    return dict(pmcid=pmc, version=key, doi=meta["doi"], pmid=str(meta["pmid"]), title=text(article.find("title-group/article-title")),
                citation=meta["citation"], authors=authors, copyright=copyright_text, license=BY, terms=statement,
                source=f"{BASE}{key}/{key}.xml", sourceSha256=digest(xml), sections=sections, tables=tables)


def fetch(url):
    with urllib.request.urlopen(url, timeout=30) as response:
        require(response.geturl() == url, "unexpected redirect")
        data = response.read(MAX+1)
        require(len(data) <= MAX, "too large")
        return data


def pack(paper):
    return json.dumps(paper, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    args.directory.mkdir(exist_ok=True, parents=True)
    for review in json.loads(MANIFEST.read_text()):
        key = review["version"]
        require(re.fullmatch(r"PMC[1-9]\d*\.[1-9]\d*", key), "version")
        url = f"{BASE}{key}/{key}"
        meta = json.loads(fetch(url + ".json"))
        require(meta.get("license_code") == "CC BY", "ineligible")
        paper = extract(meta, fetch(url + ".xml"), review)
        data = pack(paper)
        require(digest(data) == review["sha256"], "output differs from reviewed copy")
        target = args.directory / (review["sha256"] + ".json.gz")
        target.write_bytes(gzip.compress(data, mtime=0))
        print(key, len(paper["sections"]), len(paper["tables"]), target.stat().st_size)


if __name__ == "__main__":
    main()
