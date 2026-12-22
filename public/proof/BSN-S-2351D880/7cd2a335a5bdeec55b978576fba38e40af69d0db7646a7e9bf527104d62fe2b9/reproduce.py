import os
import random
import subprocess

REPRO_DIR = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/repro/bwa_std_nan"
BWA = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/bwa/bwa"
os.makedirs(REPRO_DIR, exist_ok=True)

rng = random.Random(12345)
bases = "ACGT"
rc_map = str.maketrans("ACGT", "TGCA")

def rc(s):
    return s.translate(rc_map)[::-1]

ref = [rng.choice(bases) for _ in range(12000)]
repeat = [rng.choice(bases) for _ in range(300)]
ref[2000:2300] = repeat
ref[8000:8300] = repeat
ref_seq = "".join(ref)

ref_fa = os.path.join(REPRO_DIR, "ref.fa")
with open(ref_fa, "w") as f:
    f.write(f">chr1\n{ref_seq}\n")

subprocess.run([BWA, "index", ref_fa], capture_output=True, text=True, check=True)

def run_case(label, jitter):
    r1_fq = os.path.join(REPRO_DIR, f"{label}_R1.fq")
    r2_fq = os.path.join(REPRO_DIR, f"{label}_R2.fq")
    rlen = 100
    ins = 250
    with open(r1_fq, "w") as f1, open(r2_fq, "w") as f2:
        for i in range(20):
            start = 4000 + i * 150
            cur_ins = ins + (1 if (jitter and i % 3 == 0) else 0)
            s1 = ref_seq[start:start + rlen]
            s2 = rc(ref_seq[start + cur_ins - rlen:start + cur_ins])
            f1.write(f"@cal_{i}\n{s1}\n+\n{'I'*rlen}\n")
            f2.write(f"@cal_{i}\n{s2}\n+\n{'I'*rlen}\n")
        for i in range(10):
            start = 1880 + i * 2
            s1 = ref_seq[start:start + rlen]
            s2 = rc(ref_seq[start + ins - rlen:start + ins])
            f1.write(f"@test_{i}\n{s1}\n+\n{'I'*rlen}\n")
            f2.write(f"@test_{i}\n{s2}\n+\n{'I'*rlen}\n")

    cmd = [BWA, "mem", ref_fa, r1_fq, r2_fq]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    print(f"=== CASE: {label} ===")
    for line in res.stderr.splitlines():
        if "mem_pestat" in line and ("mean and std.dev" in line or "boundaries for proper" in line or "percentile" in line):
            print("  STDERR:", line)
    r2_rows = []
    for line in res.stdout.splitlines():
        if line.startswith("test_"):
            cols = line.split("\t")
            flag = int(cols[1])
            if flag & 0x80:
                pos = int(cols[3])
                mapq = int(cols[4])
                proper = bool(flag & 0x2)
                tlen = int(cols[8])
                r2_rows.append((cols[0], flag, pos, mapq, proper, tlen))
    n_correct_copy = sum(1 for r in r2_rows if 2000 <= r[2] <= 2300)
    n_wrong_copy = sum(1 for r in r2_rows if 8000 <= r[2] <= 8300)
    n_proper = sum(1 for r in r2_rows if r[4])
    mapqs = [r[3] for r in r2_rows]
    print(f"  Test R2 (repeat mate): correct_copy={n_correct_copy}/10, wrong_copy={n_wrong_copy}/10, proper_pair={n_proper}/10, MAPQs={mapqs}")
    for r in r2_rows[:4]:
        print(f"    {r[0]} flag={r[1]} pos={r[2]} mapq={r[3]} proper={r[4]} tlen={r[5]}")

run_case("iqr_zero_std0", jitter=False)
run_case("jitter_1bp_std_nonzero", jitter=True)
