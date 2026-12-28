import csv
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

blacklight = "https://blacklight.science/posts/papers-report-rng-data/"
observatory = (
    "https://metascienceobservatory.org/scaling-forensic-metascience/findings/"
)
files = {"bl.csv": blacklight + "data/seeded_in_paper.csv", "bl.html": blacklight}
for slug in (
    "europepmc-rng",
    "europepmc-supplementary-files-scan",
    "misc-within-paper-image-scans",
):
    files[slug + ".csv"] = observatory + "projects/" + slug + "/csv"
if "--fetch" in sys.argv:
    for name, url in files.items():
        Path(name).write_bytes(urllib.request.urlopen(url, timeout=60).read())
    sys.exit()

ids = json.loads(Path("ids.json").read_text())
recipes = {
    k.split()[0].lower(): v
    for k, v in re.findall(
        r'^  "(10[^"]+)": "([a-zA-Z0-9._-]+)"', Path("bl.html").read_text(), re.M
    )
}
papers = {}
for name, kind in zip(
    [n for n in files if n.endswith(".csv")],
    ["Blacklight", "RNG", "Spreadsheet", "Image"],
):
    for i, row in enumerate(csv.DictReader(open(name, encoding="utf-8-sig")), 1):
        doi = (
            row.get("doi", row.get("paper_link", "").split("doi.org/")[-1])
            .split()[0]
            .lower()
        )
        assert re.fullmatch(r"10\.\d{4,9}/[a-z0-9._()/:;<>-]+", doi), doi
        pmcid, pmid = ids.get(doi, ["", ""])
        paper = papers.setdefault(
            doi,
            dict(
                doi=doi,
                pmcid=pmcid,
                pmid=pmid,
                title=" ".join(re.sub(r"<[^>]+>", "", row["title"]).split()),
                journal=row["journal"],
                year=int(row["year"]),
                reports=[],
            ),
        )
        if kind == "Blacklight":
            link = (
                blacklight + "recipes/" + recipes[doi] + "/"
                if doi in recipes
                else files[name]
            )
            report = dict(kind=kind, url=link, row=i)
        else:
            assert row["finding_url"].startswith(observatory + "papers/")
            assert row["review"] in ("AI only", "human")
            report = dict(
                kind=kind,
                url=row["finding_url"],
                review=row["review"],
                minor=bool(row["minor"]),
            )
        assert not any(r["kind"] == kind for r in paper["reports"])
        paper["reports"].append(report)
metadata = json.loads(Path("metadata.json").read_text())
for doi, pmid, name, url, kind in json.loads(Path("audit-links.json").read_text())[
    "links"
]:
    if (
        not doi
        or doi in papers
        or kind
        not in ("synthetic_or_prng_data", "numbers_from_a_random_number_generator")
    ):
        continue
    pmcid, mapped = ids.get(doi, ["", ""])
    title, journal, year = metadata.get(doi, ["", "", 0])
    papers[doi] = dict(
        doi=doi,
        pmid=mapped or pmid,
        pmcid=pmcid,
        title=" ".join(re.sub(r"<[^>]+>", "", title).split()),
        journal=journal,
        year=int(year or 0),
        reports=[],
    )
data = dict(
    sources=[
        dict(url=url, sha256=hashlib.sha256(Path(name).read_bytes()).hexdigest())
        for name, url in files.items()
    ],
    papers=sorted(papers.values(), key=lambda p: p["doi"]),
)
Path("external-reports.json").write_text(
    json.dumps(data, ensure_ascii=False, indent=1) + "\n"
)
