import io
import hashlib
import urllib.request
import urllib.parse
import concurrent.futures
import json
import sys
from pathlib import Path
import numpy as np
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string


def verify(m):
    doi, pmc, name, digest, count, hit = m
    sheet, col, row, engine, seed, kind, pos, a, b = hit
    url = f"https://pmc-oa-opendata.s3.amazonaws.com/{pmc}.1/" + urllib.parse.quote(
        name
    )
    try:
        raw = urllib.request.urlopen(url, timeout=30).read()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError("File changed")
        book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        s = next(sh for sh in book if sh._worksheet_path == sheet)
        s.reset_dimensions()
        c = column_index_from_string(col)
        values = list(
            s.iter_rows(
                min_col=c, max_col=c, min_row=row, max_row=row + 63, values_only=True
            )
        )
        x = getattr(getattr(np.random, engine)(seed), kind)(size=pos + 65)[pos:]
        y = []
        for (v,) in values:
            if type(v) not in [float, int]:
                break
            y.append(v)
        pred = a * x + b
        ok = np.abs(pred[: len(y)] - y) < abs(a) * 1e-8
        length = next((i for i, v in enumerate(ok) if not v), len(ok))
        shifted = int((np.abs(pred[1:13] - y[:12]) < abs(a) * 1e-8).sum())
        return dict(
            doi=doi,
            file=url,
            sha256=digest,
            sheet=s.title,
            start=col + str(row),
            draw=pos,
            engine=engine,
            seed=seed,
            kind=kind,
            scale=a,
            offset=b,
            consecutive=length,
            shifted=shifted,
        )
    except Exception as e:
        return dict(doi=doi, error=str(e)[:150])


def candidates():
    ids = {
        p["doi"]: p["pmcid"]
        for p in json.loads(Path("data/external-reports.json").read_text())["papers"]
    }
    for line in sys.stdin:
        if line.startswith("SCREEN "):
            row = json.loads(line[7:])
            for f in row.get("files", []):
                if len(f) == 4 and f[3]:
                    yield [row["doi"], ids[row["doi"]], *f]


with concurrent.futures.ThreadPoolExecutor(4) as pool:
    for r in pool.map(verify, candidates()):
        print("VERIFY", json.dumps(r), flush=True)
