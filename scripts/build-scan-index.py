#!/usr/bin/env python3
import argparse
import concurrent.futures
import csv
import glob
import gzip
import hashlib
import html
import json
import os
import re
import sqlite3
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

LATEST_VERSIONS = {
    "prng": "prng-v1.2",
    "image-forensics": "image-v2.1",
    "stat-consistency": "stats-v2.1",
    "source-data": "workbook-v4.4",
    "pdf-forensics": "pdf-v2.0",
    "abstract-math": "abstract-v1.0",
}

VERSION_RANK = {
    "prng-v1.0": 10,
    "prng-v1.1": 11,
    "prng-v1.2": 12,
    "image-v1.0": 10,
    "image-v2.0": 20,
    "image-v2.1": 21,
    "stats-v1.0": 10,
    "stats-v2.0": 20,
    "stats-v2.1": 21,
    "workbook-v4.0": 40,
    "workbook-v4.2": 42,
    "workbook-v4.3": 43,
    "workbook-v4.4": 44,
    "pdf-v1.0": 10,
    "pdf-v2.0": 20,
    "abstract-v1.0": 10,
}

PMC_RE = re.compile(r"PMC(\d{4,10})", re.I)
DOI_RE = re.compile(r"(10\.\d{4,9}/[^\s\"'<>]+)", re.I)
PMID_RE = re.compile(r"(?:PMID:)?(\d{5,9})$", re.I)


def clean_text(value):
    if not value:
        return ""
    text = html.unescape(re.sub(r"<[^>]+>", " ", str(value)))
    return " ".join(text.split()).strip()


def norm_doi(raw):
    if not raw:
        return ""
    s = str(raw).strip()
    s = re.sub(r"^https?://(?:dx\.)?doi\.org/", "", s, flags=re.I)
    s = re.sub(r"^doi:\s*", "", s, flags=re.I)
    s = s.rstrip(".,;)")
    m = DOI_RE.match(s)
    return m.group(1).lower() if m else ""


def norm_pmcid(raw):
    if not raw:
        return ""
    s = str(raw).strip()
    m = PMC_RE.search(s)
    if m:
        return "PMC" + m.group(1)
    m2 = re.search(r"/pmc/articles/(\d{4,10})", s, re.I)
    if m2:
        return "PMC" + m2.group(1)
    return ""


def norm_pmid(raw):
    if not raw:
        return ""
    s = str(raw).strip()
    m = PMID_RE.match(s)
    return m.group(1) if m else ""


def norm_year(raw):
    if raw is None or raw == "":
        return 0
    try:
        y = int(str(raw).strip()[:4])
        return y if 1800 <= y <= 2030 else 0
    except ValueError:
        return 0


def norm_int(raw):
    try:
        v = int(raw)
        return v if v > 0 else 0
    except (TypeError, ValueError):
        return 0


def sha256_str(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


class PaperMerger:
    def __init__(self):
        self.meta = {}
        self.alias = {}
        self.next_id = 1
        self.scans = {}
        self.flagged = set()
        self.runs = {}

    def _find_or_create(self, doi="", pmcid="", pmid=""):
        tokens = []
        if doi:
            tokens.append("doi:" + doi)
        if pmcid:
            tokens.append("pmc:" + pmcid.upper())
        if pmid:
            tokens.append("pmid:" + pmid)
        if not tokens:
            return None
        existing = []
        for t in tokens:
            if t in self.alias:
                cid = self.alias[t]
                if cid not in existing:
                    existing.append(cid)
        if not existing:
            cid = self.next_id
            self.next_id += 1
            self.meta[cid] = {
                "doi": doi,
                "pmcid": pmcid.upper() if pmcid else "",
                "pmid": pmid,
                "title": "",
                "journal": "",
                "year": 0,
                "citations": 0,
            }
            for t in tokens:
                self.alias[t] = cid
            return cid
        primary = existing[0]
        if len(existing) > 1:
            for other in existing[1:]:
                self._merge_ids(primary, other)
        rec = self.meta[primary]
        if doi and not rec["doi"]:
            rec["doi"] = doi
        if pmcid and not rec["pmcid"]:
            rec["pmcid"] = pmcid.upper()
        if pmid and not rec["pmid"]:
            rec["pmid"] = pmid
        for t in tokens:
            self.alias[t] = primary
        return primary

    def _merge_ids(self, keep, drop):
        if keep == drop or drop not in self.meta:
            return
        src = self.meta.pop(drop)
        dst = self.meta[keep]
        for field in ("doi", "pmcid", "pmid", "title", "journal"):
            if src[field] and not dst[field]:
                dst[field] = src[field]
            elif field == "title" and len(src[field]) > len(dst[field]):
                dst[field] = src[field]
        if src["year"] > dst["year"]:
            dst["year"] = src["year"]
        if src["citations"] > dst["citations"]:
            dst["citations"] = src["citations"]
        for t in ("doi:" + src["doi"], "pmc:" + src["pmcid"], "pmid:" + src["pmid"]):
            if not t.endswith(":"):
                self.alias[t] = keep
        drop_scans = self.scans.pop(drop, None)
        if drop_scans:
            dst_scans = self.scans.setdefault(keep, {})
            for suite_id, sc in drop_scans.items():
                self._store_scan(dst_scans, suite_id, sc)
        to_move = [pair for pair in self.flagged if pair[0] == drop]
        for pair in to_move:
            self.flagged.discard(pair)
            self.flagged.add((keep, pair[1]))

    def add_meta(self, doi="", pmcid="", pmid="", title="", journal="", year=0, citations=0):
        doi = norm_doi(doi)
        pmcid = norm_pmcid(pmcid)
        pmid = norm_pmid(pmid)
        cid = self._find_or_create(doi, pmcid, pmid)
        if cid is None:
            return None
        rec = self.meta[cid]
        t = clean_text(title)
        j = clean_text(journal)
        y = norm_year(year)
        c = norm_int(citations)
        if t and (not rec["title"] or len(t) > len(rec["title"])):
            rec["title"] = t
        if j and not rec["journal"]:
            rec["journal"] = j
        if y and not rec["year"]:
            rec["year"] = y
        if c > rec["citations"]:
            rec["citations"] = c
        return cid

    def flag(self, suite_id, doi="", pmcid="", pmid=""):
        doi = norm_doi(doi)
        pmcid = norm_pmcid(pmcid)
        pmid = norm_pmid(pmid)
        cid = self._find_or_create(doi, pmcid, pmid)
        if cid is not None:
            self.flagged.add((cid, suite_id))

    def _store_scan(self, target, suite_id, sc):
        prev = target.get(suite_id)
        if prev is None:
            target[suite_id] = sc
            return
        prev_rank = VERSION_RANK.get(prev["scanner_version"], 0)
        new_rank = VERSION_RANK.get(sc["scanner_version"], 0)
        if (new_rank, sc["scanned_at"], sc["items_checked"]) > (
            prev_rank,
            prev["scanned_at"],
            prev["items_checked"],
        ):
            target[suite_id] = sc

    def add_pass(
        self,
        suite_id,
        scanner_version,
        scanned_at,
        run_id,
        items_checked,
        items_unit,
        doi="",
        pmcid="",
        pmid="",
        code_hash="",
        details=None,
    ):
        doi = norm_doi(doi)
        pmcid = norm_pmcid(pmcid)
        pmid = norm_pmid(pmid)
        cid = self._find_or_create(doi, pmcid, pmid)
        if cid is None:
            return None
        sc = {
            "suite_id": suite_id,
            "scanner_version": scanner_version,
            "is_latest": 1 if scanner_version == LATEST_VERSIONS.get(suite_id) else 0,
            "scanned_at": scanned_at,
            "run_id": run_id,
            "code_hash": code_hash or "",
            "items_checked": int(items_checked),
            "items_unit": items_unit,
            "details": details or {},
        }
        self._store_scan(self.scans.setdefault(cid, {}), suite_id, sc)
        return cid

    def record_run(self, run_id, suite_id, scanner_version, code_hash, scanned_at, papers_scanned, papers_passed, items_checked, source_label, digest):
        self.runs[run_id] = {
            "run_id": run_id,
            "suite_id": suite_id,
            "scanner_version": scanner_version,
            "code_hash": code_hash or "",
            "scanned_at": scanned_at,
            "papers_scanned": int(papers_scanned),
            "papers_passed": int(papers_passed),
            "items_checked": int(items_checked),
            "source_label": source_label,
            "digest": digest,
        }


def load_manifest_metadata(merger, drive_root):
    manifests = [
        "manifests/nature_manifest_15k.jsonl",
        "manifests/nature_physchem_12k.jsonl",
        "manifests/pdf_vector_manifest_5k.jsonl",
        "manifests/pdf_direct_2k.jsonl.gz",
        "manifests/multipub_flagship_oa.jsonl.gz",
        "manifests/multipub_chem_mat_top350.jsonl.gz",
        "manifests/vaccine_high_impact_1215.jsonl.gz",
        "manifests/vaccine_wave1_fig_rest_1215.jsonl.gz",
        "manifests/vaccine_wave2_immunology_1215.jsonl.gz",
        "blot-hunt-4k/manifest_4k.jsonl",
        "blot-hunt-4k/manifest_papermill_3k.jsonl",
        "blot-wave2/manifest_blot_wave2.jsonl",
        "blot-wave3/manifest_r3_remaining.jsonl",
        "blot-wave3/manifest_r3_rem2.jsonl",
        "blot-wave3-colab/manifest_wave3_colab.jsonl",
        "image-wave1/manifest.jsonl",
        "image-wave1/manifest_wetlab.jsonl",
    ]
    count = 0
    for rel in manifests:
        fp = drive_root / rel
        if not fp.exists():
            continue
        opener = gzip.open if fp.suffix == ".gz" else open
        with opener(fp, "rt", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                merger.add_meta(
                    doi=row.get("doi", ""),
                    pmcid=row.get("pmcid", ""),
                    pmid=row.get("pmid", ""),
                    title=row.get("title", ""),
                    journal=row.get("journal", ""),
                    year=row.get("year", 0),
                    citations=row.get("citations", 0),
                )
                count += 1
    print(f"Loaded {count} manifest metadata rows", flush=True)


def load_claims_metadata(merger, state_root):
    p = state_root / "observatory" / "claims.sqlite"
    if not p.exists():
        return
    db = sqlite3.connect(p.resolve().as_uri() + "?mode=ro", uri=True)
    count = 0
    for work, meta_raw in db.execute("SELECT work, meta FROM records"):
        pmcid = norm_pmcid(work)
        if not pmcid:
            continue
        try:
            meta = json.loads(meta_raw) if meta_raw else {}
        except json.JSONDecodeError:
            meta = {}
        merger.add_meta(
            doi=meta.get("doi", ""),
            pmcid=pmcid,
            pmid=meta.get("pmid", ""),
            title=meta.get("title", ""),
            journal=meta.get("journal", ""),
            year=meta.get("year", 0),
            citations=meta.get("cited", 0),
        )
        count += 1
    db.close()
    print(f"Loaded {count} claims.sqlite metadata rows", flush=True)


def load_published_case_exclusions(merger, repo_root):
    group_to_suites = {
        "Figures": ["image-forensics", "pdf-forensics"],
        "Data": ["prng", "source-data"],
        "Statistics": ["stat-consistency", "abstract-math"],
        "Methods": ["stat-consistency"],
        "Community": ["stat-consistency", "image-forensics", "source-data", "prng"],
    }
    ledger_path = repo_root / "data" / "ledger.json"
    if ledger_path.exists():
        ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
        for c in ledger.get("cases", []):
            suites = group_to_suites.get(c.get("group", ""), ["stat-consistency"])
            works = [c] + list(c.get("works") or [])
            for w in works:
                for sid in suites:
                    merger.flag(sid, doi=w.get("doi", ""), pmcid=w.get("pmcid", ""), pmid=w.get("pmid", ""))
    obs_path = repo_root / "data" / "paper-observations.json"
    if obs_path.exists():
        data = json.loads(obs_path.read_text(encoding="utf-8"))
        papers = data.get("papers", data) if isinstance(data, dict) else data
        if isinstance(papers, list):
            for p in papers:
                for sid in ("stat-consistency", "abstract-math", "source-data", "prng"):
                    merger.flag(sid, doi=p.get("doi", ""), pmcid=p.get("pmcid", ""), pmid=p.get("pmid", ""))
    wb_path = repo_root / "data" / "workbook-observations.json"
    if wb_path.exists():
        data = json.loads(wb_path.read_text(encoding="utf-8"))
        papers = data.get("papers", data) if isinstance(data, dict) else data
        if isinstance(papers, list):
            for p in papers:
                for sid in ("source-data", "prng"):
                    merger.flag(sid, doi=p.get("doi", ""), pmcid=p.get("pmcid", ""), pmid=p.get("pmid", ""))


def ingest_paper_checks(merger, repo_root):
    p = repo_root / "data" / "paper-checks.jsonl"
    if not p.exists():
        return
    abstract_passed = 0
    abstract_items = 0
    panel_passed = 0
    panel_items = 0
    obs_passed = 0
    obs_items = 0
    digest = sha256_str(p.read_text(encoding="utf-8"))
    with p.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            doi = row.get("doi", "")
            pmcid = row.get("pmcid", "")
            pmid = row.get("pmid", "")
            merger.add_meta(
                doi=doi,
                pmcid=pmcid,
                pmid=pmid,
                title=row.get("title", ""),
                journal=row.get("journal", ""),
                year=row.get("year", 0),
            )
            matches = row.get("matches") or []
            if matches:
                merger.add_pass(
                    suite_id="abstract-math",
                    scanner_version="abstract-v1.0",
                    scanned_at="2026-12-20",
                    run_id="pubbug-abstract-2026-12-20",
                    items_checked=len(matches),
                    items_unit="calculations",
                    doi=doi,
                    pmcid=pmcid,
                    pmid=pmid,
                    code_hash=row.get("digest", "")[:16],
                    details={
                        "labels": sorted({m.get("label", "") for m in matches if m.get("label")}),
                        "sample": matches[:3],
                        "notice": bool(row.get("notice")),
                    },
                )
                abstract_passed += 1
                abstract_items += len(matches)
            source = row.get("source", "")
            tables = int(row.get("tables") or 0)
            if source == "panel":
                merger.add_pass(
                    suite_id="stat-consistency",
                    scanner_version="stats-v1.0",
                    scanned_at=row.get("date") or "2026-12-15",
                    run_id="bunsen-panel-2026-12-15",
                    items_checked=max(1, tables),
                    items_unit="tables" if tables else "article",
                    doi=doi,
                    pmcid=pmcid,
                    pmid=pmid,
                    details={"tables": tables, "detectors": 7 if tables else 1},
                )
                panel_passed += 1
                panel_items += max(1, tables)
            elif source == "observatory":
                merger.add_pass(
                    suite_id="stat-consistency",
                    scanner_version="stats-v2.0",
                    scanned_at=row.get("date") or "2026-12-18",
                    run_id="bunsen-observatory-2026-12-18",
                    items_checked=max(1, tables),
                    items_unit="tables" if tables else "article",
                    doi=doi,
                    pmcid=pmcid,
                    pmid=pmid,
                    details={"tables": tables, "detectors": 7 if tables else 1},
                )
                obs_passed += 1
                obs_items += max(1, tables)
    merger.record_run(
        "pubbug-abstract-2026-12-20",
        "abstract-math",
        "abstract-v1.0",
        "",
        "2026-12-20",
        abstract_passed,
        abstract_passed,
        abstract_items,
        "PubBug abstract verification",
        digest[:16],
    )
    if panel_passed:
        merger.record_run(
            "bunsen-panel-2026-12-15",
            "stat-consistency",
            "stats-v1.0",
            "",
            "2026-12-15",
            panel_passed,
            panel_passed,
            panel_items,
            "Cross-journal XML & table panel",
            digest[:16],
        )
    if obs_passed:
        merger.record_run(
            "bunsen-observatory-2026-12-18",
            "stat-consistency",
            "stats-v2.0",
            "",
            "2026-12-18",
            obs_passed,
            obs_passed,
            obs_items,
            "Bunsen literature observatory",
            digest[:16],
        )
    print(f"Ingested paper-checks.jsonl: abstract={abstract_passed}, panel={panel_passed}, obs={obs_passed}", flush=True)


def ingest_observatory(merger, state_root):
    p = state_root / "observatory" / "index.sqlite"
    if not p.exists():
        return
    db = sqlite3.connect(p.resolve().as_uri() + "?mode=ro", uri=True)
    searches = {}
    for sid, created, cfg_raw, targets in db.execute("SELECT id, created, config, targets FROM search"):
        try:
            cfg = json.loads(cfg_raw) if cfg_raw else {}
        except json.JSONDecodeError:
            cfg = {}
        searches[sid] = {
            "date": str(created or "")[:10] or "2026-12-20",
            "version": str(cfg.get("version") or "")[:12],
            "targets": int(targets or 0),
        }
    attempts_by_key = {}
    for run, pmc, det, state in db.execute("SELECT run, pmc, detector, state FROM attempt"):
        attempts_by_key.setdefault((run, pmc), []).append((det, state))
    run_stats = {}
    for run, pmc, snapshot, status, tables, errors_raw in db.execute(
        "SELECT run, pmc, snapshot, status, tables, errors FROM receipt"
    ):
        pmcid = norm_pmcid(pmc)
        if not pmcid:
            continue
        att = attempts_by_key.get((run, pmc), [])
        rs = run_stats.setdefault(run, {"scanned": 0, "passed": 0, "items": 0})
        rs["scanned"] += 1
        flagged_dets = [d for d, s in att if s == "flagged"]
        clear_dets = sorted({d for d, s in att if s == "clear"})
        try:
            errs = json.loads(errors_raw) if errors_raw else []
        except json.JSONDecodeError:
            errs = ["parse"]
        if flagged_dets:
            merger.flag("stat-consistency", pmcid=pmcid)
            continue
        if not snapshot or errs or not clear_dets:
            continue
        info = searches.get(run, {"date": "2026-12-20", "version": ""})
        tcount = int(tables or 0)
        merger.add_pass(
            suite_id="stat-consistency",
            scanner_version="stats-v2.0",
            scanned_at=info["date"],
            run_id="obs-" + run[:10],
            items_checked=len(clear_dets),
            items_unit="detectors",
            pmcid=pmcid,
            code_hash=info["version"],
            details={"tables": tcount, "detectors": clear_dets[:10], "detectorCount": len(clear_dets)},
        )
        rs["passed"] += 1
        rs["items"] += len(clear_dets)
    for run, rs in run_stats.items():
        if rs["passed"] == 0:
            continue
        info = searches.get(run, {"date": "2026-12-20", "version": ""})
        merger.record_run(
            "obs-" + run[:10],
            "stat-consistency",
            "stats-v2.0",
            info["version"],
            info["date"],
            rs["scanned"],
            rs["passed"],
            rs["items"],
            "Bunsen daily observatory",
            run[:16],
        )
    db.close()
    print(f"Ingested observatory index.sqlite: {sum(r['passed'] for r in run_stats.values())} passes", flush=True)


def ingest_observations(merger, state_root):
    obs_dir = state_root / "observations"
    if not obs_dir.is_dir():
        return
    total_passed = 0
    for scan_path in sorted(obs_dir.glob("2026-*/scan.jsonl")):
        wave = scan_path.parent.name
        date = wave[:10]
        scanned = 0
        passed = 0
        items = 0
        with scan_path.open(encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                pmcid = norm_pmcid(rec.get("uid", ""))
                if not pmcid:
                    continue
                scanned += 1
                state = rec.get("state", "")
                checked = int(rec.get("checked") or 0)
                if state in ("candidate", "flagged"):
                    merger.flag("stat-consistency", pmcid=pmcid)
                elif state == "clear" and checked > 0:
                    merger.add_pass(
                        suite_id="stat-consistency",
                        scanner_version="stats-v2.1",
                        scanned_at=date,
                        run_id="obs-wave-" + wave,
                        items_checked=checked,
                        items_unit="checks",
                        pmcid=pmcid,
                        details={"wave": wave, "checks": checked},
                    )
                    passed += 1
                    items += checked
        if passed:
            merger.record_run(
                "obs-wave-" + wave,
                "stat-consistency",
                "stats-v2.1",
                "",
                date,
                scanned,
                passed,
                items,
                f"Bunsen statistical sweep ({wave})",
                sha256_str(f"{wave}:{scanned}:{passed}:{items}")[:16],
            )
            total_passed += passed
    print(f"Ingested local observations waves: {total_passed} passes", flush=True)


def ingest_rng_waves(merger, drive_root):
    rng_dir = drive_root / "rng-dec24"
    if not rng_dir.is_dir():
        return
    wave_meta = {
        "citedcpu": ("prng-v1.0", "2026-12-24", "High-citation PMC PRNG sweep"),
        "recent": ("prng-v1.0", "2026-12-24", "Recent OA PMC PRNG sweep"),
        "enriched": ("prng-v1.1", "2026-12-24", "Enriched multi-panel PRNG sweep"),
        "lastfresh": ("prng-v1.2", "2026-12-25", "Fresh OA PRNG + order-run sweep"),
        "naturemore": ("prng-v1.2", "2026-12-25", "Nature/Springer PRNG + order-run sweep"),
        "nextmix": ("prng-v1.2", "2026-12-25", "Mixed OA workbook PRNG + order-run sweep"),
        "continue25": ("prng-v1.2", "2026-12-25", "Dec 25 workbook PRNG + order-run sweep"),
    }
    total_passed = 0
    for sub, (version, date, label) in wave_meta.items():
        sp = rng_dir / sub
        if not sp.is_dir():
            continue
        parts = sorted(sp.glob("part-*.json"))
        scanned = 0
        passed = 0
        items = 0
        code_hash = ""
        families_count = 16
        seeds_count = 97
        for part in parts:
            try:
                d = json.loads(part.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if d.get("code_hash") and not code_hash:
                code_hash = str(d["code_hash"])[:12]
            if isinstance(d.get("families"), list):
                families_count = len(d["families"])
            if isinstance(d.get("seeds"), list):
                seeds_count = len(d["seeds"])
            hit_ids = set()
            for h in d.get("hits") or []:
                hp = norm_pmcid(h.get("pmcid", ""))
                hd = norm_doi(h.get("doi", ""))
                if hp:
                    hit_ids.add(hp)
                    merger.flag("prng", pmcid=hp, doi=hd)
                elif hd:
                    hit_ids.add(hd)
                    merger.flag("prng", doi=hd)
            for rec in d.get("records") or []:
                pmcid = norm_pmcid(rec.get("pmcid", ""))
                doi = norm_doi(rec.get("doi", ""))
                if not pmcid and not doi:
                    continue
                scanned += 1
                if (pmcid and pmcid in hit_ids) or (doi and doi in hit_ids):
                    merger.flag("prng", doi=doi, pmcid=pmcid)
                    continue
                formulas = rec.get("formulas") or []
                formula_count = int(rec.get("formula_count") or 0)
                order_runs = rec.get("order_runs") or []
                files = rec.get("files") or []
                file_flags = any(isinstance(fi, list) and len(fi) >= 5 and fi[4] for fi in files)
                if formulas or formula_count > 0 or order_runs or file_flags:
                    merger.flag("prng", doi=doi, pmcid=pmcid)
                    continue
                if rec.get("errors"):
                    continue
                tested = int(rec.get("tested") or 0)
                if tested <= 0:
                    continue
                merger.add_pass(
                    suite_id="prng",
                    scanner_version=version,
                    scanned_at=date,
                    run_id="rng-" + sub,
                    items_checked=tested,
                    items_unit="series",
                    doi=doi,
                    pmcid=pmcid,
                    code_hash=code_hash,
                    details={
                        "files": len(files),
                        "tables": int(rec.get("tables") or 0),
                        "families": families_count,
                        "seeds": seeds_count,
                    },
                )
                passed += 1
                items += tested
        if passed:
            merger.record_run(
                "rng-" + sub,
                "prng",
                version,
                code_hash,
                date,
                scanned,
                passed,
                items,
                label,
                sha256_str(f"rng:{sub}:{scanned}:{passed}:{items}:{code_hash}")[:16],
            )
            total_passed += passed
            print(f"  rng/{sub} ({version}): scanned={scanned}, passed={passed}, series={items}", flush=True)
    print(f"Ingested RNG waves: {total_passed} passes", flush=True)


def ingest_image_waves(merger, drive_root):
    waves = [
        ("image-wave1", "image-v1.0", "2026-12-25", "Wet-lab figure duplication sweep", ["image-wave1/checkpoints/scanned.jsonl"]),
        ("blot-hunt-4k", "image-v2.0", "2026-12-25", "Western blot & figure integrity sweep", glob.glob(str(drive_root / "blot-hunt-4k" / "**" / "shard_*.log"), recursive=True)),
        ("blot-wave3", "image-v2.1", "2026-12-25", "Hardened Western blot & splice-seam sweep", glob.glob(str(drive_root / "blot-wave3" / "shard_*.log")) + glob.glob(str(drive_root / "blot-wave3-colab" / "shard_*.log"))),
    ]
    total_passed = 0
    for run_id, version, date, label, raw_paths in waves:
        paths = []
        for p in sorted(raw_paths):
            fp = Path(p) if os.path.isabs(p) else drive_root / p
            if fp.exists():
                paths.append(fp)
        scanned = 0
        passed = 0
        items = 0
        for fp in paths:
            with fp.open(encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if fp.suffix == ".log":
                        if "@@SCAN@@" not in line:
                            continue
                        line = line.split("@@SCAN@@", 1)[1].strip()
                    else:
                        line = line.strip()
                    if not line:
                        continue
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    doi = norm_doi(rec.get("doi", ""))
                    pmcid = norm_pmcid(rec.get("pmcid", ""))
                    pmid = norm_pmid(rec.get("pmid", ""))
                    if not doi and not pmcid:
                        continue
                    merger.add_meta(
                        doi=doi,
                        pmcid=pmcid,
                        pmid=pmid,
                        title=rec.get("title", ""),
                        journal=rec.get("journal", ""),
                        year=rec.get("year", 0),
                        citations=rec.get("citations", 0),
                    )
                    scanned += 1
                    findings = int(rec.get("findings_count") or 0)
                    high_conf = int(rec.get("high_conf_count") or 0)
                    bad_sci = int(rec.get("bad_science_count") or 0)
                    figs = int(rec.get("figs_loaded") or 0)
                    panels = int(rec.get("panels_total") or 0)
                    if findings > 0 or high_conf > 0 or bad_sci > 0:
                        merger.flag("image-forensics", doi=doi, pmcid=pmcid, pmid=pmid)
                        continue
                    if rec.get("errors") or figs <= 0:
                        continue
                    merger.add_pass(
                        suite_id="image-forensics",
                        scanner_version=version,
                        scanned_at=date,
                        run_id="img-" + run_id,
                        items_checked=figs,
                        items_unit="figures",
                        doi=doi,
                        pmcid=pmcid,
                        pmid=pmid,
                        details={"figures": figs, "panels": panels, "cohort": rec.get("cohort", "")},
                    )
                    passed += 1
                    items += figs
        if passed:
            merger.record_run(
                "img-" + run_id,
                "image-forensics",
                version,
                "",
                date,
                scanned,
                passed,
                items,
                label,
                sha256_str(f"img:{run_id}:{scanned}:{passed}:{items}")[:16],
            )
            total_passed += passed
            print(f"  image/{run_id} ({version}): scanned={scanned}, passed={passed}, figures={items}", flush=True)
    print(f"Ingested image waves: {total_passed} passes", flush=True)


def load_hit_keys(path):
    keys = set()
    if not path.exists():
        return keys
    with path.open(encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            for field in ("doi", "key", "id"):
                d = norm_doi(rec.get(field, ""))
                if d:
                    keys.add(d)
            for field in ("pmcid", "id", "key"):
                p = norm_pmcid(rec.get(field, ""))
                if p:
                    keys.add(p)
    return keys


def ingest_workbook_waves(merger, drive_root):
    waves = [
        ("mega-drop1", "workbook-v4.0", "2026-12-14", "Nature/Springer source-data sweep v4.0", "mega-drop1/scanned.jsonl", "mega-drop1/verified_hits.jsonl"),
        ("mega-drop1-v42", "workbook-v4.2", "2026-12-15", "Nature/Springer source-data sweep v4.2", "mega-drop1-v42/scanned.jsonl", "mega-drop1-v42/verified_hits.jsonl"),
        ("mega-drop1-v43", "workbook-v4.3", "2026-12-15", "Nature/Springer source-data sweep v4.3", "mega-drop1-v43/scanned.jsonl", "mega-drop1-v43/verified_hits.jsonl"),
        ("physchem-v43", "workbook-v4.3", "2026-12-15", "Physical sciences & chemistry source-data sweep", "physchem-v43/scanned.jsonl", "physchem-v43/verified_hits.jsonl"),
        ("vaccine-excel-w1", "workbook-v4.3", "2026-12-15", "Vaccine & immunology workbook sweep w1", "vaccine-hunt-1215/excel/scanned.jsonl", "vaccine-hunt-1215/excel/verified_hits.jsonl"),
        ("vaccine-excel-w2", "workbook-v4.3", "2026-12-15", "Vaccine & immunology workbook sweep w2", "vaccine-hunt-1215/wave2/excel/scanned.jsonl", "vaccine-hunt-1215/wave2/excel/verified_hits.jsonl"),
        ("mega-drop1-v44", "workbook-v4.4", "2026-12-15", "Nature/Springer source-data sweep v4.4", "mega-drop1-v44/scanned.jsonl", "mega-drop1-v44/verified_hits.jsonl"),
    ]
    total_passed = 0
    for run_id, version, date, label, scan_rel, hit_rel in waves:
        scan_fp = drive_root / scan_rel
        if not scan_fp.exists():
            continue
        hit_keys = load_hit_keys(drive_root / hit_rel)
        for hk in hit_keys:
            if hk.startswith("PMC"):
                merger.flag("source-data", pmcid=hk)
            else:
                merger.flag("source-data", doi=hk)
        scanned = 0
        passed = 0
        with scan_fp.open(encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                raw_id = rec.get("doi") or rec.get("key") or ""
                doi = norm_doi(raw_id)
                pmcid = norm_pmcid(rec.get("pmcid") or raw_id)
                if not doi and not pmcid:
                    continue
                scanned += 1
                if (doi and doi in hit_keys) or (pmcid and pmcid in hit_keys):
                    merger.flag("source-data", doi=doi, pmcid=pmcid)
                    continue
                if rec.get("has_sd") is not True:
                    continue
                merger.add_pass(
                    suite_id="source-data",
                    scanner_version=version,
                    scanned_at=date,
                    run_id="wb-" + run_id,
                    items_checked=1,
                    items_unit="source data",
                    doi=doi,
                    pmcid=pmcid,
                    details={"wave": run_id},
                )
                passed += 1
        if passed:
            merger.record_run(
                "wb-" + run_id,
                "source-data",
                version,
                "",
                date,
                scanned,
                passed,
                passed,
                label,
                sha256_str(f"wb:{run_id}:{scanned}:{passed}")[:16],
            )
            total_passed += passed
            print(f"  workbook/{run_id} ({version}): scanned={scanned}, passed={passed}", flush=True)
    print(f"Ingested workbook waves: {total_passed} passes", flush=True)


def ingest_pdf_waves(merger, drive_root):
    waves = [
        ("pdf-direct-2k-v2", "pdf-v1.0", "2026-12-15", "Direct PDF figure & text forensics", "pdf-direct-2k-v2/scanned.jsonl", "pdf-direct-2k-v2/verified_hits.jsonl"),
        ("pdf-vector-5k-drop1", "pdf-v2.0", "2026-12-15", "Vector plot & PDF geometry sweep", "pdf-vector-5k-drop1/scanned.jsonl", "pdf-vector-5k-drop1/verified_hits.jsonl"),
        ("multipub-pdf-drop1", "pdf-v2.0", "2026-12-15", "Multi-publisher OA PDF forensics", "multipub-pdf-drop1/scanned.jsonl", "multipub-pdf-drop1/verified_hits.jsonl"),
        ("multipub-flagship-drop2", "pdf-v2.0", "2026-12-15", "Flagship OA PDF forensics", "multipub-flagship-drop2/scanned.jsonl", "multipub-flagship-drop2/verified_hits.jsonl"),
        ("multipub-chem-mat-top350", "pdf-v2.0", "2026-12-15", "Chemistry & materials PDF forensics", "multipub-chem-mat-top350/scanned.jsonl", "multipub-chem-mat-top350/verified_hits.jsonl"),
    ]
    total_passed = 0
    for run_id, version, date, label, scan_rel, hit_rel in waves:
        scan_fp = drive_root / scan_rel
        if not scan_fp.exists():
            continue
        hit_keys = load_hit_keys(drive_root / hit_rel)
        for hk in hit_keys:
            if hk.startswith("PMC"):
                merger.flag("pdf-forensics", pmcid=hk)
            else:
                merger.flag("pdf-forensics", doi=hk)
        scanned = 0
        passed = 0
        with scan_fp.open(encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                raw_id = rec.get("id") or rec.get("doi") or rec.get("pmcid") or ""
                doi = norm_doi(rec.get("doi") or raw_id)
                pmcid = norm_pmcid(rec.get("pmcid") or raw_id)
                if not doi and not pmcid:
                    continue
                scanned += 1
                if (doi and doi in hit_keys) or (pmcid and pmcid in hit_keys):
                    merger.flag("pdf-forensics", doi=doi, pmcid=pmcid)
                    continue
                if rec.get("has_pdf") is not True or rec.get("status") != "ok":
                    continue
                merger.add_pass(
                    suite_id="pdf-forensics",
                    scanner_version=version,
                    scanned_at=date,
                    run_id="pdf-" + run_id,
                    items_checked=1,
                    items_unit="PDF",
                    doi=doi,
                    pmcid=pmcid,
                    details={"wave": run_id},
                )
                passed += 1
        if passed:
            merger.record_run(
                "pdf-" + run_id,
                "pdf-forensics",
                version,
                "",
                date,
                scanned,
                passed,
                passed,
                label,
                sha256_str(f"pdf:{run_id}:{scanned}:{passed}")[:16],
            )
            total_passed += passed
            print(f"  pdf/{run_id} ({version}): scanned={scanned}, passed={passed}", flush=True)
    print(f"Ingested PDF waves: {total_passed} passes", flush=True)


def fetch_epmc_batch(pmcids):
    query = " OR ".join("PMCID:" + p for p in pmcids)
    body = urllib.parse.urlencode(
        {"query": query, "format": "json", "resultType": "lite", "pageSize": str(len(pmcids) + 50)}
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://www.ebi.ac.uk/europepmc/webservices/rest/searchPOST",
        data=body,
        headers={
            "User-Agent": "PubBug-ScanIndex/1.0 (https://pubbug.org)",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read())
            out = {}
            for item in data.get("resultList", {}).get("result", []):
                pmcid = norm_pmcid(item.get("pmcid", ""))
                if not pmcid:
                    continue
                out[pmcid] = {
                    "doi": norm_doi(item.get("doi", "")),
                    "pmid": norm_pmid(item.get("pmid") or (item.get("id") if item.get("source") == "MED" else "")),
                    "pmcid": pmcid,
                    "title": clean_text(item.get("title", "")),
                    "journal": clean_text(item.get("journalTitle", "")),
                    "year": norm_year(item.get("pubYear", 0)),
                    "citations": norm_int(item.get("citedByCount", 0)),
                }
            return out
        except Exception:
            time.sleep(1.0 * (attempt + 1))
    return {}


def enrich_metadata(merger, cache_path, max_fetch=60000):
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cdb = sqlite3.connect(cache_path)
    cdb.execute(
        """CREATE TABLE IF NOT EXISTS meta_cache (
            pmcid TEXT PRIMARY KEY,
            doi TEXT NOT NULL DEFAULT '',
            pmid TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL DEFAULT '',
            journal TEXT NOT NULL DEFAULT '',
            year INTEGER NOT NULL DEFAULT 0,
            citations INTEGER NOT NULL DEFAULT 0
        )"""
    )
    cached = {}
    for row in cdb.execute("SELECT pmcid, doi, pmid, title, journal, year, citations FROM meta_cache"):
        cached[row[0]] = {
            "doi": row[1],
            "pmid": row[2],
            "title": row[3],
            "journal": row[4],
            "year": row[5],
            "citations": row[6],
        }
    need_pmcs = []
    seen_need = set()
    for cid, scans in list(merger.scans.items()):
        clean_scans = {k: v for k, v in scans.items() if (cid, k) not in merger.flagged}
        if not clean_scans:
            continue
        rec = merger.meta[cid]
        pmc = rec["pmcid"]
        if pmc and pmc in cached:
            c = cached[pmc]
            merger.add_meta(
                doi=c["doi"],
                pmcid=pmc,
                pmid=c["pmid"],
                title=c["title"],
                journal=c["journal"],
                year=c["year"],
                citations=c["citations"],
            )
            continue
        if pmc and (not rec["title"] or not rec["journal"]) and pmc not in seen_need:
            seen_need.add(pmc)
            need_pmcs.append(pmc)
    need_pmcs = need_pmcs[:max_fetch]
    print(f"Metadata enrichment: {len(cached)} cached, {len(need_pmcs)} PMC IDs to fetch from Europe PMC", flush=True)
    if not need_pmcs:
        cdb.close()
        return
    batches = [need_pmcs[i : i + 100] for i in range(0, len(need_pmcs), 100)]
    fetched_total = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(fetch_epmc_batch, b): b for b in batches}
        done = 0
        for fut in concurrent.futures.as_completed(futures):
            batch = futures[fut]
            res = fut.result()
            rows_to_insert = []
            for pmc in batch:
                info = res.get(pmc)
                if info:
                    rows_to_insert.append(
                        (pmc, info["doi"], info["pmid"], info["title"], info["journal"], info["year"], info["citations"])
                    )
                    merger.add_meta(
                        doi=info["doi"],
                        pmcid=pmc,
                        pmid=info["pmid"],
                        title=info["title"],
                        journal=info["journal"],
                        year=info["year"],
                        citations=info["citations"],
                    )
                    fetched_total += 1
                else:
                    rows_to_insert.append((pmc, "", "", "", "", 0, 0))
            cdb.executemany(
                "INSERT OR REPLACE INTO meta_cache(pmcid, doi, pmid, title, journal, year, citations) VALUES(?,?,?,?,?,?,?)",
                rows_to_insert,
            )
            done += 1
            if done % 25 == 0 or done == len(batches):
                cdb.commit()
                print(f"  enriched {done}/{len(batches)} batches ({fetched_total} matched)", flush=True)
    cdb.commit()
    cdb.close()


def write_database(merger, out_path, require_title=True):
    tmp_path = out_path.with_suffix(".sqlite.tmp")
    if tmp_path.exists():
        tmp_path.unlink()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(tmp_path)
    db.executescript(
        """
        PRAGMA journal_mode=DELETE;
        PRAGMA synchronous=OFF;
        CREATE TABLE meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE scan_runs (
            run_id TEXT PRIMARY KEY,
            suite_id TEXT NOT NULL,
            scanner_version TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            scanned_at TEXT NOT NULL,
            papers_scanned INTEGER NOT NULL,
            papers_passed INTEGER NOT NULL,
            items_checked INTEGER NOT NULL,
            source_label TEXT NOT NULL,
            digest TEXT NOT NULL
        );
        CREATE TABLE papers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            paper_key TEXT NOT NULL UNIQUE,
            doi TEXT NOT NULL DEFAULT '',
            pmid TEXT NOT NULL DEFAULT '',
            pmcid TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL DEFAULT '',
            journal TEXT NOT NULL DEFAULT '',
            year INTEGER NOT NULL DEFAULT 0,
            citations INTEGER NOT NULL DEFAULT 0,
            passed_suites_count INTEGER NOT NULL DEFAULT 0,
            latest_suites_count INTEGER NOT NULL DEFAULT 0,
            outdated_suites_count INTEGER NOT NULL DEFAULT 0,
            total_items_checked INTEGER NOT NULL DEFAULT 0,
            last_scanned_at TEXT NOT NULL DEFAULT '',
            suite_ids TEXT NOT NULL DEFAULT '',
            scans_json TEXT NOT NULL DEFAULT '[]'
        );
        CREATE TABLE paper_scans (
            paper_key TEXT NOT NULL,
            suite_id TEXT NOT NULL,
            scanner_version TEXT NOT NULL,
            is_latest INTEGER NOT NULL DEFAULT 0,
            scanned_at TEXT NOT NULL,
            run_id TEXT NOT NULL,
            code_hash TEXT NOT NULL DEFAULT '',
            items_checked INTEGER NOT NULL DEFAULT 0,
            items_unit TEXT NOT NULL DEFAULT 'items',
            details_json TEXT NOT NULL DEFAULT '{}',
            PRIMARY KEY (paper_key, suite_id)
        );
        """
    )

    by_suite = {
        sid: {"passedCount": 0, "latestCount": 0, "outdatedCount": 0, "itemsChecked": 0, "runsCount": 0}
        for sid in LATEST_VERSIONS
    }
    for run in merger.runs.values():
        db.execute(
            "INSERT INTO scan_runs VALUES(?,?,?,?,?,?,?,?,?,?)",
            (
                run["run_id"],
                run["suite_id"],
                run["scanner_version"],
                run["code_hash"],
                run["scanned_at"],
                run["papers_scanned"],
                run["papers_passed"],
                run["items_checked"],
                run["source_label"],
                run["digest"],
            ),
        )
        if run["suite_id"] in by_suite:
            by_suite[run["suite_id"]]["runsCount"] += 1

    seen_keys = set()
    paper_rows = []
    scan_rows = []
    total_papers = 0
    total_suite_passes = 0
    multi_suite_papers = 0
    all_latest_papers = 0
    outdated_papers = 0
    skipped_no_title = 0

    for cid, raw_scans in merger.scans.items():
        clean_scans = [
            sc for suite_id, sc in sorted(raw_scans.items()) if (cid, suite_id) not in merger.flagged
        ]
        if not clean_scans:
            continue
        rec = merger.meta[cid]
        doi = rec["doi"]
        pmcid = rec["pmcid"]
        pmid = rec["pmid"]
        paper_key = doi or pmcid or ("PMID:" + pmid if pmid else "")
        if not paper_key or paper_key in seen_keys:
            continue
        title = rec["title"]
        if require_title and not title:
            skipped_no_title += 1
            continue
        seen_keys.add(paper_key)
        clean_scans.sort(key=lambda s: (-s["is_latest"], s["suite_id"]))
        passed_count = len(clean_scans)
        latest_count = sum(1 for s in clean_scans if s["is_latest"])
        outdated_count = passed_count - latest_count
        total_items = sum(s["items_checked"] for s in clean_scans)
        last_scanned = max(s["scanned_at"] for s in clean_scans)
        suite_ids_csv = ",".join(s["suite_id"] for s in clean_scans)
        compact_scans = [
            {
                "suiteId": s["suite_id"],
                "version": s["scanner_version"],
                "isLatest": bool(s["is_latest"]),
                "scannedAt": s["scanned_at"],
                "runId": s["run_id"],
                "codeHash": s["code_hash"],
                "itemsChecked": s["items_checked"],
                "itemsUnit": s["items_unit"],
                "details": s["details"],
            }
            for s in clean_scans
        ]
        paper_rows.append(
            (
                paper_key,
                doi,
                pmid,
                pmcid,
                title or paper_key,
                rec["journal"],
                rec["year"],
                rec["citations"],
                passed_count,
                latest_count,
                outdated_count,
                total_items,
                last_scanned,
                suite_ids_csv,
                json.dumps(compact_scans, separators=(",", ":"), ensure_ascii=False),
            )
        )
        for s in clean_scans:
            scan_rows.append(
                (
                    paper_key,
                    s["suite_id"],
                    s["scanner_version"],
                    s["is_latest"],
                    s["scanned_at"],
                    s["run_id"],
                    s["code_hash"],
                    s["items_checked"],
                    s["items_unit"],
                    json.dumps(s["details"], separators=(",", ":"), ensure_ascii=False),
                )
            )
            st = by_suite[s["suite_id"]]
            st["passedCount"] += 1
            if s["is_latest"]:
                st["latestCount"] += 1
            else:
                st["outdatedCount"] += 1
            st["itemsChecked"] += s["items_checked"]

        total_papers += 1
        total_suite_passes += passed_count
        if passed_count >= 2:
            multi_suite_papers += 1
        if outdated_count == 0:
            all_latest_papers += 1
        else:
            outdated_papers += 1

    db.executemany(
        """INSERT INTO papers(
            paper_key, doi, pmid, pmcid, title, journal, year, citations,
            passed_suites_count, latest_suites_count, outdated_suites_count,
            total_items_checked, last_scanned_at, suite_ids, scans_json
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        paper_rows,
    )
    db.executemany(
        """INSERT INTO paper_scans(
            paper_key, suite_id, scanner_version, is_latest, scanned_at,
            run_id, code_hash, items_checked, items_unit, details_json
        ) VALUES(?,?,?,?,?,?,?,?,?,?)""",
        scan_rows,
    )

    stats = {
        "totalPapers": total_papers,
        "totalSuitePasses": total_suite_passes,
        "multiSuitePapers": multi_suite_papers,
        "allLatestPapers": all_latest_papers,
        "outdatedPapers": outdated_papers,
        "totalRuns": len(merger.runs),
        "totalPapersScannedAcrossRuns": sum(r["papers_scanned"] for r in merger.runs.values()),
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "bySuite": by_suite,
    }
    db.execute("INSERT INTO meta VALUES('stats', ?)", (json.dumps(stats, separators=(",", ":")),))
    db.execute("INSERT INTO meta VALUES('schema', 'pubbug.scan.index.v1')")

    db.executescript(
        """
        CREATE INDEX idx_papers_doi ON papers(doi) WHERE doi != '';
        CREATE INDEX idx_papers_pmid ON papers(pmid) WHERE pmid != '';
        CREATE INDEX idx_papers_pmcid ON papers(pmcid) WHERE pmcid != '';
        CREATE INDEX idx_papers_rank ON papers(passed_suites_count DESC, latest_suites_count DESC, citations DESC, year DESC, id ASC);
        CREATE INDEX idx_papers_recent ON papers(last_scanned_at DESC, passed_suites_count DESC, citations DESC, id ASC);
        CREATE INDEX idx_papers_citations ON papers(citations DESC, passed_suites_count DESC, year DESC, id ASC);
        CREATE INDEX idx_papers_year ON papers(year DESC, passed_suites_count DESC, citations DESC, id ASC);
        CREATE INDEX idx_paper_scans_suite ON paper_scans(suite_id, is_latest, paper_key);
        CREATE VIRTUAL TABLE papers_fts USING fts5(
            title, journal, doi, pmid, pmcid,
            content='papers', content_rowid='id',
            tokenize='unicode61 remove_diacritics 2'
        );
        INSERT INTO papers_fts(papers_fts) VALUES('rebuild');
        ANALYZE;
        """
    )
    db.commit()
    db.close()
    tmp_path.replace(out_path)
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"\nWrote {out_path} ({size_mb:.1f} MB)", flush=True)
    print(f"  totalPapers={total_papers:,}, totalSuitePasses={total_suite_passes:,}, multiSuite={multi_suite_papers:,}, allLatest={all_latest_papers:,}, outdated={outdated_papers:,}, skippedNoTitle={skipped_no_title:,}", flush=True)
    for sid, st in by_suite.items():
        print(f"  {sid:18s}: passed={st['passedCount']:6,} (latest={st['latestCount']:6,}, older={st['outdatedCount']:6,}) items={st['itemsChecked']:8,} runs={st['runsCount']}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Build PubBug Scanned Papers SQLite Index")
    parser.add_argument("--repo", default=".", help="PubBug repo root")
    parser.add_argument(
        "--drive",
        default=os.path.expanduser(
            "~/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics"
        ),
    )
    parser.add_argument("--state", default=os.path.expanduser("~/.local/state/bunsen"))
    parser.add_argument("--out", default=os.path.expanduser("~/.local/state/bunsen/pubbug-scans.sqlite"))
    parser.add_argument("--enrich-epmc", action="store_true")
    parser.add_argument("--max-fetch", type=int, default=60000)
    parser.add_argument("--allow-untitled", action="store_true")
    args = parser.parse_args()

    repo_root = Path(args.repo).resolve()
    drive_root = Path(args.drive)
    state_root = Path(args.state)
    out_path = Path(args.out)

    merger = PaperMerger()
    load_manifest_metadata(merger, drive_root)
    load_claims_metadata(merger, state_root)
    load_published_case_exclusions(merger, repo_root)
    ingest_paper_checks(merger, repo_root)
    ingest_observatory(merger, state_root)
    ingest_observations(merger, state_root)
    ingest_rng_waves(merger, drive_root)
    ingest_image_waves(merger, drive_root)
    ingest_workbook_waves(merger, drive_root)
    ingest_pdf_waves(merger, drive_root)
    if args.enrich_epmc:
        enrich_metadata(merger, state_root / "scan-index-meta-cache.sqlite", max_fetch=args.max_fetch)
    write_database(merger, out_path, require_title=not args.allow_untitled)


if __name__ == "__main__":
    main()
