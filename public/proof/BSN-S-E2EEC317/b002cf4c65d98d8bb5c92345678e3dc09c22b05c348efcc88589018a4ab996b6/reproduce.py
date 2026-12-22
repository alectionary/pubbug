import numpy as np
import pandas as pd
import scanpy as sc
from anndata import AnnData


rng = np.random.default_rng(42)
n_cells = 200
n_genes = 100
x = rng.normal(loc=5.0, scale=1.0, size=(n_cells, n_genes))
groups = np.array(["A"] * 100 + ["B"] * 100)
x[:100, :10] += 4.0
x[:100, 10:40] -= 4.0

var_names = (
    [f"UP_{i}" for i in range(10)]
    + [f"DOWN_{i}" for i in range(30)]
    + [f"NOISE_{i}" for i in range(60)]
)
adata = AnnData(
    x,
    obs=pd.DataFrame({"group": pd.Categorical(groups)}),
    var=pd.DataFrame(index=var_names),
)
sc.tl.rank_genes_groups(adata, groupby="group", method="t-test")

rgg = adata.uns["rank_genes_groups"]
names_A = rgg["names"]["A"]
padj_A = rgg["pvals_adj"]["A"]
true_sig = set(names_A[padj_A < 0.05])
n_sig = len(true_sig)
scanpy_selected = set(names_A[:n_sig])
noise_selected = [g for g in scanpy_selected if g.startswith("NOISE_")]
down_missed = [g for g in true_sig if g.startswith("DOWN_") and g not in scanpy_selected]

ref_markers = {
    "Noise_Set": {f"NOISE_{i}" for i in range(60)},
    "Down_Set": {f"DOWN_{i}" for i in range(30)},
    "Up_Set": {f"UP_{i}" for i in range(10)},
}
overlap_df = sc.tl.marker_gene_overlap(adata, ref_markers, adj_pval_threshold=0.05)

print(f"True significant genes for group A (pvals_adj < 0.05): {n_sig} (10 UP + 30 DOWN, 0 NOISE)")
print(f"Scanpy marker_gene_overlap selected {len(noise_selected)} NON-SIGNIFICANT NOISE genes (max padj = {padj_A[:n_sig].max():.4f})")
print(f"Scanpy marker_gene_overlap missed   {len(down_missed)}/30 significant DOWN genes")
print("\nScanpy marker_gene_overlap(adj_pval_threshold=0.05) result for group A:")
print(overlap_df[["A"]])
print("\nExpected overlap counts for group A: Noise_Set=0, Down_Set=30, Up_Set=10")
