import concurrent.futures
import hashlib
import io
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np


def key(a, b, c, d):
    if a == b:
        return None
    return (round((c - a) / (b - a), 5), round((d - a) / (b - a), 5))


def bank():
    index = defaultdict(list)
    for seed in [0, 1, 11, 42, 123, 2024, 5489]:
        for engine in [np.random.RandomState, np.random.default_rng]:
            for dist in ["normal", "uniform"]:
                x = getattr(engine(seed), dist)(size=4096).tolist()
                for i in range(len(x) - 11):
                    index[key(*x[i : i + 4])].append(
                        (engine.__name__, seed, dist, i, x)
                    )
    return index


def match(values, index):
    for start in range(min(32, len(values) - 11)):
        y = values[start : start + 12]
        for engine, seed, dist, offset, x in index.get(key(*y[:4]), ()):
            scale = (y[1] - y[0]) / (x[offset + 1] - x[offset])
            shift = y[0] - scale * x[offset]
            if abs(scale) < 1e-6 or abs(shift) > 1e6 * abs(scale):
                continue
            if all(
                abs(scale * x[offset + j] + shift - v) < abs(scale) * 1e-8
                for j, v in enumerate(y)
            ):
                return [start, engine, seed, dist, offset, scale, shift]


def get(url):
    with urllib.request.urlopen(url, timeout=12) as res:
        data = res.read(6000001)
    if len(data) > 6000000:
        raise ValueError("size")
    return data


def workbook(data, index):
    count = 0
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        for name in sorted(
            n
            for n in book.namelist()
            if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)
        )[:20]:
            if book.getinfo(name).file_size > 8000000:
                continue
            columns = defaultdict(list)
            for cell in ET.fromstring(book.read(name)).findall(".//{*}c"):
                if cell.get("t", "n") != "n":
                    continue
                loc = re.fullmatch(r"([A-Z]+)(\d+)", cell.get("r", ""))
                value = cell.findtext("{*}v")
                if not loc or not value:
                    continue
                col, row = loc.groups()
                vals = columns[col]
                if vals and vals[-1][0] + 1 != int(row):
                    vals.clear()
                vals.append((int(row), float(value)))
                if len(vals) == 12 or len(vals) == 43:
                    count += 1
                    found = match([v for _, v in vals], index)
                    if found:
                        return count, [name, col, vals[0][0] + found[0], *found[1:]]
    return count, None


def scan(p):
    row = {"doi": p["doi"]}
    pmc = p["pmcid"]
    if not pmc:
        return dict(row, skip="no PMC ID")
    base = f"https://pmc-oa-opendata.s3.amazonaws.com/{pmc}.1/"
    try:
        data = get(base + pmc + ".1.xml")
        root = ET.fromstring(data)
        if p["doi"] not in [
            (e.text or "").lower()
            for e in root.findall("./front/article-meta/article-id[@pub-id-type='doi']")
        ]:
            return dict(row, skip="identifier")
        row["xml"] = hashlib.sha256(data).hexdigest()
        row["pairs"] = 0
        for t in root.iter("table-wrap"):
            for tr in t.iter("tr"):
                for td in tr.iter("td"):
                    text = "".join(td.itertext()).strip()
                    m = re.fullmatch(r"(\d{1,6})\s*\(\s*(\d{1,3}\.\d)\s*%\s*\)", text)
                    if not m:
                        continue
                    n = int(m[1])
                    pct = int(m[2].replace(".", ""))
                    if not 0 < pct <= 1000 or not n:
                        continue
                    row["pairs"] += 1
                    if 2000 * n // (2 * pct - 1) < (2000 * n + 2 * pct) // (
                        2 * pct + 1
                    ):
                        row.setdefault("inspect", []).append([t.get("id"), text])
        names = sorted(
            set(
                v
                for e in root.iter()
                for v in [e.get("{http://www.w3.org/1999/xlink}href", "")]
                if re.fullmatch(r"[\w .()-]+\.xlsx", v, re.I)
            )
        )
        row["listed"] = len(names)
        row["files"] = []
        for name in names[:6]:
            try:
                raw = get(base + urllib.parse.quote(name))
                count, hit = workbook(raw, index)
                row["files"].append([name, hashlib.sha256(raw).hexdigest(), count, hit])
                if hit:
                    break
            except Exception as exc:
                row["files"].append([name, type(exc).__name__])
    except Exception as exc:
        row["skip"] = str(exc)[:80]
    return row


if __name__ == "__main__":
    index = bank()
    with concurrent.futures.ThreadPoolExecutor(7) as pool:
        for result in pool.map(
            scan, json.loads(Path(sys.argv[1]).read_text())["papers"]
        ):
            print("SCREEN", json.dumps(result, ensure_ascii=True), flush=True)
