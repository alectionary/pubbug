static_top10 = [
    "KCNIP3", "ZNF737", "ZNF778", "AEBP2", "GCM2",
    "ADNP", "YBX3", "ZNF286B", "ESR2", "ZNF577",
]
assert static_top10.index("YBX3") + 1 == 7 and static_top10.index("ESR2") + 1 == 9
fig2a_top10 = [("YBX3", 7)] * 4 + [("ESR2", 9)] * 2
assert len(fig2a_top10) == 6 and all(r <= 10 for _, r in fig2a_top10)

fig2d_singletons = [
    ("AP-2", "TFAP2C", 49, 0.020408163265),
    ("NF-YB", "NFYB", 117, 0.008547008547),
    ("Pou", "POU5F1", 143, 0.006993006993),
    ("THR-like", "RARA", 166, 0.006024096386),
    ("HMGA", "HMGA1", 1532, 0.000652741514),
    ("CBF", "CAP1602", 1602, 0.000624219725),
]
for fam, tf, rank, pub_mrr in fig2d_singletons:
    assert abs(1.0 / rank - pub_mrr) < 1e-11, (fam, tf)

enrichr_15 = [
    ("SOX2", 75, 253, 11), ("ESR1", 27, 498, 1), ("MYC", 36, 209, 43),
    ("NFKB1", 366, 896, 156), ("STAT1", 28, 401, 93), ("REST", 544, 634, 52),
    ("TP53", 21, 376, 176), ("FOXA1", 128, 453, 240), ("NANOG", 142, 712, 101),
    ("GATA3", 89, 211, 24), ("HNF4A", 4, 106, 6), ("RELA", 113, 119, 44),
    ("E2F1", 28, 562, 70), ("KLF4", 464, 78, 90), ("AR", 233, 108, 122),
]
n = len(enrichr_15)
post_mrr = sum(1.0 / p for _, p, _, _ in enrichr_15) / n
get_mrr = sum(1.0 / g for _, _, g, _ in enrichr_15) / n
remap_mrr = sum(1.0 / rm for _, _, _, rm in enrichr_15) / n
improved = sum(1 for _, p, g, _ in enrichr_15 if p < g)
med_post = sorted(p for _, p, _, _ in enrichr_15)[n // 2]
med_get = sorted(g for _, _, g, _ in enrichr_15)[n // 2]
assert improved == 13 and med_post == 89 and med_get == 376
assert abs(post_mrr - 0.0329) < 1e-4 and abs(get_mrr - 0.0046) < 1e-4
assert abs(post_mrr / get_mrr - 7.18) < 0.02 and abs(498 / 17 - 29.294) < 0.01
print(f"Fig 2a top-10 hits = {len(fig2a_top10)} (4x YBX3 rank 7 + 2x ESR2 rank 9)")
print(f"Fig 2d singletons = {len(fig2d_singletons)}/6 exact static reciprocals (<1e-11)")
print(f"15-TF Enrichr POST MRR = {post_mrr:.4f} vs GET MRR = {get_mrr:.4f} ({post_mrr / get_mrr:.2f}x; ReMap = {remap_mrr:.4f})")
print(f"Improved = {improved}/{n}; median rank {med_get} to {med_post}; paper ESR1 KD down400: 498 to 17 (29.3x)")
