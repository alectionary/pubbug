import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from lxml import etree

from fetch import cache
from notices import read

stop = set("the and that for were was with from between this patients group groups study also table results data their after before cells values than among these are have had which analysis using not significantly different all years value show shown more associated".split())
number = re.compile(r"(?<![\d.])\d+\.\d+(?!\d)")


def words(s):
    return set(re.findall(r"[a-z]{3,}", s.lower())) - stop


def text(t):
    return " ".join(" ".join(t.itertext()).split()) if t is not None else ""


def ratio(a, b):
    return round(len(a & b) / max(1, len(a)), 4)


def decimals(s):
    return {i for i in number.findall(s) if float(i) >= 0.01 and not i.endswith(".00") and i not in {"0.05", "0.01", "0.10", "0.1", "1.0", "0.95", "95.0", "0.50", "0.5"}}


def context(root):
    front = root.find("front/article-meta")
    body = root.find("body")
    if front is None or body is None:
        return [], ""
    title = words(text(front.find("title-group/article-title")))
    abstract = text(front.find("abstract"))
    if not abstract:
        return [], ""
    summary = words(abstract)
    reported = decimals(abstract)
    tables = root.xpath("./body//table-wrap[@id]|./floats-group//table-wrap[@id]")
    refs = defaultdict(list)
    for p in body.xpath('.//p[.//xref[@ref-type="table"] and not(ancestor::table-wrap)]'):
        stub = etree.fromstring(etree.tostring(p, with_tail=False))
        etree.strip_elements(stub, "table-wrap", "fig", with_tail=False)
        para = text(stub)
        for rid in set(" ".join(stub.xpath('.//xref[@ref-type="table"]/@rid')).split()):
            refs[rid].append(para)
    rows = []
    for order, t in enumerate(tables):
        key = t.get("id")
        caption = text(t.find("caption"))
        para = " ".join(refs[key])
        cs = words(caption)
        ps = words(para)
        focus = (caption + " " + text(t.find(".//thead"))).lower()
        reference = re.search(r"\btable\s*(\d+)", text(t.find("label")), re.I)
        entries = t.xpath(".//tbody/tr")
        for idx, row in enumerate(entries, 1):
            cells = [text(c) for c in row.xpath("./td|./th")]
            if len(cells) < 2:
                continue
            subject = words(cells[0])
            nums = decimals(" ".join(cells[1:]))
            matches = len(nums & reported)
            features = [
                min(len(refs[key]), 6), round(order / max(1, len(tables)-1), 3),
                ratio(cs, title), ratio(cs, summary), ratio(ps, summary),
                ratio(subject, title), ratio(subject, summary), ratio(subject, ps),
                round(idx / len(entries), 3), min(len(subject), 8),
                int(bool(re.search(r"baseline|characteristics|demographic|descriptive", focus))),
                int(bool(re.search(r"primary (?:end|outcome)|main (?:result|outcome)", focus))),
                int(bool(re.search(r"supplement|sensitivity analysis|subgroup|exploratory", focus))),
                int(bool(re.search(r"regression|adjusted|multivaria|hazard|odds ratio", focus))),
                int(bool(re.search(r"accuracy|performance|precision|classification", focus))),
                int(bool(re.search(r"primary (?:end|outcome)|main (?:result|outcome)", para.lower()))),
                round(len(subject & summary & ps) / max(1, len(subject)), 4)
            ]
            rows.append(dict(anchor=key, row=idx, x=features, table=int(reference[1]) if reference else 0,
                             hits=matches, eligible=len(nums) >= 2, values=" ".join(cells).replace("−", "-")))
    return rows, abstract


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def column_context(table, flag):
    if table is None or flag["rule"] != "outside" or len(flag["cols"]) != 1:
        return ""
    index = flag["cols"][0]
    cells = {}
    for y, row in enumerate(table.xpath(".//thead/tr")):
        x = 0
        for cell in row.xpath("./th|./td"):
            while (y, x) in cells:
                x += 1
            w, h = cell.get("colspan", "1"), cell.get("rowspan", "1")
            if not (w.isdigit() and h.isdigit() and 0 < int(w) < 100 and 0 < int(h) < 30):
                return ""
            for j in range(y, y + int(h)):
                for i in range(x, x + int(w)):
                    cells[j, i] = text(cell).lower()
            x += int(w)
    header = " ".join(v for (y, x), v in cells.items() if x == index)
    simple = re.search(r"\b(unadjusted|univariate|univariable|crude|cor)\b", header)
    adjusted = re.search(r"\b(adjusted|multivariate|multivariable|aor|ahr)\b", header)
    if simple and not adjusted:
        return "unadjusted"
    if adjusted and not simple:
        return "adjusted"
    return ""


def live(feed):
    from fetch import xml
    result = {}
    bench = []
    for p in feed:
        uid = p["pmcid"]
        if digest(xml(uid)) != p["xmlHash"]:
            continue
        article = read(uid)
        rows, abstract = context(article)
        tables = {t.get("id"): t for t in article.xpath("./body//table-wrap[@id]|./floats-group//table-wrap[@id]")}
        index = {(r["anchor"], r["row"]): r for r in rows}
        if len(index) != len(rows):
            continue
        records = {}
        for f in p["rows"]:
            r = index.get((f["anchor"], f["row"]))
            if not r or not all(n in r["values"] for n in f["nums"]):
                continue
            key = f['anchor'] + ":" + str(f['row'])
            hits = len(decimals(" ".join(f["nums"])) & decimals(abstract))
            records[key] = [r["x"], hits, f["nums"], column_context(tables.get(f["anchor"]), f)]
        if records:
            result[p["xmlHash"]] = records
        bench.extend([uid, r["x"], int(r["hits"] >= 2)] for r in rows if r["eligible"] and r["hits"] != 1)
    print("live papers", len(result), "rows", sum(map(len, result.values())), "external", len(bench), sum(x[2] for x in bench))
    (cache / "external.json").write_text(json.dumps(bench, separators=(",", ":")))
    (cache / "context.json").write_text("{\n" + ",\n".join(
        "  " + json.dumps(k) + ":" + json.dumps(v, separators=(",", ":"))
        for k, v in sorted(result.items())) + "\n}\n")


def history(pairs, excluded):
    counts = Counter(p["paper"] for p in pairs)
    data = []
    for p in pairs:
        uid = p["paper"]
        if uid in excluded or counts[uid] > 1 or not p["year"]:
            continue
        article = read(uid)
        if article is None:
            continue
        rows, abstract = context(article)
        if not abstract:
            continue
        examples = [[r["x"], int(r["hits"] >= 2)] for r in rows if r["eligible"] and r["hits"] != 1]
        displays = {}
        for elem in article.xpath("./body//table-wrap[label]|./body//fig[label]|./floats-group//table-wrap[label]|./floats-group//fig[label]"):
            label = re.match(r"(fig|table)\w*\.?\s*(\d+)", text(elem.find("label")).lower())
            if label:
                displays[(label[1][0], int(label[2]))] = elem
        named = set(map(tuple, p["refs"])) & displays.keys()
        evidence = []
        for kind in ("t", "f"):
            selected = sorted(d for d in named if d[0] == kind)
            if not selected:
                continue
            total = sum(d[0] == kind for d in displays)
            linked = [displays[d].get("id") for d in selected]
            links = Counter(article.xpath('//body//xref/@rid'))
            captions = [words(text(displays[d].find("caption"))) for d in selected]
            xs = [min(5, len(selected)), round(len(selected)/total, 4), min(6, max(links[i] for i in linked)),
                  max(ratio(c, words(abstract)) for c in captions)]
            evidence.append([kind, xs])
        if examples or evidence:
            data.append(dict(uid=uid, notice=p["uid"], journal=p["journal"], year=p["year"], y=p["y"], rows=examples, evidence=evidence))
    print("papers", len(data), "types", Counter((d["y"], k) for d in data for k, _ in d["evidence"]), "abstract", Counter(y for d in data for _, y in d["rows"]))
    (cache / "historical.json").write_text(json.dumps(data, separators=(",", ":")))


if __name__ == "__main__":
    feed = json.loads(Path(sys.argv[2]).read_text())
    if sys.argv[1] == "live":
        live(feed)
    else:
        history(json.loads((cache / "pairs.json").read_text()), {p["pmcid"] for p in feed})
