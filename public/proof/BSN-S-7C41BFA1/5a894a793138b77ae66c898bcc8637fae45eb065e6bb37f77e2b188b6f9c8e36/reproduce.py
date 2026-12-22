import os
import subprocess
import tempfile

VENV_BIN = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/peak-calling/.venv/bin"
MACS3_CLI = os.path.join(VENV_BIN, "macs3")


def write_bedpe(path, n_frags, frag_len=200, start_offset=10000, step=50):
    with open(path, "w") as f:
        for i in range(n_frags):
            s = start_offset + i * step
            e = s + frag_len
            f.write(f"chr1\t{s}\t{e}\n")


def integrate_bdg(path):
    area = 0.0
    zero_region_max = 0.0
    with open(path) as f:
        for ln in f:
            if not ln.strip() or ln.startswith("track"):
                continue
            chrom, s, e, v = ln.split("\t")
            s, e, v = int(s), int(e), float(v)
            area += (e - s) * v
            if s < 5000:
                zero_region_max = max(zero_region_max, v)
    return area, zero_region_max


def test_downsample_phantom_fragments():
    print("=== Part A: callpeak -f BEDPE --down-sample Phantom (0, 0) Fragments ===")
    with tempfile.TemporaryDirectory() as tmpdir:
        treat = os.path.join(tmpdir, "treat.bedpe")
        ctrl = os.path.join(tmpdir, "ctrl.bedpe")
        write_bedpe(treat, n_frags=1500, frag_len=200, start_offset=20000, step=50)
        write_bedpe(ctrl, n_frags=1000, frag_len=200, start_offset=20000, step=50)

        cmd = [
            MACS3_CLI,
            "callpeak",
            "-t",
            treat,
            "-c",
            ctrl,
            "-f",
            "BEDPE",
            "-g",
            "1000000",
            "--keep-dup",
            "all",
            "--down-sample",
            "--seed",
            "42",
            "-B",
            "--outdir",
            tmpdir,
            "-n",
            "pe_ds",
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=True)
        for ln in res.stderr.splitlines():
            if "fragments" in ln.lower() or "sampling" in ln.lower():
                print(" ", ln.strip())

        ctrl_bdg = os.path.join(tmpdir, "pe_ds_control_lambda.bdg")
        first_lines = []
        with open(ctrl_bdg) as f:
            for idx, ln in enumerate(f):
                if idx < 5:
                    first_lines.append(ln.strip())
        _, max_at_zero = integrate_bdg(ctrl_bdg)
        print(f"  Input control coordinates: ALL fragments start >= 20,000 bp (0 fragments in [0, 5000])")
        print(f"  Observed control_lambda.bdg max in [0, 5000] = {max_at_zero:.5f} (phantom zero-padded fragments!)")
        print("  First 5 lines of control_lambda.bdg:")
        for ln in first_lines:
            print("   ", ln)


def test_spmr_twofold_jump():
    print("\n=== Part B: callpeak -f BEDPE -B --SPMR 2x Normalization Discontinuity ===")
    with tempfile.TemporaryDirectory() as tmpdir:
        ctrl = os.path.join(tmpdir, "ctrl.bedpe")
        write_bedpe(ctrl, n_frags=1000, frag_len=200, start_offset=20000, step=100)

        for label, n_treat, step in [
            ("below_2x_ctrl (t=1900, c=1000)", 1900, 50),
            ("above_2x_ctrl (t=3000, c=1000)", 3000, 30),
        ]:
            treat = os.path.join(tmpdir, f"treat_{n_treat}.bedpe")
            write_bedpe(treat, n_frags=n_treat, frag_len=200, start_offset=20000, step=step)
            name = f"spmr_{n_treat}"
            cmd = [
                MACS3_CLI,
                "callpeak",
                "-t",
                treat,
                "-c",
                ctrl,
                "-f",
                "BEDPE",
                "-g",
                "1000000",
                "--keep-dup",
                "all",
                "-B",
                "--SPMR",
                "--outdir",
                tmpdir,
                "-n",
                name,
            ]
            subprocess.run(cmd, capture_output=True, text=True, check=True)
            treat_bdg = os.path.join(tmpdir, f"{name}_treat_pileup.bdg")
            area, _ = integrate_bdg(treat_bdg)
            expected_area = 200.0 * 1e6
            print(
                f"  {label:32s}: integral(treat_SPMR) = {area:14.2f} | "
                f"expected = {expected_area:14.2f} | ratio = {area / expected_area:.4f}x"
            )


if __name__ == "__main__":
    test_downsample_phantom_fragments()
    test_spmr_twofold_jump()
