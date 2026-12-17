#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import signal
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx

DETECTOR_VERSION = "pubbug-colab-1.1"
EPMC_REST = "https://www.ebi.ac.uk/europepmc/webservices/rest"
CROSSREF_WORKS = "https://api.crossref.org/works"
T_STAT_RE = re.compile(r"\bt\s*\(\s*(\d{1,5})\s*\)\s*=\s*(-?\d+(?:\.\d+)?)\s*,\s*p\s*([<=>])\s*(0?\.\d+)", re.IGNORECASE)
Z_STAT_RE = re.compile(r"\bz\s*=\s*(-?\d+(?:\.\d+)?)\s*,\s*p\s*([<=>])\s*(0?\.\d+)", re.IGNORECASE)
GRIM_RE = re.compile(r"\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b[^.\n]{0,40}\b(?:n|N)\s*=\s*(\d{1,2})\b")

stop_event = threading.Event()


def detect_hardware() -> dict[str, Any]:
    accelerator = "CPU"
    vram_gb = 0.0
    cpu_cores = max(1, os.cpu_count() or 2)
    runtime_kind = "colab-free" if os.environ.get("COLAB_RELEASE_TAG") or os.path.isdir("/content") else "local-cpu"
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=5,
        ).strip()
        if out:
            first_line = out.splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            gpu_name = parts[0].upper() if parts else ""
            if "H100" in gpu_name:
                accelerator = "H100"
            elif "A100" in gpu_name:
                accelerator = "A100"
            elif "L4" in gpu_name:
                accelerator = "L4"
            elif "V100" in gpu_name:
                accelerator = "V100"
            else:
                accelerator = "T4"
            if len(parts) > 1:
                vram_gb = round(float(parts[1]) / 1024.0, 1)
            if runtime_kind == "colab-free":
                runtime_kind = "colab-ultra" if accelerator in ("A100", "H100") else "colab-pro" if accelerator in ("L4", "V100") else "colab-free"
            else:
                runtime_kind = "local-gpu"
    except Exception:
        if os.environ.get("COLAB_TPU_ADDR") or os.environ.get("TPU_NAME"):
            accelerator = "TPU"
            vram_gb = 16.0
            runtime_kind = "colab-pro"
    return {
        "accelerator": accelerator,
        "vramGb": vram_gb,
        "cpuCores": cpu_cores,
        "runtimeKind": runtime_kind,
    }


def canonical_digest(leads: list[dict[str, Any]], paper_ids: list[str], suite: str) -> str:
    canonical = {
        "suite": suite,
        "papers": sorted(p.strip().lower() for p in paper_ids),
        "leads": sorted(
            [
                {
                    "doi": str(item.get("doi", "")).strip().lower(),
                    "detector": str(item.get("detector", "")).strip().lower(),
                    "fingerprint": str(item.get("fingerprint", "")).strip().lower(),
                }
                for item in leads
            ],
            key=lambda x: f"{x['doi']}|{x['detector']}|{x['fingerprint']}",
        ),
    }
    raw = json.dumps(canonical, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def two_tailed_t_approx(t_val: float, df: int) -> float:
    x = abs(t_val)
    if df <= 0:
        return 1.0
    z = x * (1.0 - 1.0 / (4.0 * max(df, 1))) / math.sqrt(1.0 + (x * x) / (2.0 * max(df, 1)))
    return max(0.0, min(1.0, math.erfc(z / math.sqrt(2.0))))


def two_tailed_z_p(z_val: float) -> float:
    return max(0.0, min(1.0, math.erfc(abs(z_val) / math.sqrt(2.0))))


def strip_xml_tags(xml_text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", xml_text)).strip()


def fetch_public_paper_text(client: httpx.Client, identifier: str) -> tuple[str, str, str, int]:
    clean = identifier.strip()
    query = f"PMCID:{clean.upper()}" if clean.upper().startswith("PMC") else f'DOI:"{clean}"'
    doi = clean
    pmcid = clean.upper() if clean.upper().startswith("PMC") else ""
    text = ""
    figure_count = 0
    try:
        resp = client.get(
            f"{EPMC_REST}/search",
            params={"query": query, "format": "json", "resultType": "core"},
            timeout=12.0,
        )
        if resp.status_code == 200:
            hits = resp.json().get("resultList", {}).get("result", [])
            if hits:
                hit = hits[0]
                doi = str(hit.get("doi") or doi)
                pmcid = str(hit.get("pmcid") or pmcid)
                text = str(hit.get("abstractText") or "")
    except Exception:
        pass
    if pmcid:
        try:
            ft = client.get(f"{EPMC_REST}/{pmcid}/fullTextXML", timeout=15.0)
            if ft.status_code == 200 and len(ft.text) > 500:
                figure_count = len(re.findall(r"<fig\b", ft.text, re.IGNORECASE))
                text = strip_xml_tags(ft.text)[:250000]
        except Exception:
            pass
    if not text and not clean.upper().startswith("PMC"):
        try:
            cr = client.get(f"{CROSSREF_WORKS}/{clean}", timeout=12.0)
            if cr.status_code == 200:
                msg = cr.json().get("message", {})
                text = strip_xml_tags(str(msg.get("abstract") or ""))
        except Exception:
            pass
    return doi, pmcid, text, figure_count


def screen_single_paper(identifier: str, suite: str) -> tuple[list[dict[str, Any]], int]:
    leads: list[dict[str, Any]] = []
    with httpx.Client(headers={"User-Agent": "PubBugColabWorker/1.1 (+https://pubbug.org/compute)"}) as client:
        doi, pmcid, text, figure_count = fetch_public_paper_text(client, identifier)
    if not text:
        return leads, figure_count
    seen_fp: set[str] = set()
    for match in T_STAT_RE.finditer(text):
        df = int(match.group(1))
        t_val = float(match.group(2))
        op = match.group(3)
        reported_p = float(match.group(4))
        calc_p = two_tailed_t_approx(t_val, df)
        contradicted = (op == "<" and calc_p > reported_p * 2.5 and calc_p > 0.05) or (
            op == "=" and abs(calc_p - reported_p) > 0.05
        )
        if contradicted:
            fp = hashlib.sha256(f"{doi.lower()}|statcheck-t|t({df})={t_val}|p{op}{reported_p}".encode("utf-8")).hexdigest()[:32]
            if fp not in seen_fp:
                seen_fp.add(fp)
                leads.append(
                    {
                        "doi": doi,
                        "pmcid": pmcid,
                        "detector": "statcheck-t",
                        "confidence": 0.72,
                        "location": "Full text" if len(text) > 4000 else "Abstract",
                        "summary": f"Reported t({df}) = {t_val}, p {op} {reported_p}; approx two-tailed p = {calc_p:.4f}. Unverified lead requiring full-text check.",
                        "fingerprint": fp,
                    }
                )
    for match in Z_STAT_RE.finditer(text):
        z_val = float(match.group(1))
        op = match.group(2)
        reported_p = float(match.group(3))
        calc_p = two_tailed_z_p(z_val)
        contradicted = (op == "<" and calc_p > reported_p * 2.5 and calc_p > 0.05) or (
            op == "=" and abs(calc_p - reported_p) > 0.05
        )
        if contradicted:
            fp = hashlib.sha256(f"{doi.lower()}|statcheck-z|z={z_val}|p{op}{reported_p}".encode("utf-8")).hexdigest()[:32]
            if fp not in seen_fp:
                seen_fp.add(fp)
                leads.append(
                    {
                        "doi": doi,
                        "pmcid": pmcid,
                        "detector": "statcheck-z",
                        "confidence": 0.74,
                        "location": "Full text" if len(text) > 4000 else "Abstract",
                        "summary": f"Reported z = {z_val}, p {op} {reported_p}; two-tailed p = {calc_p:.4f}. Unverified lead requiring full-text check.",
                        "fingerprint": fp,
                    }
                )
    if suite in ("statcheck-grim", "supplement-prng"):
        for match in GRIM_RE.finditer(text):
            mean_val = float(match.group(1))
            n_val = int(match.group(2))
            if 2 <= n_val <= 99:
                scaled = mean_val * n_val
                dist = abs(scaled - round(scaled))
                if dist > 0.006 * n_val + 0.01:
                    fp = hashlib.sha256(f"{doi.lower()}|grim|mean={mean_val}|n={n_val}".encode("utf-8")).hexdigest()[:32]
                    if fp not in seen_fp:
                        seen_fp.add(fp)
                        leads.append(
                            {
                                "doi": doi,
                                "pmcid": pmcid,
                                "detector": "grim-granularity",
                                "confidence": 0.65,
                                "location": "Full text" if len(text) > 4000 else "Abstract",
                                "summary": f"Mean {mean_val:.2f} with N = {n_val} is outside integer-scale GRIM granularity. Verify integer scale in full text.",
                                "fingerprint": fp,
                            }
                        )
    return leads[:25], figure_count


def execute_shard(lease: dict[str, Any], concurrency: int) -> dict[str, Any]:
    started = time.monotonic()
    paper_ids: list[str] = list(lease.get("paperIds") or [])
    suite = str(lease.get("detectorSuite") or "statcheck-grim")
    all_leads: list[dict[str, Any]] = []
    figures_total = 0
    workers = max(1, min(8, concurrency * 2))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for paper_leads, fig_count in pool.map(lambda pid: screen_single_paper(pid, suite), paper_ids):
            all_leads.extend(paper_leads)
            figures_total += fig_count
    duration_ms = max(1, int((time.monotonic() - started) * 1000))
    digest = canonical_digest(all_leads, paper_ids, suite)
    return {
        "shardId": lease["shardId"],
        "leaseToken": lease["leaseToken"],
        "leaseEpoch": lease["leaseEpoch"],
        "outcome": "succeeded",
        "resultDigest": digest,
        "papersScanned": len(paper_ids),
        "figuresExamined": figures_total,
        "durationMs": duration_ms,
        "detectorVersion": DETECTOR_VERSION,
        "leads": all_leads[:100],
    }


def post_json(client: httpx.Client, url: str, token: str | None, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    resp = client.post(url, headers=headers, json=payload, timeout=20.0)
    try:
        data = resp.json()
    except Exception:
        data = {"error": resp.text[:200]}
    return resp.status_code, data


def preferred_campaign(campaign_arg: str, accelerator: str) -> str:
    clean = (campaign_arg or "").strip().lower()
    if clean and clean != "auto":
        return clean
    if accelerator in ("T4", "L4", "A100", "V100", "H100", "TPU"):
        return "pmc-oncology-figures-v1"
    return "crossref-statcheck-sweep-v1"


def run_worker(args: argparse.Namespace) -> int:
    api_base = args.api.rstrip("/")
    hw = detect_hardware()
    started_at = time.monotonic()
    max_seconds = args.max_minutes * 60
    shards_done = 0
    total_papers = 0

    def handle_signal(_signum: int, _frame: Any) -> None:
        print("\n[pubbug] Stop requested; finishing cleanly...", flush=True)
        stop_event.set()

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    with httpx.Client() as client:
        token = (args.token or "").strip()
        if not token:
            reg_payload: dict[str, Any] = {
                "runtimeKind": hw["runtimeKind"],
                "accelerator": hw["accelerator"],
                "vramGb": hw["vramGb"],
                "cpuCores": hw["cpuCores"],
                "maxConcurrency": max(1, min(4, args.concurrency)),
                "budgetCapShards": max(1, min(5000, args.max_shards)),
                "budgetCapMinutes": max(5, min(1440, args.max_minutes)),
            }
            if args.name and args.name.strip():
                reg_payload["donorName"] = args.name.strip()[:48]
            r_status, reg = post_json(client, f"{api_base}/api/compute/nodes", None, reg_payload)
            if r_status != 201 or not reg.get("workerToken"):
                print(f"[pubbug] Auto-join failed ({r_status}): {reg.get('error', reg)}", file=sys.stderr)
                return 1
            token = str(reg["workerToken"])
            print(
                f"[pubbug] Auto-connected as {reg.get('node', {}).get('donorName', 'Colab Donor')} ({hw['accelerator']}, {hw['cpuCores']} cores) -> {api_base}",
                flush=True,
            )

        status, hb = post_json(
            client,
            f"{api_base}/api/compute/heartbeat",
            token,
            {"accelerator": hw["accelerator"], "vramGb": hw["vramGb"], "cpuCores": hw["cpuCores"]},
        )
        if status != 200:
            print(f"[pubbug] Connection failed ({status}): {hb.get('error', hb)}", file=sys.stderr)
            return 1

        target_campaign = preferred_campaign(args.campaign, hw["accelerator"])
        print(
            f"[pubbug] Ready. Hard stop set at {args.max_minutes} min or {args.max_shards} batches. Close this tab anytime to stop.",
            flush=True,
        )

        while not stop_event.is_set():
            if shards_done >= args.max_shards:
                print(f"[pubbug] Reached batch cap ({args.max_shards}). Stopping cleanly.", flush=True)
                break
            if (time.monotonic() - started_at) >= max_seconds:
                print(f"[pubbug] Reached time cap ({args.max_minutes} min). Stopping cleanly.", flush=True)
                break

            claim_payload: dict[str, Any] = {}
            if target_campaign:
                claim_payload["campaignSlug"] = target_campaign
            c_status, claimed = post_json(client, f"{api_base}/api/compute/claim", token, claim_payload)
            if c_status == 200 and not claimed.get("lease") and target_campaign and (args.campaign in ("", "auto")):
                c_status, claimed = post_json(client, f"{api_base}/api/compute/claim", token, {})
            if c_status == 409:
                print(f"[pubbug] Paused or draining: {claimed.get('error')}", flush=True)
                break
            if c_status in (401, 403):
                print(f"[pubbug] Worker key revoked or invalid ({c_status}): {claimed.get('error')}", file=sys.stderr)
                return 1
            if c_status != 200:
                print(f"[pubbug] Temporary pool error ({c_status}); retrying in 15s...", flush=True)
                stop_event.wait(15.0)
                continue

            lease = claimed.get("lease")
            if not lease:
                reason = claimed.get("reason", "queue_empty")
                if reason == "budget_cap_reached":
                    print("[pubbug] Reached configured budget cap. Stopping cleanly.", flush=True)
                    break
                if args.once:
                    print(f"[pubbug] No open batches ({reason}). Done.", flush=True)
                    break
                print(f"[pubbug] All open batches currently scanned ({reason}); checking again in 20s...", flush=True)
                post_json(client, f"{api_base}/api/compute/heartbeat", token, {"accelerator": hw["accelerator"]})
                stop_event.wait(20.0)
                continue

            print(
                f"[pubbug] Scanning batch #{lease['shardId']} ({lease['campaignSlug']}, {len(lease['paperIds'])} open-access papers)...",
                flush=True,
            )
            submission = execute_shard(lease, args.concurrency)
            s_status, submitted = post_json(client, f"{api_base}/api/compute/submit", token, submission)
            if s_status == 200:
                shards_done += 1
                total_papers += submission["papersScanned"]
                print(
                    f"[pubbug] Done batch #{lease['shardId']} ({shards_done}/{args.max_shards}) · {submission['papersScanned']} papers · {len(submission['leads'])} candidate lead(s) · status={submitted.get('shardState')} · est_cu={submitted.get('computeUnitsEst')}",
                    flush=True,
                )
            else:
                print(
                    f"[pubbug] Batch rejected ({s_status}): {submitted.get('error', submitted)}",
                    file=sys.stderr,
                    flush=True,
                )
            if args.once:
                break

    print(f"[pubbug] Finished safely. Batches: {shards_done}, papers screened: {total_papers}. Thank you!", flush=True)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="PubBug Google Colab volunteer compute worker")
    parser.add_argument("--api", default="https://pubbug.org", help="PubBug API base URL")
    parser.add_argument("--token", default="", help="Optional existing worker key (leave empty to auto-connect)")
    parser.add_argument("--name", default="", help="Optional donor display name")
    parser.add_argument("--campaign", default="auto", help="Sweep slug or auto")
    parser.add_argument("--concurrency", type=int, default=1, help="Concurrent shard slots (1-4)")
    parser.add_argument("--max-shards", type=int, default=20, help="Hard cap on batches")
    parser.add_argument("--max-minutes", type=int, default=30, help="Hard cap on runtime minutes")
    parser.add_argument("--once", action="store_true", help="Run at most one batch and exit")
    args = parser.parse_args()
    if args.token and not args.token.startswith("pb_wk_"):
        print("Optional worker token must start with pb_wk_", file=sys.stderr)
        return 2
    return run_worker(args)


if __name__ == "__main__":
    raise SystemExit(main())
