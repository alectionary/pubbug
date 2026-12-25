import json
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
known, other = "a" * 64, "b" * 64
revision = "c" * 64
sources = [
    ["https://example.org/" + other],
    [{"sha256": known.upper()}, "https://example.org/" + other, {"sha256": known}],
    [{"sha256": 42}, {}, None, {"sha256": None}],
    None,
    [{"sha256": known}],
]
with tempfile.TemporaryDirectory() as tmp:
    release = pathlib.Path(tmp)
    data = release / "data"
    data.mkdir()
    (data / "cases.json").write_text("[]")
    (data / "review-pins.json").write_text("{}")
    cases = []
    database = release / "community.sqlite"
    with sqlite3.connect(database) as db:
        db.executescript("""
            CREATE TABLE entries(number INTEGER, created INTEGER, body TEXT, status TEXT);
            CREATE TABLE submitted(entry INTEGER);
            CREATE TABLE votes(entry INTEGER, decision INTEGER);
        """)
        for number, artifacts in enumerate(sources, 1):
            key = f"case-{number}"
            packet = {"sourceArtifacts": artifacts, "location": "Table 1", "evidenceUrl": "evidence.json"}
            cases.append({"caseId": key, "claimRevisionHash": revision, "doi": "10.1/example",
                          "slug": key, "aliases": [], "investigationPacket": packet})
            proof = release / "public" / "proof" / key / revision
            proof.mkdir(parents=True)
            (proof / "evidence.json").write_text(json.dumps({"claimRevisionHash": revision}))
            with zipfile.ZipFile(proof / "proof.zip", "w") as archive:
                archive.writestr("source.txt", "evidence")
            body = {"caseId": key, "claimRevisionHash": revision, "body": known if number == 5 else f"{known} {other}"}
            db.execute("INSERT INTO entries VALUES (?, 0, ?, 'published')", (number, json.dumps(body)))
            db.execute("INSERT INTO submitted VALUES (?)", (number,))
    (data / "ledger.json").write_text(json.dumps({"cases": cases}))
    output = subprocess.check_output([sys.executable, root / "ops/moderation-intake.py", release, database])
    rows = json.loads(output)["queue"]
    actual = [(r["number"], r["matchedSourceHashes"], r["otherHashes"], r["route"]) for r in rows]
    assert actual == [
        (1, 0, 2, "compare sources"),
        (2, 1, 1, "compare sources"),
        (3, 0, 2, "compare sources"),
        (4, 0, 2, "compare sources"),
        (5, 1, 0, "check evidence"),
    ], actual
