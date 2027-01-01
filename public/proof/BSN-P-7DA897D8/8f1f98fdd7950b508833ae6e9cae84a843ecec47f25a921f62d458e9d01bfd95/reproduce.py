p_tr, r_tr, f1_tr, acc_tr, fpr_tr, sp_tr = 0.948, 0.962, 0.915, 0.955, 0.082, 0.897
p_te, r_te, f1_te, acc_te, fpr_te, sp_te = 0.883, 0.908, 0.896, 0.891, 0.147, 0.842
f1_req = 2.0 * p_tr * r_tr / (p_tr + r_tr)
assert abs(f1_req - 0.95494869) < 1e-6
f1_lo = 2.0 * 0.9475 * 0.9615 / (0.9475 + 0.9615)
f1_hi = 2.0 * 0.9485 * 0.9625 / (0.9485 + 0.9625)
assert f1_tr < p_tr and f1_tr < r_tr and f1_tr < f1_lo
print(f'Train F1 required = {f1_req:.4%} (rounding band {f1_lo:.2%} to {f1_hi:.2%}) vs printed {f1_tr:.1%}')
assert abs((fpr_tr + sp_tr) - 0.979) < 1e-9
assert abs((fpr_te + sp_te) - 0.989) < 1e-9
print(f'FPR + Spec: Train = {fpr_tr + sp_tr:.1%} (-2.1 pp), Test = {fpr_te + sp_te:.1%} (-1.1 pp)')
def prev_acc(acc, tpr, sp):
    return (acc - sp) / (tpr - sp)
def prev_pr(p, tpr, fpr):
    return (fpr * p) / (tpr * (1.0 - p) + fpr * p)
pa_tr, pp_tr = prev_acc(acc_tr, r_tr, sp_tr), prev_pr(p_tr, r_tr, fpr_tr)
pa_te, pp_te = prev_acc(acc_te, r_te, sp_te), prev_pr(p_te, r_te, fpr_te)
assert abs(pa_tr - 0.892308) < 1e-5 and abs(pp_tr - 0.608453) < 1e-5
assert abs(pa_te - 0.742424) < 1e-5 and abs(pp_te - 0.549918) < 1e-5
print(f'Train implied prevalence: {pa_tr:.2%} vs {pp_tr:.2%} (Cleveland = {139/303:.2%})')
print(f'Test implied prevalence:  {pa_te:.2%} vs {pp_te:.2%}')
