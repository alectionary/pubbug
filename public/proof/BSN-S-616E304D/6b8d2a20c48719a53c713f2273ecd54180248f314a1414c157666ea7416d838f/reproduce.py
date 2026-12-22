from Bio import motifs
from Bio.Seq import Seq
import numpy as np


def true_pearson_union_zero_padded(p1, p2, offset):
    letters = p1.alphabet
    union_len = max(p1.length, offset + p2.length)
    x = []
    y = []
    for pos in range(union_len):
        for letter in letters:
            xv = p1[letter, pos] if pos < p1.length else 0.0
            yv = p2[letter, pos - offset] if 0 <= pos - offset < p2.length else 0.0
            x.append(xv)
            y.append(yv)
    return float(np.corrcoef(x, y)[0, 1])


def true_pearson_overlap_only(p1, p2, offset):
    letters = p1.alphabet
    overlap_len = min(p1.length - offset, p2.length)
    x = []
    y = []
    for pos in range(overlap_len):
        for letter in letters:
            x.append(p1[letter, pos + offset])
            y.append(p2[letter, pos])
    return float(np.corrcoef(x, y)[0, 1])


m1 = motifs.create([Seq("CCCCCA")] * 10)
m2 = motifs.create([Seq("AGGGGG")] * 10)
p1 = m1.counts.normalize(pseudocounts=0.5).log_odds()
p2 = m2.counts.normalize(pseudocounts=0.5).log_odds()

dist_obs, offset_obs = p1.dist_pearson(p2)
r_obs_at_5 = p1.dist_pearson_at(p2, 5)
r_true_union_5 = true_pearson_union_zero_padded(p1, p2, 5)
r_true_overlap_5 = true_pearson_overlap_only(p1, p2, 5)

print("Case 1: Completely different 6-bp motifs sharing 1 boundary base (CCCCCA vs AGGGGG)")
print(f"  Biopython dist_pearson(p1, p2): distance={dist_obs:.6f}, offset={offset_obs}")
print(f"  Biopython dist_pearson_at(p2, offset=5): r={r_obs_at_5:.6f}")
print(f"  True Pearson on zero-padded union (offset=5): r={r_true_union_5:.6f} (dist={1 - r_true_union_5:.6f})")
print(f"  True Pearson on overlap-only (offset=5): r={r_true_overlap_5:.6f}")

m3 = motifs.create([Seq("AAAAAA")] * 10)
m4 = motifs.create([Seq("CCCCCC")] * 10)
p3 = m3.counts.normalize(pseudocounts=0.5).log_odds()
p4 = m4.counts.normalize(pseudocounts=0.5).log_odds()

r_obs_mismatch = p3.dist_pearson_at(p4, 5)
r_true_union_mismatch = true_pearson_union_zero_padded(p3, p4, 5)
r_true_overlap_mismatch = true_pearson_overlap_only(p3, p4, 5)
dist_obs_mismatch, offset_obs_mismatch = p3.dist_pearson(p4)

print("\nCase 2: Disjoint motifs with ZERO matching bases anywhere (AAAAAA vs CCCCCC)")
print(f"  Biopython dist_pearson(p3, p4): distance={dist_obs_mismatch:.6f}, offset={offset_obs_mismatch}")
print(f"  Biopython dist_pearson_at(p4, offset=5): r={r_obs_mismatch:.6f}")
print(f"  True Pearson on overlap-only (offset=5): r={r_true_overlap_mismatch:.6f}")
print(f"  True Pearson on zero-padded union (offset=5): r={r_true_union_mismatch:.6f}")
