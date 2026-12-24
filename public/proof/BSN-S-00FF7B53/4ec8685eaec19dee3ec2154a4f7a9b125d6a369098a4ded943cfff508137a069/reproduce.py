from itertools import product
import numpy as np
import pandas as pd
import scanpy as sc
from anndata import AnnData
from scanpy.preprocessing._hashsolo import Gaussian


def corrected_hashsolo_probs(data, priors=(0.01, 0.8, 0.19), n_barcodes_noise=1):
    n_cells, n_barcodes = data.shape
    log_likelihoods = np.zeros((n_cells, 3))
    log_data = np.log(data + 1)
    data_arg = np.argsort(log_data, axis=1)
    data_sort = np.sort(log_data, axis=1)
    global_signal = data_sort[:, -1]
    global_noise = data_sort[:, :n_barcodes_noise]
    prior_sig = Gaussian(np.mean(global_signal), np.std(global_signal))
    prior_noise = Gaussian(np.mean(global_noise), np.std(global_noise))
    p_noise = []
    p_sig = []
    for x in range(n_barcodes):
        is_noise = (data_arg[:, :n_barcodes_noise] == x).any(axis=1)
        is_sig = data_arg[:, -1] == x
        p_noise.append(prior_noise.posterior(log_data[is_noise, x]))
        p_sig.append(prior_sig.posterior(log_data[is_sig, x]))
    for i_noise, i_sig in product(range(n_barcodes), repeat=2):
        mask = (data_arg[:, -1] == i_sig) & (data_arg[:, -2] == i_noise)
        if not mask.any():
            continue
        hypotheses = [
            (p_noise[i_noise], p_noise[i_sig]),
            (p_noise[i_noise], p_sig[i_sig]),
            (p_sig[i_noise], p_sig[i_sig]),
        ]
        for i_prob, (p_2nd, p_top) in enumerate(hypotheses):
            log_likelihoods[mask, i_prob] = p_2nd.log_pdf(
                log_data[mask, i_noise]
            ) + p_top.log_pdf(log_data[mask, i_sig])
    likelihoods = np.exp(log_likelihoods) * np.asarray(priors)
    return likelihoods / likelihoods.sum(axis=1)[:, None]


rng = np.random.default_rng(123)
n_neg, n_sing, n_doub = 100, 3000, 300
ambient_means = np.array([30.0, 3.0, 3.0])
signal_mean = 2000.0

hto_neg = rng.poisson(ambient_means, size=(n_neg, 3))
hto_sing = rng.poisson(ambient_means, size=(n_sing, 3))
sing_bc = np.repeat([0, 1, 2], n_sing // 3)
hto_sing[np.arange(n_sing), sing_bc] = rng.poisson(signal_mean, size=n_sing)

hto_doub = rng.poisson(ambient_means, size=(n_doub, 3))
for i in range(n_doub):
    b1, b2 = rng.choice(3, size=2, replace=False)
    hto_doub[i, b1] = rng.poisson(signal_mean)
    hto_doub[i, b2] = rng.poisson(signal_mean)

hto = np.vstack([hto_neg, hto_sing, hto_doub])
true_labels = np.array(["Negative"] * n_neg + [f"H{b}" for b in sing_bc] + ["Doublet"] * n_doub)

adata = AnnData(
    rng.poisson(1, size=(len(hto), 5)).astype(np.float32),
    obs=pd.DataFrame({"H0": hto[:, 0], "H1": hto[:, 1], "H2": hto[:, 2]}),
)
res = sc.pp.hashsolo(adata, ["obs.H0", "obs.H1", "obs.H2"], out=True)
probs_scanpy = res.probabilities.to_numpy()
pred_scanpy = res.classification.to_numpy()

probs_fixed = corrected_hashsolo_probs(hto)
names = np.array(["H0", "H1", "H2"])
pred_fixed = names[np.argmax(hto, axis=1)].astype(object)
hyp_fixed = np.argmax(probs_fixed, axis=1)
pred_fixed[hyp_fixed == 0] = "Negative"
pred_fixed[hyp_fixed == 2] = "Doublet"

neg_mask = true_labels == "Negative"
print(f"True Negative cells: {neg_mask.sum()} (ambient means = {ambient_means.tolist()}, signal = {signal_mean})")
print(f"Scanpy pp.hashsolo Negative recall:  {(pred_scanpy[neg_mask] == 'Negative').mean():.4f} ({(pred_scanpy[neg_mask] == 'Negative').sum()}/{neg_mask.sum()})")
print(f"Corrected formula  Negative recall:  {(pred_fixed[neg_mask] == 'Negative').mean():.4f} ({(pred_fixed[neg_mask] == 'Negative').sum()}/{neg_mask.sum()})")
print(f"Scanpy predictions on true Negatives: {pd.Series(pred_scanpy[neg_mask]).value_counts().to_dict()}")
print(f"Fixed  predictions on true Negatives: {pd.Series(pred_fixed[neg_mask]).value_counts().to_dict()}")
print(f"Mean P(Negative) on true Negatives - Scanpy: {probs_scanpy[neg_mask, 0].mean():.6f}, Fixed: {probs_fixed[neg_mask, 0].mean():.6f}")
print(f"Overall accuracy - Scanpy: {(pred_scanpy == true_labels).mean():.4f}, Fixed: {(pred_fixed == true_labels).mean():.4f}")
