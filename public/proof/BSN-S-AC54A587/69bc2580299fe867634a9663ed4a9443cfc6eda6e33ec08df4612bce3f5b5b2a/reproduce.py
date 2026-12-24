import numpy as np
import scanpy as sc
from scanpy.preprocessing._scrublet.core import Scrublet
from scanpy.neighbors import Neighbors, _get_indices_distances_from_sparse_matrix
from anndata import AnnData, concat
import pandas as pd


rng = np.random.default_rng(0)
n_obs = 400
n_genes = 50
counts = rng.poisson(2.0, size=(n_obs, n_genes))

scrub_exact = Scrublet(counts, sim_doublet_ratio=2.0, n_neighbors=10, expected_doublet_rate=0.06, rng=0)
scrub_exact.simulate_doublets()
manifold_obs = rng.normal(0.0, 1.0, size=(n_obs, 10))
manifold_sim = rng.normal(0.0, 1.0, size=(2 * n_obs, 10))
scrub_exact.set_manifold(manifold_obs, manifold_sim)
scrub_exact.calculate_doublet_scores(use_approx_neighbors=False)

adatas = [
    AnnData(arr, obs=dict(obs_names=pd.RangeIndex(arr.shape[0]).astype("string") + n, doub_labels=n))
    for n, arr in [("obs", manifold_obs), ("sim", manifold_sim)]
]
manifold = concat(adatas)
k_adj = round(10 * (1 + 2.0))
knn = Neighbors(manifold)
knn.compute_neighbors(k_adj + 1, metric="euclidean", knn=True, transformer="sklearn", method=None, rng=0)
neighbors_true, _ = _get_indices_distances_from_sparse_matrix(knn.distances, k_adj + 1)
neighbors_true = neighbors_true[:, 1:]
nd_true = (manifold.obs["doub_labels"].to_numpy()[neighbors_true] == "sim").sum(axis=1).astype(np.float64)
rho, r, n = 0.06, 2.0, float(k_adj)
q_true = (nd_true + 1) / (n + 2)
ld_true = q_true * rho / r / (1 - rho - q_true * (1 - rho - rho / r))
obs_true = ld_true[:n_obs]
sim_true = ld_true[n_obs:]

print(f"Null scenario (obs and sim drawn from IDENTICAL N(0, I) distribution, k_adj={k_adj}):")
print(f"Ground truth (self excluded): mean obs = {obs_true.mean():.5f}, mean sim = {sim_true.mean():.5f}, diff(sim-obs) = {sim_true.mean() - obs_true.mean():+.5f}")
print(f"Scanpy Scrublet (default):    mean obs = {scrub_exact.doublet_scores_obs_.mean():.5f}, mean sim = {scrub_exact.doublet_scores_sim_.mean():.5f}, diff(sim-obs) = {scrub_exact.doublet_scores_sim_.mean() - scrub_exact.doublet_scores_obs_.mean():+.5f}")
print(f"Relative artificial inflation of sim vs obs mean score: {(scrub_exact.doublet_scores_sim_.mean() / scrub_exact.doublet_scores_obs_.mean() - 1) * 100:.2f}%")
