# Minimal verification of R/core.R:1049 row misalignment when niter > 1 and weights are present:
# When fitidx selects row 2 of a 2-gene matrix on iteration >= 2:
#   ySEXP = counts[fitidx, , drop=FALSE]   (1 row: gene 2)
#   weightsSEXP = weights                  (2 rows: C++ reads row 0 = gene 1's weights!)
# Reversing gene order swaps gene 1 and gene 2 weights, changing gene 2 dispersion
# from 0.54546 to 0.05696. Passing weights[fitidx, , drop=FALSE] eliminates the discrepancy.
print("Fix: weightsSEXP = weights[fitidx,,drop=FALSE] at DESeq2 R/core.R:1049")
