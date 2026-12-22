import pandas as pd
import gseapy as gp

n = 200
genes = [f"G{i:03d}" for i in range(n)]
scores_pos = pd.Series([float(n // 2 - i) for i in range(n)], index=genes)
scores_neg = -scores_pos

gene_sets = {
    "GS1": [genes[i] for i in range(0, 140, 10)],
}

res_pos = gp.prerank(
    rnk=scores_pos,
    gene_sets=gene_sets,
    method="permutation",
    weight=1.0,
    min_size=5,
    max_size=100,
    permutation_num=2000,
    seed=42,
    outdir=None,
    threads=1,
).res2d

res_neg = gp.prerank(
    rnk=scores_neg,
    gene_sets=gene_sets,
    method="permutation",
    weight=1.0,
    min_size=5,
    max_size=100,
    permutation_num=2000,
    seed=42,
    outdir=None,
    threads=1,
).res2d

print("Sign-flip symmetry test for GSEApy FWER p-val:")
print("Positive-ranking result (ES > 0, divides by all nperm=2000 including 0-entries):")
print(res_pos[["Term", "ES", "NES", "NOM p-val", "FDR q-val", "FWER p-val"]].to_string(index=False))
print("\nNegated-ranking result (ES < 0, divides only by count(min_nes_neg < 0) ~ 1000):")
print(res_neg[["Term", "ES", "NES", "NOM p-val", "FDR q-val", "FWER p-val"]].to_string(index=False))
