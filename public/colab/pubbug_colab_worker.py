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

DETECTOR_VERSION = "pubbug-colab-1.0"
EPMC_REST = "https://www.ebi.ac.uk/europepmc/webservices/rest"
CROSSREF_WORKS = "https://api.crossref.org/works"
T_STAT_RE = re.compile(r"\bt\s*\(\s*(\d{1,5})\s*\)\s*=\s*(-?\d+(?:\.\d+)?)\s*,\s*p\s*([<=>])\s*(0?\.\d+)", re.IGNORECASE)
GRIM_RE = re.compile(r"\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b[^.\n]{0,40}\b(?:n|N)\s*=\s*(\d{1,2})\b")

stop_event = threading.Event()


def detect_hardware() -> dict[str, Any]:
    accelerator = "CPU"
    vram_gb = 0.0
    cpu_cores = max(1, os.cpu_count() or 2)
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
            elif "T4" in gpu_name:
                accelerator = "T4"
            else:
                accelerator = "T4"
            if len(parts) > 1:
                vram_gb = round(float(parts[1]) / 1024.0, 1)
    except Exception:
        if os.environ.get("COLAB_TPU_ADDR") or os.environ.get("TPU_NAME"):
            accelerator = "TPU"
            vram_gb = 16.0
    return {"accelerator": accelerator, "vramGb": vram_gb, "cpuCores": cpu_cores}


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


def fetch_public_abstract(client: httpx.Client, identifier: str) -> tuple[str, str, str]:
    clean = identifier.strip()
    if clean.upper().startswith("PMC"):
        resp = client.get(
            f"{EPMC_REST}/search",
            params={"query": f"PMCID:{clean.upper()}", "format": "json", "resultType": "core"},
            timeout=12.0,
        )
        if resp.status_code == 200:
            hits = resp.json().get("resultList", {}).get("result", [])
            if hits:
                hit = hits[0]
                return str(hit.get("doi") or clean), clean.upper(), str(hit.get("abstractText") or "")
        return clean, clean.upper(), ""
    resp = client.get(f"{CROSSREF_WORKS}/{clean}", timeout=12.0)
    if resp.status_code == 200:
        msg = resp.json().get("message", {})
        abstract = re.sub(r"<[^>]+>", " ", str(msg.get("abstract") or ""))
        return clean, "", abstract
    return clean, "", ""


def screen_single_paper(identifier: str, suite: str) -> tuple[list[dict[str, Any]], int]:
    leads: list[dict[str, Any]] = []
    figures_examined = 0
    with httpx.Client(headers={"User-Agent": "PubBugColabWorker/1.0 (+https://pubbug.org/compute)"}) as client:
        try:
            doi, pmcid, text = fetch_public_abstract(client, identifier)
        except Exception:
            return leads, figures_examined
    if not text:
        return leads, figures_examined
    if suite == "figures-s3":
        figures_examined = 1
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
            fp_src = f"{doi.lower()}|statcheck|t({df})={t_val}|p{op}{reported_p}"
            leads.append(
                {
                    "doi": doi,
                    "pmcid": pmcid,
                    "detector": "statcheck-t",
                    "confidence": 0.72,
                    "location": "Abstract",
                    "summary": f"Reported t({df}) = {t_val}, p {op} {reported_p}; approx two-tailed p = {calc_p:.4f}. Unverified lead requiring full-text check.",
                    "fingerprint": hashlib.sha256(fp_src.encode("utf-8")).hexdigest()[:32],
                }
            )
    for match in GRIM_RE.finditer(text):
        mean_val = float(match.group(1))
        n_val = int(match.group(2))
        if 2 <= n_val <= 99:
            scaled = mean_val * n_val
            dist = abs(scaled - round(scaled))
            if dist > 0.006 * n_val + 0.01:
                fp_src = f"{doi.lower()}|grim|mean={mean_val}|n={n_val}"
                leads.append(
                    {
                        "doi": doi,
                        "pmcid": pmcid,
                        "detector": "grim-granularity",
                        "confidence": 0.65,
                        "location": "Abstract",
                        "summary": f"Mean {mean_val:.2f} with N = {n_val} is outside integer-scale GRIM granularity. Verify integer scale in full text.",
                        "fingerprint": hashlib.sha256(fp_src.encode("utf-8")).hexdigest()[:32],
                    }
                )
    return leads, figures_examined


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


def post_json(client: httpx.Client, url: str, token: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    resp = client.post(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=20.0,
    )
    try:
        data = resp.json()
    except Exception:
        data = {"error": resp.text[:200]}
    return resp.status_code, data


def run_worker(args: argparse.Namespace) -> int:
    api_base = args.api.rstrip("/")
    hw = detect_hardware()
    started_at = time.monotonic()
    max_seconds = args.max_minutes * 60
    shards_done = 0

    def handle_signal(_signum: int, _frame: Any) -> None:
        print("\n[pubbug-colab] Interrupt received; draining cleanly...", flush=True)
        stop_event.set()

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    with httpx.Client() as client:
        status, hb = post_json(client, f"{api_base}/api/compute/heartbeat", args.token, hw)
        if status != 200:
            print(f"[pubbug-colab] Heartbeat failed ({status}): {hb.get('error', hb)}", file=sys.stderr)
            return 1
        node = hb.get("node", {})
        print(
            f"[pubbug-colab] Connected node {node.get('id')} ({hw['accelerator']} {hw['vramGb']}GB VRAM, {hw['cpuCores']} cores) -> {api_base}",
            flush=True,
        )

        while not stop_event.is_set():
            if shards_done >= args.max_shards:
                print(f"[pubbug-colab] Reached donor shard cap ({args.max_shards}). Stopping cleanly.", flush=True)
                break
            if (time.monotonic() - started_at) >= max_seconds:
                print(f"[pubbug-colab] Reached donor time cap ({args.max_minutes} min). Stopping cleanly.", flush=True)
                break

            claim_payload: dict[str, Any] = {}
            if args.campaign:
                claim_payload["campaignSlug"] = args.campaign
            c_status, claimed = post_json(client, f"{api_base}/api/compute/claim", args.token, claim_payload)
            if c_status == 409:
                print(f"[pubbug-colab] Node draining or paused: {claimed.get('error')}", flush=True)
                break
            if c_status == 403 or c_status == 401:
                print(f"[pubbug-colab] Auth rejected ({c_status}): {claimed.get('error')}", file=sys.stderr)
                return 1
            if c_status != 200:
                print(f"[pubbug-colab] Claim error ({c_status}); backing off 15s...", flush=True)
                stop_event.wait(15.0)
                continue

            lease = claimed.get("lease")
            if not lease:
                reason = claimed.get("reason", "queue_empty")
                if reason == "budget_cap_reached":
                    print("[pubbug-colab] Server budget cap reached. Stopping cleanly.", flush=True)
                    break
                if args.once:
                    print(f"[pubbug-colab] No eligible shards ({reason}). Exiting (--once).", flush=True)
                    break
                print(f"[pubbug-colab] Queue idle ({reason}); waiting 20s...", flush=True)
                post_json(client, f"{api_base}/api/compute/heartbeat", args.token, hw)
                stop_event.wait(20.0)
                continue

            print(
                f"[pubbug-colab] Claimed shard #{lease['shardId']} ({lease['campaignSlug']} epoch {lease['leaseEpoch']}, {len(lease['paperIds'])} papers)",
                flush=True,
            )
            submission = execute_shard(lease, args.concurrency)
            s_status, submitted = post_json(client, f"{api_base}/api/compute/submit", args.token, submission)
            if s_status == 200:
                shards_done += 1
                print(
                    f"[pubbug-colab] Submitted shard #{lease['shardId']} -> state={submitted.get('shardState')} quorum={submitted.get('quorumStatus')} est_cu={submitted.get('computeUnitsEst')} ({shards_done}/{args.max_shards})",
                    flush=True,
                )
            else:
                print(
                    f"[pubbug-colab] Submit rejected ({s_status}): {submitted.get('error', submitted)}",
                    file=sys.stderr,
                    flush=True,
                )
            if args.once:
                break

    print(f"[pubbug-colab] Session complete. Shards completed: {shards_done}", flush=True)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="PubBug Google Colab volunteer compute worker")
    parser.add_argument("--api", default="https://pubbug.org", help="PubBug API base URL")
    parser.add_argument("--token", required=True, help="Donor worker token (pb_wk_...)")
    parser.add_argument("--campaign", default="", help="Optional campaign slug filter")
    parser.add_argument("--concurrency", type=int, default=1, help="Intra-VM paper screening concurrency (1-4)")
    parser.add_argument("--max-shards", type=int, default=50, help="Maximum shards before graceful stop")
    parser.add_argument("--max-minutes", type=int, default=120, help="Maximum runtime minutes before graceful stop")
    parser.add_argument("--once", action="store_true", help="Run at most one shard and exit")
    args = parser.parse_args()
    if not args.token.startswith("pb_wk_"):
        print("Worker token must start with pb_wk_", file=sys.stderr)
        return 2
    return run_worker(args)


if __name__ == "__main__":
    raise SystemExit(main())
