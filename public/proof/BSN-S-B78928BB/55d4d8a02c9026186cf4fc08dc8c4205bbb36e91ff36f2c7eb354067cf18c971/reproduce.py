import os
import random
import subprocess

REPRO_DIR = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/repro/minimap2_b2"
MINIMAP2 = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/minimap2/minimap2"
os.makedirs(REPRO_DIR, exist_ok=True)

rng = random.Random(42)
bases = "ACGT"
sub = {"A": "C", "C": "G", "G": "T", "T": "A"}

query = [rng.choice(bases) for _ in range(2100)]

chr_true = list(query[:2000])
for i in range(15, 2000, 33):
    chr_true[i] = sub[chr_true[i]]
flank_true = [rng.choice(bases) for _ in range(500)]
chr_true_seq = "".join(chr_true + flank_true)

chr_paralog = list(query)
for i in range(15, 2100, 31):
    chr_paralog[i] = sub[chr_paralog[i]]
flank_para = [rng.choice(bases) for _ in range(500)]
chr_paralog_seq = "".join(chr_paralog + flank_para)

ref_fa = os.path.join(REPRO_DIR, "ref.fa")
qry_fa = os.path.join(REPRO_DIR, "query.fa")

with open(ref_fa, "w") as f:
    f.write(f">chr_true\n{chr_true_seq}\n>chr_paralog\n{chr_paralog_seq}\n")
with open(qry_fa, "w") as f:
    f.write(f">read1\n{''.join(query)}\n")

cmd = [MINIMAP2, "-c", "-x", "asm5", ref_fa, qry_fa]
res = subprocess.run(cmd, capture_output=True, text=True, check=True)
print("CMD:", " ".join(cmd))
print("PAF OUTPUT:")
print(res.stdout.strip())
