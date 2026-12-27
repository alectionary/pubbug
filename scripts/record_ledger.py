import hashlib
import json
import os
import re
import tempfile


def index(cases):
    records = {case["caseId"]: case for case in cases}
    if len(records) != len(cases):
        raise ValueError("Duplicate case IDs")
    return records


def summary(cases):
    papers = sum(c["type"] == "paper" for c in cases)
    stamped = sum(c.get("tiers", {}).get("stamped", False) for c in cases)
    return {
        "totalCases": len(cases),
        "paperCases": papers,
        "softwareCases": len(cases) - papers,
        **{
            f"p{i}Cases": sum(c["triage"]["priorityTier"] == f"P{i}" for c in cases)
            for i in range(4)
        },
        "withOpenScript": sum(
            c["proofStandard"]["openScript"]["present"] for c in cases
        ),
        "withExactCoordinates": sum(
            c["proofStandard"]["coordinates"]["present"] for c in cases
        ),
        "withStamps": stamped,
        "revisedCases": sum(c.get("revised", False) for c in cases),
        "unstampedCases": len(cases) - stamped,
        "driftedRevisionStamps": sum("stamp-drifted" in c["drift"] for c in cases),
    }


def refresh_metadata(old, incoming, proofs):
    key, rev = incoming["caseId"], incoming["claimRevisionHash"]
    if (
        not old
        or incoming["type"] != "paper"
        or any(
            old[k] != incoming[k]
            for k in ("caseId", "claimRevisionHash", "type", "doi", "publishedAt")
        )
    ):
        raise ValueError(
            "Metadata update requires an existing matching paper revision " + key
        )
    if not re.fullmatch("BSN-P-[A-F0-9]+", key) or not re.fullmatch(
        "[a-f0-9]{64}", rev
    ):
        raise ValueError("Invalid paper revision " + key)
    archive = proofs / key / rev / "proof.zip"
    with archive.open("rb") as f:
        digest = hashlib.sha256()
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
        if digest.hexdigest() != old["publication"]["sha256"]:
            raise ValueError("Archived bundle checksum mismatch " + key)
    proof = incoming["proofStandard"]
    triage = incoming["triage"]
    tiers = dict(old["tiers"], proofStandardComplete=proof["completeness"]["complete"])
    return dict(old, proofStandard=proof, triage=triage, tiers=tiers)


def write_ledger(path, records):
    records["summary"] = summary(records["cases"])
    temp = None
    try:
        with tempfile.NamedTemporaryFile(
            "w", dir=path.parent, encoding="utf-8", delete=False
        ) as out:
            temp = out.name
            json.dump(records, out, indent=2)
            out.write("\n")
            out.flush()
            os.fchmod(out.fileno(), 0o644)
            os.fsync(out.fileno())
        os.replace(temp, path)
        temp = None
    finally:
        if temp is not None:
            os.unlink(temp)
