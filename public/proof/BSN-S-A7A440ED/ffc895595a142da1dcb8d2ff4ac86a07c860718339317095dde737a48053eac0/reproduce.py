import numpy as np
import pandas as pd
import scanpy as sc
from anndata import AnnData
from scanpy.preprocessing import _combat


def exact_it_sol(s_data, g_hat, d_hat, g_bar, t2, a, b, conv=1e-4):
    n = (~np.isnan(s_data)).sum(axis=1)
    g_old = g_hat.copy()
    d_old = d_hat.copy()
    nonzero = np.any(s_data != 0, axis=1)
    change = 1.0
    iters = 0
    while change > conv and iters < 10000:
        g_new = (t2 * n * g_hat + d_old * g_bar) / (t2 * n + d_old)
        sum2 = ((s_data - g_new[:, np.newaxis]) ** 2).sum(axis=1)
        d_new = (0.5 * sum2 + b) / (n / 2.0 + a - 1.0)
        g_rel = np.where(
            nonzero & (np.abs(g_old) > 0),
            np.abs(g_new - g_old) / np.where(np.abs(g_old) > 0, np.abs(g_old), 1.0),
            0.0,
        )
        d_rel = np.where(
            nonzero & (np.abs(d_old) > 0),
            np.abs(d_new - d_old) / np.where(np.abs(d_old) > 0, np.abs(d_old), 1.0),
            0.0,
        )
        change = max(float(g_rel.max()), float(d_rel.max()))
        g_old = g_new
        d_old = d_new
        iters += 1
    return g_new, d_new, iters


rng = np.random.default_rng(42)
n_cells_b0, n_cells_b1 = 6, 40
n_genes = 200
base_expr = rng.normal(loc=5.0, scale=1.0, size=(n_cells_b0 + n_cells_b1, n_genes))
true_gamma = rng.normal(loc=-2.5, scale=0.8, size=n_genes)
true_delta = rng.lognormal(mean=0.8, sigma=0.6, size=n_genes)
base_expr[:n_cells_b0] = (
    base_expr[:n_cells_b0] * np.sqrt(true_delta) + true_gamma
)
batches = pd.Categorical(["b0"] * n_cells_b0 + ["b1"] * n_cells_b1)

expr_with_zero = np.hstack([base_expr, np.zeros((n_cells_b0 + n_cells_b1, 1))])
adata_clean = AnnData(base_expr.copy(), obs=pd.DataFrame({"batch": batches}))
adata_with_zero = AnnData(expr_with_zero.copy(), obs=pd.DataFrame({"batch": batches}))

out_clean = sc.pp.combat(adata_clean, batch="batch", out=True)
out_with_zero = sc.pp.combat(adata_with_zero, batch="batch", out=True)

data_z = pd.DataFrame(expr_with_zero.T, columns=adata_with_zero.obs_names)
model_z, bname_z, binfo_z = _combat._model_df(adata_with_zero, "batch", [])
s_data_z, design_z, var_pooled_z, stand_mean_z = _combat._standardize_data(
    model_z, data_z, bname_z
)
bdesign_z = design_z[design_z.columns[: len(binfo_z)]]
gamma_hat_z = (
    np.linalg.inv(bdesign_z.T @ bdesign_z) @ bdesign_z.T @ s_data_z.T
).to_numpy()
delta_hat_z = [s_data_z.iloc[:, idx].var(axis=1) for idx in binfo_z.values()]
gamma_bar_z = gamma_hat_z.mean(axis=1)
t2_z = gamma_hat_z.var(axis=1)
a_prior_z = list(map(_combat._aprior, delta_hat_z))
b_prior_z = list(map(_combat._bprior, delta_hat_z))

idx0 = list(binfo_z.values())[0]
s0 = s_data_z.iloc[:, idx0].values
g_scanpy, d_scanpy = _combat._it_sol(
    s0, gamma_hat_z[0], delta_hat_z[0].values,
    g_bar=gamma_bar_z[0], t2=t2_z[0], a=a_prior_z[0], b=b_prior_z[0],
)
g_exact, d_exact, iters_exact = exact_it_sol(
    s0, gamma_hat_z[0], delta_hat_z[0].values,
    g_bar=gamma_bar_z[0], t2=t2_z[0], a=a_prior_z[0], b=b_prior_z[0],
)

n0 = (~np.isnan(s0)).sum(axis=1)
g_1step = (t2_z[0] * n0 * gamma_hat_z[0] + delta_hat_z[0].values * gamma_bar_z[0]) / (
    t2_z[0] * n0 + delta_hat_z[0].values
)
sum2_1 = ((s0 - g_1step[:, np.newaxis]) ** 2).sum(axis=1)
d_1step = (0.5 * sum2_1 + b_prior_z[0]) / (n0 / 2.0 + a_prior_z[0] - 1.0)

print("=== BUG 1: ZERO-VARIANCE GENE KILLS EB LOOP AFTER 1 ITERATION ===")
print(f"Exact EB iterations needed for batch 0: {iters_exact}")
print(f"Scanpy gamma_star matches 1-step EXACTLY: {np.allclose(g_scanpy, g_1step)}")
print(f"Scanpy delta_star matches 1-step EXACTLY: {np.allclose(d_scanpy, d_1step)}")
print(f"Max |gamma_scanpy - gamma_exact| on non-zero genes: {np.max(np.abs(g_scanpy[:-1] - g_exact[:-1])):.6f}")
print(f"Max |delta_scanpy - delta_exact| on non-zero genes: {np.max(np.abs(d_scanpy[:-1] - d_exact[:-1])):.6f}")
print(f"Max |out_with_zero[:, :-1] - out_clean|: {np.max(np.abs(out_with_zero[:, :-1] - out_clean)):.6f}")
print(f"RMSE(out_with_zero[:, :-1], out_clean): {np.sqrt(np.mean((out_with_zero[:, :-1] - out_clean) ** 2)):.6f}")

print("\n=== BUG 2: MISSING abs() ON g_old IGNORES NEGATIVE-SHIFT GENES ===")
s_neg = rng.normal(loc=-1.5, scale=1.0, size=(50, 4))
g_hat_neg = s_neg.mean(axis=1)
d_hat_neg = s_neg.var(axis=1, ddof=1)
g_bar_neg = -1.5
t2_neg = 0.05
a_neg = 2.0
b_neg = 1.0
g_old_test = g_hat_neg.copy()
d_old_test = d_hat_neg.copy()
g_new_test = (t2_neg * 4 * g_hat_neg + d_old_test * g_bar_neg) / (t2_neg * 4 + d_old_test)
signed_rel = (np.abs(g_new_test - g_old_test) / g_old_test).max()
true_rel = (np.abs(g_new_test - g_old_test) / np.abs(g_old_test)).max()
print(f"All g_hat < 0: {bool((g_hat_neg < 0).all())}")
print(f"Scanpy signed g-change max: {signed_rel:.6f} (NEGATIVE -> ignored by max()!)")
print(f"True |g_new - g_old|/|g_old| max: {true_rel:.6f}")
