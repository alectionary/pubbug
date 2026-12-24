import math
import os
import subprocess

REPRO_DIR = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/repro/bcftools_fs"
BCFTOOLS = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/bcftools/bcftools"
os.makedirs(REPRO_DIR, exist_ok=True)

ref_seq = "A" * 200
ref_fa = os.path.join(REPRO_DIR, "ref.fa")
with open(ref_fa, "w") as f:
    f.write(f">chr1\n{ref_seq}\n")

sam_path = os.path.join(REPRO_DIR, "reads.sam")

def make_read(seq_len, pos_idx, base):
    s = ["A"] * seq_len
    s[pos_idx] = base
    return "".join(s)

records = []
rid = 0
for site_pos, count in [(50, 50), (120, 500)]:
    start = site_pos - 10
    offset = 10
    rlen = 30
    for base in ("A", "C"):
        seq = make_read(rlen, offset, base)
        qual = "I" * rlen
        for flag in (0, 16):
            for _ in range(count):
                rid += 1
                records.append((start, f"r{rid}\t{flag}\tchr1\t{start}\t60\t{rlen}M\t*\t0\t0\t{seq}\t{qual}\n"))

records.sort(key=lambda x: x[0])
with open(sam_path, "w") as f:
    f.write("@HD\tVN:1.6\tSO:coordinate\n")
    f.write(f"@SQ\tSN:chr1\tLN:{len(ref_seq)}\n")
    f.write("@RG\tID:rg1\tSM:sample1\n")
    for _, line in records:
        f.write(line)

cmd = [BCFTOOLS, "mpileup", "-d", "10000", "-B", "-Q", "0", "-a", "INFO/FS,FORMAT/SP,FORMAT/DP4", "-f", ref_fa, sam_path]
res = subprocess.run(cmd, capture_output=True, text=True, check=True)
print("CMD:", " ".join(cmd))
for line in res.stdout.splitlines():
    if line.startswith("##INFO=<ID=FS"):
        print("HEADER:", line)
    elif not line.startswith("#"):
        cols = line.split("\t")
        if cols[1] in ("50", "120"):
            info = dict(kv.split("=", 1) for kv in cols[7].split(";") if "=" in kv)
            fmt_keys = cols[8].split(":")
            fmt_vals = cols[9].split(":")
            fmt = dict(zip(fmt_keys, fmt_vals))
            n = int(cols[1] == "120") * 450 + 50
            hypergeom_pmf = (math.comb(2 * n, n) ** 2) / math.comb(4 * n, 2 * n)
            print(f"POS={cols[1]} DP4={fmt.get('DP4')} INFO/FS={info.get('FS')} FORMAT/SP={fmt.get('SP')} expected_p=1.000000 hypergeom_pmf={hypergeom_pmf:.6f}")
