import math
import os
import subprocess
import tempfile
import numpy as np
from scipy import stats
from MACS3.Signal.ScoreTrack import ScoreTrackII
from MACS3.Signal.BedGraph import bedGraphTrackI

VENV_BIN = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/peak-calling/.venv/bin"
MACS3_CLI = os.path.join(VENV_BIN, "macs3")


def exact_bh_neglog10_q(pscores, lengths):
    order = np.argsort(pscores)[::-1]
    v = np.asarray(pscores, dtype=np.float64)[order]
    l = np.asarray(lengths, dtype=np.int64)[order]
    N = int(l.sum())
    cum_k = np.cumsum(l)
    raw = v + np.log10(cum_k) - np.log10(N)
    monotone = np.maximum.accumulate(raw[::-1])[::-1]
    monotone = np.maximum(0.0, monotone)
    inv = np.empty_like(monotone)
    inv[order] = monotone
    return inv


def verify_unit_bh():
    print("=== Part A: ScoreTrackII.make_pq_table vs Exact Benjamini-Hochberg ===")
    N_bg = 10_000_000
    st = ScoreTrackII(treat_depth=1.0, ctrl_depth=1.0, pseudocount=0.0)
    st.add_chromosome(b"chr1", 3)
    st.add(b"chr1", 1000, 14.0, 1.0)
    st.add(b"chr1", 101000, 12.0, 1.0)
    st.add(b"chr1", 101000 + N_bg, 0.0, 1.0)
    st.finalize()
    st.change_score_method(ord("p"))

    p_top = -stats.poisson.logsf(14, 1.0) / math.log(10)
    p_mid = -stats.poisson.logsf(12, 1.0) / math.log(10)
    p_bg = -stats.poisson.logsf(0, 1.0) / math.log(10)
    exact_q = exact_bh_neglog10_q([p_top, p_mid, p_bg], [1000, 100000, N_bg])

    pq = st.make_pq_table()
    macs_p = st.get_data_by_chr(b"chr1")[3]
    macs_q = [pq[float(val)] for val in macs_p]

    for label, p_ex, q_ex, q_got in zip(
        ["top_block (1kb)", "mid_block (100kb)", "bg_block (10Mb)"],
        [p_top, p_mid, p_bg],
        exact_q,
        macs_q,
    ):
        print(
            f"  {label:18s}: -log10(p)={p_ex:7.4f} | "
            f"exact BH -log10(q)={q_ex:7.4f} (q={10**-q_ex:.4g}) | "
            f"MACS3 -log10(q)={q_got:7.4f} (q={10**-q_got:.4g})"
        )


def verify_callpeak_cli():
    print("\n=== Part B: End-to-End macs3 callpeak -q 0.05 (Bonferroni Gate Collapse) ===")
    with tempfile.TemporaryDirectory() as tmpdir:
        treat_bed = os.path.join(tmpdir, "treat.bed")
        ctrl_bed = os.path.join(tmpdir, "ctrl.bed")
        n_peaks = 500
        spacing = 20000
        chrom_len = n_peaks * spacing + 20000

        with open(treat_bed, "w") as tf:
            for p in range(n_peaks):
                base = 5500 + p * spacing
                for r in range(5):
                    tf.write(f"chr1\t{base}\t{base + 50}\tr{p}_{r}\t0\t+\n")
            for b in range(0, chrom_len, 1000):
                tf.write(f"chr1\t{b}\t{b + 50}\tbg_{b}\t0\t+\n")

        with open(ctrl_bed, "w") as cf:
            for b in range(0, chrom_len, 500):
                cf.write(f"chr1\t{b}\t{b + 50}\tc_{b}\t0\t+\n")

        def run_callpeak(name, extra_args):
            cmd = [
                MACS3_CLI,
                "callpeak",
                "-t",
                treat_bed,
                "-c",
                ctrl_bed,
                "-f",
                "BED",
                "-g",
                str(chrom_len),
                "--nomodel",
                "--extsize",
                "200",
                "--keep-dup",
                "all",
                "--nolambda",
                "--outdir",
                tmpdir,
                "-n",
                name,
            ] + extra_args
            res = subprocess.run(cmd, capture_output=True, text=True, check=True)
            np_path = os.path.join(tmpdir, f"{name}_peaks.narrowPeak")
            with open(np_path) as f:
                lines = [ln.strip() for ln in f if ln.strip()]
            return lines, res.stderr

        q_lines, _ = run_callpeak("default_q05", ["-q", "0.05"])
        p_lines, _ = run_callpeak("by_p1e5", ["-p", "1e-5"])
        sample_p = float(p_lines[0].split("\t")[7]) if p_lines else float("nan")
        sample_q = float(p_lines[0].split("\t")[8]) if p_lines else float("nan")

        total_peak_bp = sum(
            int(ln.split("\t")[2]) - int(ln.split("\t")[1]) for ln in p_lines
        )
        bg_bp = chrom_len - total_peak_bp
        exact_q_vals = exact_bh_neglog10_q([sample_p, 0.0], [total_peak_bp, bg_bp])
        print(f"  Genome length N           = {chrom_len:,} bp")
        print(f"  Peaks called at -p 1e-5   = {len(p_lines)} (each peak summit -log10(p) = {sample_p:.5f})")
        print(f"  MACS3 summit -log10(q)    = {sample_q:.5f} (q = {10**-sample_q:.4g})")
        print(
            f"  Exact BH -log10(q)        = {exact_q_vals[0]:.5f} (q = {10**-exact_q_vals[0]:.4g}, "
            f"using {total_peak_bp:,} enriched bp / {chrom_len:,} bp)"
        )
        print(f"  Peaks called at -q 0.05   = {len(q_lines)} (expected: {len(p_lines)})")

        p_exact = np.concatenate(
            [np.full(total_peak_bp // 100, 10**-sample_p), np.full(bg_bp // 100, 1.0)]
        )
        scipy_q = stats.false_discovery_control(p_exact, method="bh")
        print(
            f"  Sanity check (scipy.stats.false_discovery_control, 100bp grid): "
            f"q = {scipy_q[0]:.4g} (-log10(q) = {-math.log10(scipy_q[0]):.5f})"
        )


def verify_bdgopt_p2q():
    print("\n=== Part C: macs3 bdgopt -m p2q (BedGraph.p2q Has # k += l Commented Out) ===")
    bdg = bedGraphTrackI()
    bdg.add_loc(b"chr1", 0, 100000, 12.0)
    bdg.add_loc(b"chr1", 100000, 200000, 6.0)
    bdg.add_loc(b"chr1", 200000, 10200000, 0.0)
    bdg.p2q()
    pos, vals = bdg.get_data_by_chr(b"chr1")
    exact_q = exact_bh_neglog10_q([12.0, 6.0, 0.0], [100000, 100000, 10000000])
    print(f"  Block 1 (100kb, -log10(p)=12.0): exact BH -log10(q)={exact_q[0]:.4f} | MACS3 p2q={vals[0]:.4f}")
    print(f"  Block 2 (100kb, -log10(p)= 6.0): exact BH -log10(q)={exact_q[1]:.4f} | MACS3 p2q={vals[1]:.4f} (pure Bonferroni 6.0 - log10(1.02e7) = -1.01 -> 0!)")


if __name__ == "__main__":
    verify_unit_bh()
    verify_callpeak_cli()
    verify_bdgopt_p2q()
