import numpy as np
import pandas as pd
import gseapy as gp

n = 500
genes = [f"G{i:04d}" for i in range(n)]
base = np.linspace(100.0, -100.0, n)

gene_sets = {
    "TopPathway": genes[:15] + genes[200:205],
    "MidPathway": genes[100:120],
}

rnk_normal = pd.Series(base, index=genes)
rnk_large = pd.Series(base * 1e8, index=genes)

res_normal = gp.prerank(
    rnk=rnk_normal,
    gene_sets=gene_sets,
    method="multilevel",
    weight=1.0,
    min_size=5,
    max_size=500,
    permutation_num=1000,
    sample_size=101,
    seed=42,
    outdir=None,
    threads=1,
).res2d

res_large = gp.prerank(
    rnk=rnk_large,
    gene_sets=gene_sets,
    method="multilevel",
    weight=1.0,
    min_size=5,
    max_size=500,
    permutation_num=1000,
    sample_size=101,
    seed=42,
    outdir=None,
    threads=1,
).res2d

print("Scale-invariance test with default weight=1.0 (base in [-100, 100] vs base * 1e8 in [-1e10, 1e10]):")
print("\nNormal scale (sum(|r|) = 25050 < 2^30):")
print(res_normal[["Term", "ES", "NES", "NOM p-val", "FDR q-val", "log2err"]].to_string(index=False))
print("\nLarge scale (sum(|r|) = 2.5e12 > 2^30 -> scale_ranks clamps scale=1.0 -> i32 wraparound):")
print(res_large[["Term", "ES", "NES", "NOM p-val", "FDR q-val", "log2err"]].to_string(index=False))
