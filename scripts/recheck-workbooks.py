import concurrent.futures
import datetime
import decimal
import hashlib
import io
import json
import posixpath
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
traces = json.loads((root / "data/trace-excerpts.json").read_text())
D = decimal.Decimal


def inspect(case):
    key, trace = case
    try:
        if not trace["url"].startswith("https://static-content.springer.com/esm/"):
            raise ValueError("unexpected host")
        raw = subprocess.check_output(["curl", "--max-time", "22", "--max-filesize", "30000000", "--proto", "=https", "-fsSL", trace["url"]], stderr=subprocess.DEVNULL)
        if hashlib.sha256(raw).hexdigest() != trace["sha256"]:
            raise ValueError("published workbook changed")
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            book = ET.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(s for s in book.findall(".//{*}sheet") if s.get("name") == trace["sheet"])
            rel = sheet.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
            links = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(x.get("Target") for x in links if x.get("Id") == rel)
            path = posixpath.normpath(posixpath.join("xl", target)).lstrip("/")
            if archive.getinfo(path).file_size > 80000000:
                raise ValueError("worksheet too large")
            cells = {}
            with archive.open(path) as stream:
                for _, cell in ET.iterparse(stream):
                    if cell.tag.endswith("}c"):
                        ref = cell.get("r")
                        column = re.match("[A-Z]+", ref)[0]
                        if column in trace["values"] and cell.get("t", "n") == "n":
                            value = cell.findtext("{*}v")
                            if value:
                                cells[ref] = D(value)
                        cell.clear()
        results = []
        for pair in trace["pairs"]:
            left, right = pair.split("/")
            def series(col):
                rows = [cells[col + str(i + trace["start"])] for i in range(len(trace["values"][col]))]
                if rows != list(map(D, trace["values"][col])):
                    raise ValueError("source excerpt changed")
                return rows
            x, y = series(left), series(right)
            if len(x) != len(y):
                raise ValueError("different series lengths")
            def close(a, b):
                return abs(a * D(trace["scale"]) + D(trace["offset"]) - b) <= D(trace["limit"])
            results.append([pair, len(x), sum(close(a,b) for a,b in zip(x,y)), sum(close(a,b) for a,b in zip(x[1:],y)), sum(a==b==0 for a,b in zip(x,y))])
        return key, results
    except Exception as error:
        return key, "unavailable: " + str(error)[:65]


def report(results, checked):
    checks = []
    for key, result in results:
        if isinstance(result, str):
            raise ValueError(key + " " + result)
        trace = traces[key]
        checks.append({
            "caseId": key,
            **{name: trace[name] for name in ("revision","doi","sha256","url","sheet","start","scale","offset","limit")},
            "comparisons": [dict(zip(("columns","rows","matches","shifted","sharedZeros"), row, strict=True)) for row in result]
        })
    return {
        "checked": checked,
        "method": "Automated replay of published workbook cells. Absolute difference between left × scale + offset and right at most limit. Shifted uses the next left row, with one fewer pair. Shared zeros count unscaled values.",
        "checks": checks
    }


if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        results = list(pool.map(inspect, [(k,v) for k,v in traces.items() if not v.get("pdf")]))
    if "--json" in sys.argv:
        print(json.dumps(report(results, datetime.datetime.now(datetime.timezone.utc).date().isoformat()), indent=2, ensure_ascii=False))
    else:
        for key, result in results:
            print(key, json.dumps(result))
        sys.exit(int(any(isinstance(res, str) for _,res in results)))
