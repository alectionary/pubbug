import numpy as np
import scanpy as sc
from anndata import AnnData
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import eigsh
from scipy.stats import spearmanr


n_cells = 600
t_true = np.linspace(0.0, 1.0, n_cells)
angles = np.pi * t_true
rng = np.random.default_rng(0)
x = np.column_stack([
    np.cos(angles),
    np.sin(angles),
    0.5 * np.cos(2 * angles),
    0.5 * np.sin(2 * angles),
    0.2 * np.cos(3 * angles),
    0.2 * np.sin(3 * angles),
]) + rng.normal(0.0, 0.01, size=(n_cells, 6))

adata = AnnData(x.astype(np.float64))
sc.pp.neighbors(adata, n_neighbors=15, random_state=0)
n_cc, _ = connected_components(adata.obsp["connectivities"])
sc.tl.diffmap(adata, n_comps=15, random_state=0)
adata.uns["iroot"] = 0
sc.tl.dpt(adata, n_dcs=10)

evals = adata.uns["diffmap_evals"]
pt_scanpy = adata.obs["dpt_pseudotime"].to_numpy()

nb = sc.Neighbors(adata)
nb.compute_transitions()
evals64, evecs64 = eigsh(nb.transitions_sym.astype(np.float64), k=10, which="LA", v0=np.ones(n_cells))
order = np.argsort(evals64)[::-1]
evals64 = evals64[order]
evecs64 = evecs64[:, order]

row_exact = np.zeros(n_cells, dtype=np.float64)
for j in range(n_cc, len(evals64)):
    w = evals64[j] / (1.0 - evals64[j])
    row_exact += (w * (evecs64[0, j] - evecs64[:, j])) ** 2
pt_exact = np.sqrt(row_exact)
pt_exact /= np.max(pt_exact)

rho_scanpy, _ = spearmanr(t_true, pt_scanpy)
rho_exact, _ = spearmanr(t_true, pt_exact)
max_idx_scanpy = int(np.argmax(pt_scanpy))
max_idx_exact = int(np.argmax(pt_exact))
dropped_nonstationary = [
    (j, float(evals64[j]), float((evals64[j] / (1.0 - evals64[j])) ** 2))
    for j in range(n_cc, len(evals64))
    if evals[j] >= 0.9994
]

print(f"n_cells={n_cells}, connected_components={n_cc}")
print(f"Top 10 float64 eigenvalues: {np.round(evals64, 6)}")
print(f"Top 10 Scanpy float32 eigenvalues: {np.round(evals[:10], 6)}")
print(f"Non-stationary eigenvalues >= 0.9994 misclassified as stationary (idx, lambda, true_weight):")
for item in dropped_nonstationary:
    print(f"  j={item[0]}: lambda={item[1]:.6f}, true_weight={item[2]:.1f} -> Scanpy weight=1.0")
print(f"Spearman(t_true, pt_exact)  = {rho_exact:.6f}, argmax cell = {max_idx_exact} (true end = {n_cells - 1})")
print(f"Spearman(t_true, pt_scanpy) = {rho_scanpy:.6f}, argmax cell = {max_idx_scanpy} (true end = {n_cells - 1})")
print(f"pt_scanpy at midpoint (t=0.5): {pt_scanpy[n_cells // 2]:.4f}, at true end (t=1.0): {pt_scanpy[-1]:.4f}")
print(f"pt_exact  at midpoint (t=0.5): {pt_exact[n_cells // 2]:.4f}, at true end (t=1.0): {pt_exact[-1]:.4f}")
print(f"Max |pt_scanpy - pt_exact| = {np.max(np.abs(pt_scanpy - pt_exact)):.6f}")
