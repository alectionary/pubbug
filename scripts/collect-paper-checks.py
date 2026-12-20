import csv
import gzip
import html
import json
import re
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

text_rule = "scan_anova_and_stats"
table_rules = {"scan_clinical_paper", "scan_partitions", "scan_ml_metrics", "scan_corr_matrices", "scan_regression_tables", "scan_table_integrity"}


def screens(index, panel):
    rows = {}
    exclude = set()
    with panel.open() as source:
        for record in csv.DictReader(source):
            pmc = record["pmcid"]
            if record["screening_flags"].strip():
                exclude.add(pmc)
            else:
                rows[pmc] = dict(tables=int(record["tables"]), date="2026-12-15", source="panel")
    db = sqlite3.connect(index.resolve().as_uri() + "?mode=ro", uri=True)
    for run, pmc, snapshot, status, tables, errors, date in db.execute("""
        select run, pmc, snapshot, status, tables, errors, substr(created,1,10)
        from receipt join search on run=search.id order by created
    """):
        states = dict(db.execute("select detector,state from attempt where run=? and pmc=?", (run, pmc)))
        expected = {text_rule} | (table_rules if tables else set())
        clear = {k for k, v in states.items() if v == "clear"}
        if (not snapshot or json.loads(errors) or status != ("complete" if tables else "text_only")
                or clear != expected or set(states.values()) - {"unsupported", "clear"}):
            exclude.add(pmc)
        else:
            rows[pmc] = dict(tables=tables, date=date, source="observatory")
    return {k: v for k, v in rows.items() if k not in exclude and re.fullmatch(r"PMC\d+", k)}


def clean(value):
    return " ".join(html.unescape(re.sub("<[^>]+>", " ", value or "")).split())


def metadata(ids, sample):
    field = "EXT_ID" if sample else "PMCID"
    query = "(" + " OR ".join(field + ":" + i for i in ids) + ")"
    if sample:
        query += " AND SRC:MED"
    raw = subprocess.check_output([
        "curl", "-fsSG", "--compressed", "--retry", "2", "--max-time", "75",
        "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
        "--data-urlencode", "query=" + query, "-d", "format=json&resultType=core&pageSize=500",
    ])
    records = {}
    for entry in json.loads(raw)["resultList"]["result"]:
        pmc = entry.get("pmcid", "")
        pmid = entry["id"] if entry["source"] == "MED" else ""
        key = pmid if sample else pmc
        if key not in ids or (key in records and not pmid):
            continue
        notices = entry.get("commentCorrectionList", {}).get("commentCorrection", [])
        alert = any(re.search("retract|erratum|expression of concern|corrected and republished", t, re.I)
                    for t in entry.get("pubTypeList", {}).get("pubType", []) + [n.get("type", "") for n in notices])
        records[key] = dict(doi=entry.get("doi", "").lower(), pmid=pmid, pmcid=pmc,
                            title=clean(entry.get("title")), journal=clean(entry.get("journalInfo", {}).get("journal", {}).get("title")),
                            year=entry.get("pubYear", ""), abstract=clean(entry.get("abstractText")), alert=alert)
    return records


def collect(index, panel, output):
    history = screens(index, panel)
    sample = {r["pmid"]: r for r in json.loads(Path("public/reports/percentages/results.json").read_text())["sample"]}
    print(len(history), "unique screens without flags", flush=True)
    for source, papers in [("sample", sample), ("history", history)]:
        keys = sorted(papers)
        for start in range(0, len(keys), 125):
            group = keys[start:start + 125]
            dest = output / f"{source}-{start}.json.gz"
            if dest.exists():
                with gzip.open(dest) as f:
                    if json.load(f)["ids"] == group:
                        continue
            records = metadata(group, source == "sample")
            if not records:
                raise ValueError("No matching papers in batch")
            with gzip.open(dest, "wt") as f:
                json.dump(dict(ids=group, records=records), f)
            print(source, start, len(records), "matched", flush=True)
            time.sleep(.4)
    papers = []
    for path in sorted(output.glob("*.json.gz")):
        with gzip.open(path) as f:
            for key, row in json.load(f)["records"].items():
                if path.name.startswith("sample-") and key in sample:
                    if row["doi"] != sample[key]["doi"]:
                        raise ValueError("Sample DOI changed")
                    papers.append(dict(**row, source="sample", date="2026-12-20", tables=0))
                elif key in history:
                    papers.append(dict(**row, **history[key]))
    with gzip.open(output / "sources.gz", "wt") as f:
        json.dump(papers, f, ensure_ascii=False)
    print(len(papers), "papers with public metadata")


if __name__ == "__main__":
    collect(*map(Path, sys.argv[1:]))
