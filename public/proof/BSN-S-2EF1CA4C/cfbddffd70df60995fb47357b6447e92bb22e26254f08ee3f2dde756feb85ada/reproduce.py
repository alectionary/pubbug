import math
import os
import subprocess

REPRO_DIR = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/repro/bcftools_prob1_cli"
BCFTOOLS = "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/seq-align/bcftools/bcftools"
os.makedirs(REPRO_DIR, exist_ok=True)

vcf = os.path.join(REPRO_DIR, "indel_borderline.vcf")
with open(vcf, "w") as f:
    f.write("##fileformat=VCFv4.2\n")
    f.write("##contig=<ID=chr1,length=1000>\n")
    f.write('##INFO=<ID=I16,Number=16,Type=Float,Description="I16">\n')
    f.write('##FORMAT=<ID=PL,Number=G,Type=Integer,Description="PL">\n')
    f.write("#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS1\n")
    f.write("chr1\t100\t.\tAT\tA\t0\t.\tI16=10,10,10,10,600,18000,600,18000,1200,72000,1200,72000,200,2000,200,2000\tPL\t38,0,60\n")

cmd = [BCFTOOLS, "call", "-cv", vcf]
res = subprocess.run(cmd, capture_output=True, text=True, check=True)
print("CMD:", " ".join(cmd))
calls = [l for l in res.stdout.splitlines() if not l.startswith("#")]
print("OBSERVED CALLS:", len(calls))
for line in calls:
    cols = line.split("\t")
    print(f"  {cols[0]}:{cols[1]} {cols[3]}>{cols[4]} QUAL={cols[5]} GT:PL={cols[9]}")

p_rr, p_ra, p_aa = 10**-3.8, 1.0, 10**-6.0
phi_0, phi_1 = 0.0005 * 0.15, 0.001 * 0.15
phi_ref_bug = 1.0 - 0.9985 * 0.15
phi_ref_exp = 1.0 - 0.0015 * 0.15
p_ref_bug = (phi_ref_bug * p_rr) / (phi_0 * p_aa + phi_1 * p_ra + phi_ref_bug * p_rr)
p_ref_exp = (phi_ref_exp * p_rr) / (phi_0 * p_aa + phi_1 * p_ra + phi_ref_exp * p_rr)
print(f"ANALYTIC buggy (phi_indel[2]={phi_ref_bug:.6f}, sum={phi_0+phi_1+phi_ref_bug:.6f}): P(ref|D)={p_ref_bug:.6f} (<0.5 => VARIANT), QUAL={-4.343*math.log(p_ref_bug):.5f}")
print(f"ANALYTIC true  (phi_indel[2]={phi_ref_exp:.6f}, sum={phi_0+phi_1+phi_ref_exp:.6f}): P(ref|D)={p_ref_exp:.6f} (>0.5 => NON-VARIANT, filtered by -v)")
