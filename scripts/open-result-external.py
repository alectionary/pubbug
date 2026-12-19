import argparse
import hashlib
import html
import json
import re
import subprocess
import time
import urllib.parse
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / "public" / "standard" / "0.2"
exclude = {r["doi"].lower() for r in json.loads((folder / "trial.json").read_text())}
query = 'SRC:MED AND OPEN_ACCESS:Y AND HAS_ABSTRACT:Y AND FIRST_PDATE:[2024-01-01 TO 2024-12-31] AND LANG:eng AND (ABSTRACT:"of" OR ABSTRACT:"out of")'
endpoint = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
count = r"(?:\d{1,3}(?:,\d{3})+|\d+)"
pattern = re.compile(r"(?<![\w.,/⇒<>≥≤\-])(" + count + r")(?:\s+(?:out\s+)?of\s+|\s*/\s*)(" + count + r")\s*\(\s*(\d+(?:\.\d+)?)\s*%\s*\)", re.I)


def get(**params):
    url = endpoint + "?" + urllib.parse.urlencode(dict(format="json", **params))
    for delay in (0, 1, 3):
        time.sleep(delay)
        response = subprocess.run(["curl", "--compressed", "--max-time", "75", "-fsSL", url], capture_output=True)
        if response.returncode == 0:
            try:
                return json.loads(response.stdout)
            except json.JSONDecodeError:
                continue
    raise RuntimeError("Could not retrieve a complete result page. No sample saved.")


def collect():
    records = []
    used = set(exclude)
    scanned = 0
    cursor = "*"
    ids = []
    while len(ids) < 5000 and cursor:
        data = get(query=query, cursorMark=cursor, resultType="idlist", pageSize=1000)
        batch = [p["id"] for p in data["resultList"]["result"]]
        if not batch:
            break
        ids.extend(batch)
        cursor = data.get("nextCursorMark")
    for start in range(0, len(ids), 50):
        group = ids[start:start + 50]
        expression = "SRC:MED AND (" + " OR ".join("EXT_ID:" + i for i in group) + ")"
        data = get(query=expression, resultType="core", pageSize=len(group))
        by_id = {p["id"]: p for p in data["resultList"]["result"]}
        if set(by_id) != set(group):
            raise RuntimeError("Source list changed during collection")
        for identifier in group:
            paper = by_id[identifier]
            scanned += 1
            doi = paper.get("doi", "").strip().lower()
            if not doi or doi in used:
                continue
            text = html.unescape(re.sub(r"<[^>]*>", " ", paper.get("abstractText", "")))
            for match in pattern.finditer(text):
                a, b = [int(raw.replace(",", "")) for raw in match.groups()[:2]]
                if b and a <= b and b <= 9007199254740991:
                    records.append(dict(doi=doi, pmid=paper["id"], context=text[max(0, match.start() - 80):match.end()], count=a, total=b, reported=match[3],
                                        abstractSha256=hashlib.sha256(text.encode()).hexdigest()))
                    used.add(doi)
                    break
            if len(records) == 100:
                break
        print(scanned, len(records), flush=True)
        if len(records) == 100:
            break
    return dict(notice='Selected numerical excerpts for a software test. Reference compares literal numbers under nearest rounding. Changed is an artificial percentage. Context, truncation and review are reading prompts. No paper has been rated or adjudicated.', endpoint=endpoint, query=query, scanned=scanned, records=records)


def check(dataset):
    program = """
import {printed} from './public/standard/0.2/check.mjs'
import {counts} from './public/standard/0.2/counts.mjs'
import fs from 'node:fs'
const answers=JSON.parse(fs.readFileSync(0)).map(({count,total,reported,changed,context,phrase})=>{
  const series={entries:[{value:count},{value:total}]}
  const run=value=>printed({operation:"percent",reported:value,unit:"%"},{series}).status
  const parsed=counts(context ?? phrase ?? (count+"/"+total+" ("+reported+"%)")).at(-1)
  if(!parsed || parsed.count!==count || parsed.total!==total || parsed.reported!==reported) throw new Error("Check the extracted passage")
  const reading=parsed.status==="context"?"context":parsed.truncated?"truncation":parsed.status==="compatible"?"rounds":"review"
  return [run(reported),run(changed),parsed.excerpt,reading]
})
process.stdout.write(JSON.stringify(answers))
"""
    records = dataset["records"]
    for row in records:
        places = len(row["reported"].partition(".")[2])
        factor = 10 ** places
        value = int(row["reported"].replace(".", ""))
        difference = value * row["total"] - row["count"] * 100 * factor
        row["reference"] = "compatible" if 2 * abs(difference) <= row["total"] else "outside"
        row["changed"] = f"{(value + (1 if difference >= 0 else -1)) / factor:.{places}f}"
    answers = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", program], input=json.dumps(records).encode(), cwd=root))
    assert len(answers) == len(records)
    for row, (original, edited, phrase, reading) in zip(records, answers):
        assert original == row["reference"] and edited == "outside"
        if "reading" in row:
            assert row["reading"] == reading
        row.update(phrase=phrase, reading=reading)
        row.pop("context", None)
    print("Compatible", sum(r["reference"] == "compatible" for r in records), "of", len(records))
    print("Artificial changes outside", sum(a[1] == "outside" for a in answers))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Compare literal proportions in a separate sample of abstracts.")
    parser.add_argument("path", type=Path, help="Local numeric sample to write or recheck")
    parser.add_argument("--collect", action="store_true", help="Collect a new sample through Europe PMC")
    options = parser.parse_args()
    path = options.path
    if options.collect:
        dataset = collect()
        check(dataset)
        path.write_text(json.dumps(dataset, indent=2) + "\n")
    else:
        check(json.loads(path.read_text()))
