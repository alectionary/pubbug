lib <- "/Users/donncha/.t3/scratch/2026-12-22-find-flaws-in-the-major-081f7f12/audit/gsea-phylo/rlib"
.libPaths(c(lib, .libPaths()))
library(fgsea)

set.seed(42)
n_genes <- 200
n_samples <- 12
E <- matrix(rnorm(n_genes * n_samples), nrow = n_genes, ncol = n_samples)
rownames(E) <- paste0("G", seq_len(n_genes))
colnames(E) <- paste0("S", seq_len(n_samples))

signal <- rep(c(0.55, -0.55), each = n_samples / 2)
for (i in 1:15) {
    E[i, ] <- signal + rnorm(n_samples, sd = 1.0)
}

pathways <- list(P_borderline = paste0("G", 1:15))
for (k in 2:200) {
    pathways[[sprintf("P_null_%03d", k)]] <- sample(rownames(E)[16:n_genes], 15)
}

set.seed(123)
res <- geseca(pathways, E, minSize = 10, maxSize = 50, nPermSimple = 1000, sampleSize = 101, BPPARAM = BiocParallel::SerialParam())

res_copy <- data.table::copy(res)
res_copy[, expected_padj_BH := p.adjust(pval, method = "BH")]
res_copy[, ratio_expected_over_observed := expected_padj_BH / padj]

cat("Total pathways tested M =", nrow(res_copy), "\n")
cat("Top 6 rows from geseca() vs exact Benjamini-Hochberg p.adjust(pval, 'BH'):\n")
print(res_copy[1:6, .(pathway, pval, observed_padj = padj, expected_padj_BH, ratio_expected_over_observed)])
