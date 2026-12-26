import gzip
import json
import re
import sys
from collections import Counter
from lxml import etree

from fetch import cache, collect

changed = re.compile(r"(?:no (?:longer )?confidence|unreliable|invalid(?:ated)?|undermine|untrustworthy|cannot be (?:relied|supported)|compromis\w*|not (?:valid|reliable|supported)|unable to confirm|not be verified|(?:reliability|validity) of (?:the |these |this )?(?:article|published|results|data|findings)|cast doubt|affect the (?:overall )?validity)")
unchanged = re.compile(r"(?:not |no |without |in no way )(?:(?:in any way |materially |significantly )?(?:affect|alter|change|impact|influence|effect on|impact on|undermine)\w*|chang\w* to) [^.]{0,80}(?:conclusion|finding|interpretation|result)|(?:conclusion|finding|interpretation|result)s? [^.]{0,45}(?:remain unchanged|unaffected|not (?:been )?(?:affected|altered|changed)|are unchanged)")
excluded = re.compile(r"peer.review (?:process|manipulation)|authorship dispute|without (?:the )?consent|plagiari|duplicate publication|ethical approval|paper mill|compromised peer review|copyright infringement")
reference = re.compile(r"\b(table|fig(?:ure)?)(?:s)?\.?\s*(\d{1,2})(?:[a-z])?\b", re.I)


def read(uid):
    fn = cache / (uid + ".xml.gz")
    if not fn.exists():
        return None
    return etree.fromstring(gzip.decompress(fn.read_bytes()), parser=etree.XMLParser(resolve_entities=False, no_network=True))


def notice(uid, meta):
    root = read(uid)
    if root is None:
        return
    body = root.find("body")
    if body is None:
        return
    originals = set(root.xpath('front//related-article[@ext-link-type="pmc"]/@*[local-name()="href"]'))
    originals.discard(uid)
    if len(originals) != 1:
        return
    paper = originals.pop()
    if not re.fullmatch("PMC[0-9]+", paper):
        return
    etree.strip_elements(body, "table-wrap", "fig", "ref-list", "mixed-citation", with_tail=False)
    text = " ".join("".join(body.itertext()).lower().split())
    refs = sorted(set((kind[:1], int(number)) for kind, number in reference.findall(text)))
    if not refs or excluded.search(text):
        return
    positive = meta[0].startswith("Retraction")
    if positive and (unchanged.search(text) or not changed.search(text)):
        return
    if not positive and (not unchanged.search(text) or changed.search(text)):
        return
    return dict(uid=uid, paper=paper, year=int(meta[2] or 0), journal=meta[1], refs=refs, y=int(positive))


if __name__ == "__main__":
    items = json.loads((cache / "notices.json").read_text())
    rows = [n for k, v in items.items() if (n := notice(k, v))]
    print(len(rows), Counter((n["y"], n["refs"][0][0]) for n in rows), flush=True)
    (cache / "pairs.json").write_text(json.dumps(rows))
    if "fetch" in sys.argv:
        collect(n["paper"] for n in rows)
